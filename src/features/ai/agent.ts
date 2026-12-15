import type { AiConfig } from './config';
import { supportsThinking } from './config';
import type { ApiMessage } from './client';
import { chatCompletion } from './client';
import { AI_TOOLS, AI_TOOL_LABELS, executeAiTool } from './tools';
import { buildSystemPrompt } from './prompt';
import { buildNetlist } from '../../lib/netlist';
import { runChecks } from '../../lib/checks';
import { getPart } from '../../parts/registry';
import { useCircuitStore } from '../../store/useCircuitStore';

export interface AgentToolRun {
  name: string;
  label: string;
  status: 'ok' | 'error';
  message: string;
}

export interface AgentHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
}

export interface RunAgentResult {
  content: string;
  reasoning: string;
}

export interface RunAgentOptions {
  config: AiConfig;
  history: AgentHistoryMessage[];
  userText: string;
  signal: AbortSignal;
  onToolRun: (run: AgentToolRun) => void;
  onStatus?: (status: string) => void;
}

const MAX_TOOL_ROUNDS = 24;
const MAX_TOOL_CALLS = 80;

const historyLimitFor = (contextTokens: number): number => {
  if (contextTokens >= 1048576) return 30;
  if (contextTokens >= 524288) return 20;
  if (contextTokens >= 262144) return 12;
  return 8;
};

const firstLine = (text: string, max = 90): string => {
  const line = text.split('\n').find((x) => x.trim()) ?? '';
  return line.length > max ? `${line.slice(0, max)}…` : line;
};

const describeCall = (name: string, args: Record<string, unknown>): string => {
  const text = (key: string): string => (typeof args[key] === 'string' ? (args[key] as string) : '');
  switch (name) {
    case 'place_component':
      return [text('type'), text('ref')].filter(Boolean).join(' ');
    case 'connect_pins':
      return `${text('from')} → ${text('to')}`;
    case 'disconnect_net':
      return text('net');
    case 'set_param':
      return [text('ref'), text('key')].filter(Boolean).join('.');
    case 'set_switch':
    case 'delete_component':
    case 'move_component':
    case 'rotate_component':
      return text('ref');
    case 'sim_control':
      return text('action');
    case 'sim_wait':
      return `${typeof args.ms === 'number' ? args.ms : 1000} ms`;
    case 'list_parts':
      return text('query');
    default:
      return '';
  }
};

export async function runAgent(options: RunAgentOptions): Promise<RunAgentResult> {
  const doc = useCircuitStore.getState().doc;
  const netlist = buildNetlist(doc, getPart);
  const checks = runChecks(doc, netlist, getPart);
  const thinkingSupported = supportsThinking(options.config);
  const thinkingEnabled = thinkingSupported && options.config.thinking === 'enabled';
  const historyLimit = historyLimitFor(options.config.contextTokens);

  // DeepSeek 思考模式携带 tools 时，历史 assistant 消息必须回传 reasoning_content；
  // 缺失推理内容的旧消息先跳过，避免 API 400。
  const history = options.history
    .filter((m) => !thinkingEnabled || m.role === 'user' || Boolean(m.reasoning))
    .slice(-historyLimit);

  const messages: ApiMessage[] = [
    { role: 'system', content: buildSystemPrompt(doc, netlist, checks, options.config.contextTokens) },
    ...history.map<ApiMessage>((m) => ({
      role: m.role,
      content: m.content,
      ...(thinkingSupported && m.role === 'assistant' ? { reasoning_content: m.reasoning ?? '' } : {}),
    })),
    { role: 'user', content: options.userText },
  ];

  let totalCalls = 0;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    if (options.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (totalCalls >= MAX_TOOL_CALLS) break;
    const response = await chatCompletion(options.config, messages, AI_TOOLS, options.signal);
    const message = response.choices?.[0]?.message;
    if (!message) throw new Error('模型没有返回消息，请检查模型名与服务端响应格式。');
    const reasoning = message.reasoning_content ?? '';

    const toolCalls = message.tool_calls ?? [];
    if (toolCalls.length === 0) {
      const content = (message.content ?? '').trim();
      return {
        content: content || '（模型没有返回文本内容。可尝试换用支持函数调用的模型。）',
        reasoning,
      };
    }

    messages.push({
      role: 'assistant',
      content: message.content ?? '',
      ...(thinkingSupported ? { reasoning_content: reasoning } : {}),
      tool_calls: toolCalls,
    });

    for (const call of toolCalls) {
      if (options.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      totalCalls += 1;
      let args: Record<string, unknown> = {};
      if (call.function.arguments) {
        try {
          const parsed = JSON.parse(call.function.arguments) as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            args = parsed as Record<string, unknown>;
          }
        } catch {
          args = {};
        }
      }
      const outcome = await executeAiTool(call.function.name, args);
      options.onToolRun({
        name: call.function.name,
        label: `${AI_TOOL_LABELS[call.function.name] ?? call.function.name}${
          describeCall(call.function.name, args) ? ` · ${describeCall(call.function.name, args)}` : ''
        }`,
        status: outcome.ok ? 'ok' : 'error',
        message: firstLine(outcome.text),
      });
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: outcome.text,
      });
    }
    options.onStatus?.(`第 ${round + 1} 轮工具调用完成`);
  }

  return {
    content: '工具调用轮次已达上限，已暂停执行。请查看上方记录，或继续发消息让我接着完成。',
    reasoning: '',
  };
}
