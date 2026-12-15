import type { AiConfig } from './config';
import { normalizeBaseUrl, supportsThinking } from './config';

/** OpenAI Chat Completions 兼容协议的最小类型集合。 */

export interface ApiToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export type ApiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'auto' | 'low' | 'high' | 'original' } };

export interface ApiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | ApiContentPart[] | null;
  reasoning_content?: string;
  tool_calls?: ApiToolCall[];
  tool_call_id?: string;
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatResponse {
  choices?: Array<{
    message?: {
      role?: string;
      content?: string | null;
      reasoning_content?: string | null;
      tool_calls?: ApiToolCall[];
    };
  }>;
  error?: { message?: string };
}

interface StreamToolCallDelta {
  index?: number;
  id?: string;
  type?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
}

interface StreamDelta {
  content?: string | null;
  reasoning_content?: string | null;
  reasoning?: string | null;
  tool_calls?: StreamToolCallDelta[];
}

interface StreamChunk {
  choices?: Array<{
    delta?: StreamDelta;
    message?: {
      role?: string;
      content?: string | null;
      reasoning_content?: string | null;
      tool_calls?: ApiToolCall[];
    };
  }>;
  error?: { message?: string };
}

export interface StreamHandlers {
  onContent?: (delta: string) => void;
  onReasoning?: (delta: string) => void;
}

export class AiRequestError extends Error {
  status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = 'AiRequestError';
    this.status = status;
  }
}

const endpointOf = (baseUrl: string): string => `${normalizeBaseUrl(baseUrl)}/chat/completions`;

const errorMessageOf = (status: number, body: string): string => {
  try {
    const parsed = JSON.parse(body) as ChatResponse;
    const message = parsed.error?.message;
    if (message) return `${message}（HTTP ${status}）`;
  } catch {
    // 非 JSON 错误体，继续回退到纯文本。
  }
  const text = body.trim();
  return text ? `${text.slice(0, 240)}（HTTP ${status}）` : `请求失败（HTTP ${status}）`;
};

async function postCompletion(
  config: AiConfig,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<ChatResponse> {
  const baseUrl = config.baseUrl.trim();
  if (!baseUrl) throw new AiRequestError('尚未配置 AI 接口地址');
  let response: Response;
  try {
    response = await fetch(endpointOf(baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.apiKey.trim() ? { Authorization: `Bearer ${config.apiKey.trim()}` } : {}),
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new AiRequestError(
      '网络请求失败：请检查 Base URL、网络连接，或服务端是否允许浏览器跨域（CORS）。',
    );
  }
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new AiRequestError(errorMessageOf(response.status, text), response.status);
  }
  try {
    return (await response.json()) as ChatResponse;
  } catch {
    throw new AiRequestError('接口返回的不是 JSON，请确认 Base URL 指向 OpenAI 兼容接口。');
  }
}

const buildChatBody = (
  config: AiConfig,
  messages: ApiMessage[],
  tools: ToolDefinition[],
  stream: boolean,
): Record<string, unknown> => {
  const thinkingSupported = supportsThinking(config);
  const thinkingEnabled = thinkingSupported && config.thinking !== 'disabled';
  return {
    model: config.model.trim(),
    messages,
    ...(thinkingSupported ? { thinking: { type: config.thinking } } : {}),
    ...(thinkingEnabled ? { reasoning_effort: config.reasoningEffort } : {}),
    // 思考模式下 DeepSeek 不支持 temperature；关闭思考或非思考模型时才发送。
    ...(thinkingEnabled ? {} : { temperature: config.temperature }),
    max_tokens: config.maxTokens,
    ...(tools.length > 0 ? { tools, tool_choice: 'auto' } : {}),
    ...(stream ? { stream: true } : {}),
  };
};

export function chatCompletion(
  config: AiConfig,
  messages: ApiMessage[],
  tools: ToolDefinition[],
  signal?: AbortSignal,
): Promise<ChatResponse> {
  return postCompletion(config, buildChatBody(config, messages, tools, false), signal);
}

/**
 * 流式对话：逐块回调思考过程与正文，最终返回聚合后的 assistant 消息。
 * 若服务端忽略 stream 直接返回 JSON，也会自动按非流式响应处理。
 */
export async function chatCompletionStream(
  config: AiConfig,
  messages: ApiMessage[],
  tools: ToolDefinition[],
  signal: AbortSignal | undefined,
  handlers: StreamHandlers,
): Promise<ChatResponse> {
  const baseUrl = config.baseUrl.trim();
  if (!baseUrl) throw new AiRequestError('尚未配置 AI 接口地址');
  let response: Response;
  try {
    response = await fetch(endpointOf(baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(config.apiKey.trim() ? { Authorization: `Bearer ${config.apiKey.trim()}` } : {}),
      },
      body: JSON.stringify(buildChatBody(config, messages, tools, true)),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new AiRequestError(
      '网络请求失败：请检查 Base URL、网络连接，或服务端是否允许浏览器跨域（CORS）。',
    );
  }
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new AiRequestError(errorMessageOf(response.status, text), response.status);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    const parsed = (await response.json()) as ChatResponse;
    const message = parsed.choices?.[0]?.message;
    if (message?.reasoning_content) handlers.onReasoning?.(message.reasoning_content);
    if (message?.content) handlers.onContent?.(message.content);
    return parsed;
  }
  if (!contentType.includes('text/event-stream')) {
    const text = await response.text().catch(() => '');
    throw new AiRequestError(
      `接口返回了非流式内容${text ? `：${text.slice(0, 160)}` : '，请确认服务支持流式输出。'}`,
    );
  }
  if (!response.body) throw new AiRequestError('流式响应没有内容。');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let reasoning = '';
  const toolCalls: ApiToolCall[] = [];
  let errorText = '';

  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(':') || !trimmed.startsWith('data:')) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === '[DONE]') return;
    let chunk: StreamChunk;
    try {
      chunk = JSON.parse(data) as StreamChunk;
    } catch {
      return;
    }
    if (chunk.error?.message) {
      errorText = chunk.error.message;
      return;
    }
    const choice = chunk.choices?.[0];
    if (!choice) return;
    const delta = choice.delta;
    if (delta) {
      const reasoningDelta = delta.reasoning_content ?? delta.reasoning;
      if (reasoningDelta) {
        reasoning += reasoningDelta;
        handlers.onReasoning?.(reasoningDelta);
      }
      if (delta.content) {
        content += delta.content;
        handlers.onContent?.(delta.content);
      }
      if (delta.tool_calls) {
        delta.tool_calls.forEach((part, position) => {
          const index = typeof part.index === 'number' ? part.index : position;
          const target =
            toolCalls[index] ??
            { id: '', type: 'function' as const, function: { name: '', arguments: '' } };
          if (part.id) target.id = part.id;
          if (part.function?.name) target.function.name = part.function.name;
          if (part.function?.arguments) target.function.arguments += part.function.arguments;
          toolCalls[index] = target;
        });
      }
    }
    // 少数兼容服务会在流里直接给完整 message。
    if (choice.message) {
      if (!content && choice.message.content) {
        content = choice.message.content;
        handlers.onContent?.(content);
      }
      if (!reasoning && choice.message.reasoning_content) {
        reasoning = choice.message.reasoning_content;
        handlers.onReasoning?.(reasoning);
      }
      if (toolCalls.length === 0 && choice.message.tool_calls) {
        toolCalls.push(...choice.message.tool_calls);
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      handleLine(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf('\n');
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) handleLine(buffer);
  if (errorText) throw new AiRequestError(errorText);

  const usableCalls = toolCalls
    .filter((call): call is ApiToolCall => Boolean(call && call.function.name))
    .map((call, index) => ({ ...call, id: call.id || `call_${index + 1}` }));

  return {
    choices: [
      {
        message: {
          role: 'assistant',
          content,
          reasoning_content: reasoning,
          ...(usableCalls.length > 0 ? { tool_calls: usableCalls } : {}),
        },
      },
    ],
  };
}

export interface ModelListResult {
  ok: boolean;
  models: string[];
  message: string;
}

interface ModelListResponse {
  data?: unknown;
  models?: unknown;
  error?: { message?: string };
}

/** 拉取 OpenAI 兼容的 /models 列表，用于填写 Key 后自动补全模型名。 */
export async function fetchModelList(config: AiConfig): Promise<ModelListResult> {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  if (!baseUrl) return { ok: false, models: [], message: '请先填写 Base URL。' };
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/models`, {
      headers: {
        ...(config.apiKey.trim() ? { Authorization: `Bearer ${config.apiKey.trim()}` } : {}),
      },
    });
  } catch {
    return {
      ok: false,
      models: [],
      message: '获取模型列表失败：请检查网络、Base URL 或服务端 CORS 设置。',
    };
  }
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    return { ok: false, models: [], message: errorMessageOf(response.status, text) };
  }
  let parsed: ModelListResponse;
  try {
    parsed = (await response.json()) as ModelListResponse;
  } catch {
    return { ok: false, models: [], message: '模型列表接口返回的不是 JSON。' };
  }
  const rawList = Array.isArray(parsed.data)
    ? parsed.data
    : Array.isArray(parsed.models)
      ? parsed.models
      : Array.isArray(parsed)
        ? parsed
        : [];
  const models = [
    ...new Set(
      rawList
        .map((item) => {
          if (typeof item === 'string') return item;
          if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
            return (item as { id: string }).id;
          }
          return null;
        })
        .filter((id): id is string => Boolean(id)),
    ),
  ].sort((a, b) => a.localeCompare(b));
  return {
    ok: true,
    models,
    message: models.length > 0 ? `已获取 ${models.length} 个模型` : '接口未返回可用模型，请手动填写模型名。',
  };
}

export interface ConnectionTestResult {
  ok: boolean;
  text: string;
}

/** 设置页的“测试连接”：发一条最小请求，验证地址、Key 与模型名。 */
export async function testAiConnection(config: AiConfig): Promise<ConnectionTestResult> {
  try {
    const response = await postCompletion(config, {
      model: config.model.trim(),
      messages: [{ role: 'user', content: '只回复 OK' }],
      temperature: 0,
      max_tokens: 32,
    });
    const content = response.choices?.[0]?.message?.content;
    return {
      ok: true,
      text: content ? `连接成功，模型回复：${content.slice(0, 40)}` : '连接成功，模型已响应。',
    };
  } catch (error) {
    if (error instanceof AiRequestError) {
      const hint =
        error.status === 401 || error.status === 403
          ? ' 请检查 API Key 是否有效。'
          : error.status === 404
            ? ' 请检查 Base URL 是否正确（DeepSeek 为 https://api.deepseek.com）。'
            : '';
      return { ok: false, text: `${error.message}${hint}` };
    }
    return { ok: false, text: error instanceof Error ? error.message : '连接失败' };
  }
}
