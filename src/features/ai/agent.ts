import type { AiConfig } from './config';
import {
  clampToolCallLimit,
  preservesReasoningHistory,
  supportsThinking,
  thinkingAlwaysOn,
} from './config';
import type { ApiMessage, ApiUsage, ChatResponse, TemperatureAdjustReason } from './client';
import { chatCompletionStream } from './client';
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

export interface AgentUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cacheHitTokens?: number;
  cacheMissTokens?: number;
  calls: number;
  /** 最后一轮 API 的 prompt + completion tokens，用于估算当前上下文占用。 */
  contextTokens: number;
  /** 接口未返回 usage 时按文本长度估算。 */
  estimated?: boolean;
}

export interface RunAgentResult {
  content: string;
  reasoning: string;
  canContinue?: boolean;
  usage?: AgentUsage;
}

export interface RunAgentOptions {
  config: AiConfig;
  history: AgentHistoryMessage[];
  userText: string;
  images?: string[];
  signal: AbortSignal;
  onToolRun: (run: AgentToolRun) => void;
  onStatus?: (status: string) => void;
  onDelta?: (state: { content: string; reasoning: string }) => void;
  onTemperatureAdjusted?: (temperature: number, reason: TemperatureAdjustReason) => void;
}

const MAX_REPEATED_ROUNDS = 3;

export const estimateTextTokens = (text: string): number => {
  if (!text) return 0;
  let cjk = 0;
  let other = 0;
  for (const ch of text) {
    if (/[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch)) cjk += 1;
    else other += 1;
  }
  return Math.ceil(cjk * 1.05 + other / 4);
};

const estimateMessagesTokens = (messages: ApiMessage[]): number => {
  let sum = 0;
  for (const message of messages) {
    if (typeof message.content === 'string') sum += estimateTextTokens(message.content);
    else if (Array.isArray(message.content)) {
      for (const part of message.content) {
        if (part.type === 'text') sum += estimateTextTokens(part.text);
        else sum += 800;
      }
    }
    if (message.reasoning_content) sum += estimateTextTokens(message.reasoning_content);
    if (message.tool_calls) sum += estimateTextTokens(JSON.stringify(message.tool_calls));
    sum += 6;
  }
  return sum;
};

const TOOL_DEFINITION_TOKENS = estimateTextTokens(JSON.stringify(AI_TOOLS)) + 8;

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
    case 'place_component': return [text('type'), text('ref')].filter(Boolean).join(' ');
    case 'connect_pins': {
      const label = text('net_label');
      return `${text('from')} → ${text('to')}${label ? ` [${label}]` : ''}${text('mode') === 'wire' ? ' · 导线' : ''}`;
    }
    case 'add_net_label': {
      const label = text('label');
      const pins = Array.isArray(args.pins)
        ? args.pins.filter((item): item is string => typeof item === 'string').join(', ')
        : text('pin');
      return [label ? `标签 ${label}` : '自动命名', pins].filter(Boolean).join(' · ');
    }
    case 'disconnect_net': return text('net');
    case 'set_param': return [text('ref'), text('key')].filter(Boolean).join('.');
    case 'set_switch': {
      const bits = typeof args.bits === 'string' ? args.bits : Array.isArray(args.bits) ? 'bits' : '';
      const bit = typeof args.bit === 'number' ? `bit${args.bit}` : '';
      return [text('ref'), bit, bits].filter(Boolean).join(' ');
    }
    case 'press_key': return `${text('ref')} · ${text('key')}${args.pressed === false ? ' 松开' : ' 按下'}`;
    case 'delete_component':
    case 'move_component':
    case 'rotate_component': return text('ref');
    case 'align_components':
    case 'distribute_components': {
      const comps = Array.isArray(args.components)
        ? args.components.filter((item): item is string => typeof item === 'string').join(', ')
        : '当前选区';
      return `${text('mode')} · ${comps}`;
    }
    case 'sim_control': return text('action');
    case 'sim_wait': return `${typeof args.ms === 'number' ? args.ms : 1000} ms`;
    case 'scope_control': {
      const parts = [text('action') || 'read'];
      if (args.time_zoom !== undefined) parts.push(`${String(args.time_zoom)}×`);
      if (args.trigger !== undefined) parts.push(text('trigger'));
      if (args.history_percent !== undefined) parts.push(`历史 ${args.history_percent}%`);
      if (args.back_samples !== undefined) parts.push(`回看 ${args.back_samples} 点`);
      return parts.join(' · ');
    }
    case 'multimeter': return [text('action') || 'read', text('net'), text('part')].filter(Boolean).join(' · ');
    case 'list_parts': return text('query');
    case 'compile_firmware': return [text('target'), text('name')].filter(Boolean).join(' ');
    case 'flash_firmware': return [text('sample'), text('name')].filter(Boolean).join(' ') || (text('hex') ? 'HEX' : '');
    case 'serial_control': return text('action');
    case 'serial_send': return text('data').slice(0, 18);
    case 'serial_test': return text('expect') ? `期望 ${text('expect').slice(0, 18)}` : text('send').slice(0, 18);
    default: return '';
  }
};

export async function runAgent(options: RunAgentOptions): Promise<RunAgentResult> {
  const doc = useCircuitStore.getState().doc;
  const netlist = buildNetlist(doc, getPart);
  const checks = runChecks(doc, netlist, getPart);
  const thinkingSupported = supportsThinking(options.config);
  const preserveReasoning = preservesReasoningHistory(options.config);
  const thinkingEnabled =
    thinkingSupported && (thinkingAlwaysOn(options.config) || options.config.thinking === 'enabled');
  const historyLimit = historyLimitFor(options.config.contextTokens);
  const maxToolCalls = clampToolCallLimit(options.config.toolCallLimit);
  const maxToolRounds = maxToolCalls;
  let activeConfig = options.config;

  const history = options.history
    .filter((m) => !thinkingEnabled || !preserveReasoning || m.role === 'user' || Boolean(m.reasoning))
    .slice(-historyLimit);

  const initialImages = options.images?.filter(Boolean) ?? [];
  const initialContent =
    initialImages.length > 0
      ? [
          {
            type: 'text' as const,
            text: `${options.userText}\n\n（系统已自动附带当前完整电路图截图，请结合截图判断布局、重叠与间距。）`,
          },
          ...initialImages.map((url) => ({
            type: 'image_url' as const,
            image_url: { url, detail: 'high' as const },
          })),
        ]
      : options.userText;

  const messages: ApiMessage[] = [
    { role: 'system', content: buildSystemPrompt(doc, netlist, checks, options.config.contextTokens, maxToolCalls) },
    ...history.map<ApiMessage>((m) => ({
      role: m.role,
      content: m.content,
      ...(preserveReasoning && m.role === 'assistant' ? { reasoning_content: m.reasoning ?? '' } : {}),
    })),
    { role: 'user', content: initialContent },
  ];

  let totalCalls = 0;
  const reasoningParts: string[] = [];
  let lastSignature = '';
  let repeatedRounds = 0;

  const usageState = {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    cacheHitTokens: 0,
    cacheMissTokens: 0,
    hasCacheHit: false,
    hasCacheMiss: false,
    calls: 0,
    contextTokens: 0,
    estimated: false,
  };

  const recordUsage = (
    response: ChatResponse,
    message: { content?: string | null; reasoning_content?: string | null; tool_calls?: unknown },
  ) => {
    const raw: ApiUsage | undefined = response.usage;
    if (raw && ((raw.prompt_tokens ?? 0) > 0 || (raw.completion_tokens ?? 0) > 0 || (raw.total_tokens ?? 0) > 0)) {
      const prompt = raw.prompt_tokens ?? 0;
      const completion = raw.completion_tokens ?? 0;
      const total = raw.total_tokens ?? prompt + completion;
      usageState.promptTokens += prompt;
      usageState.completionTokens += completion;
      usageState.totalTokens += total;
      if (typeof raw.prompt_cache_hit_tokens === 'number') {
        usageState.cacheHitTokens += raw.prompt_cache_hit_tokens;
        usageState.hasCacheHit = true;
      }
      if (typeof raw.prompt_cache_miss_tokens === 'number') {
        usageState.cacheMissTokens += raw.prompt_cache_miss_tokens;
        usageState.hasCacheMiss = true;
      }
      usageState.contextTokens = prompt + completion;
    } else {
      const promptEst = estimateMessagesTokens(messages) + TOOL_DEFINITION_TOKENS;
      const completionEst =
        estimateTextTokens(message.content ?? '') +
        estimateTextTokens(message.reasoning_content ?? '') +
        (message.tool_calls ? estimateTextTokens(JSON.stringify(message.tool_calls)) : 0);
      usageState.promptTokens += promptEst;
      usageState.completionTokens += completionEst;
      usageState.totalTokens += promptEst + completionEst;
      usageState.contextTokens = promptEst + completionEst;
      usageState.estimated = true;
    }
    usageState.calls += 1;
  };

  const snapshotUsage = (): AgentUsage => ({
    promptTokens: usageState.promptTokens,
    completionTokens: usageState.completionTokens,
    totalTokens: usageState.totalTokens,
    ...(usageState.hasCacheHit ? { cacheHitTokens: usageState.cacheHitTokens } : {}),
    ...(usageState.hasCacheMiss ? { cacheMissTokens: usageState.cacheMissTokens } : {}),
    calls: usageState.calls,
    contextTokens: usageState.contextTokens,
    ...(usageState.estimated ? { estimated: true } : {}),
  });

  const combinedReasoning = (live: string): string =>
    [...reasoningParts, live].filter((part) => part.trim()).join('\n\n');

  for (let round = 0; round < maxToolRounds; round += 1) {
    if (options.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (totalCalls >= maxToolCalls) break;

    let liveContent = '';
    let liveReasoning = '';
    options.onDelta?.({ content: '', reasoning: combinedReasoning('') });
    const response = await chatCompletionStream(
      activeConfig,
      messages,
      AI_TOOLS,
      options.signal,
      {
        onContent: (delta) => {
          liveContent += delta;
          options.onDelta?.({ content: liveContent, reasoning: combinedReasoning(liveReasoning) });
        },
        onReasoning: (delta) => {
          liveReasoning += delta;
          options.onDelta?.({ content: liveContent, reasoning: combinedReasoning(liveReasoning) });
        },
      },
      {
        onTemperatureAdjusted: (temperature, reason) => {
          activeConfig = { ...activeConfig, temperature };
          options.onTemperatureAdjusted?.(temperature, reason);
        },
      },
    );
    const message = response.choices?.[0]?.message;
    if (!message) throw new Error('模型没有返回消息。');
    recordUsage(response, message);
    const reasoning = (message.reasoning_content ?? liveReasoning).trim();
    if (reasoning) reasoningParts.push(reasoning);
    const roundContent = message.content ?? liveContent;
    const toolCalls = message.tool_calls ?? [];

    if (toolCalls.length === 0) {
      return {
        content: roundContent.trim() || '（模型没有返回文本内容。）',
        reasoning: reasoningParts.join('\n\n'),
        usage: snapshotUsage(),
      };
    }

    const signature = JSON.stringify(
      toolCalls
        .filter((call) => call.function.name !== 'sim_wait' && call.function.name !== 'sim_read')
        .map((call) => [call.function.name, call.function.arguments]),
    );
    if (signature !== '[]') {
      if (signature === lastSignature) repeatedRounds += 1;
      else {
        lastSignature = signature;
        repeatedRounds = 1;
      }
      if (repeatedRounds >= MAX_REPEATED_ROUNDS) {
        return {
          content: '检测到 AI 连续重复调用相同工具，已暂停以避免死循环。当前进度已保留，可点击「继续执行」或补充说明后继续。',
          reasoning: reasoningParts.join('\n\n'),
          canContinue: true,
          usage: snapshotUsage(),
        };
      }
    }

    messages.push({
      role: 'assistant',
      content: message.content ?? '',
      ...(preserveReasoning ? { reasoning_content: reasoning } : {}),
      tool_calls: toolCalls,
    });

    const roundImages: string[] = [];
    for (const call of toolCalls) {
      if (options.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      if (totalCalls >= maxToolCalls) break;
      totalCalls += 1;
      let args: Record<string, unknown> = {};
      if (call.function.arguments) {
        try {
          const parsed = JSON.parse(call.function.arguments) as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed as Record<string, unknown>;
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
      messages.push({ role: 'tool', tool_call_id: call.id, content: outcome.text });
      if (outcome.image) {
        roundImages.push(outcome.image);
      }
    }
    if (roundImages.length > 0) {
      messages.push({
        role: 'user',
        content: [
          { type: 'text', text: '这是刚刚自动截取的当前电路图，请结合截图检查布局并调整器件位置。' },
          ...roundImages.map((url) => ({ type: 'image_url' as const, image_url: { url, detail: 'high' as const } })),
        ],
      });
    }
    options.onStatus?.(`第 ${round + 1} 轮工具调用完成`);
  }

  return {
    content: `AI 本轮工具调用达到上限（已设置 ${maxToolCalls} 次，本轮已执行 ${totalCalls} 次），已保留当前进度。点击「继续执行」或发送「继续」即可接着完成，也可在「模型设置」中调高“本轮工具调用上限”。`,
    reasoning: reasoningParts.join('\n\n'),
    canContinue: true,
    usage: snapshotUsage(),
  };
}
