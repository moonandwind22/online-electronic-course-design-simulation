import type { AiConfig } from './config';
import { normalizeBaseUrl, providerPreset, supportsThinking } from './config';

export interface ApiToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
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
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ApiUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number;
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
  usage?: ApiUsage;
  error?: { message?: string };
}

export interface StreamHandlers {
  onContent?: (delta: string) => void;
  onReasoning?: (delta: string) => void;
}

interface StreamChunk {
  choices?: Array<{
    delta?: {
      content?: string | null;
      reasoning_content?: string | null;
      reasoning?: string | null;
      tool_calls?: Array<{
        index?: number;
        id?: string;
        type?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
    message?: {
      role?: string;
      content?: string | null;
      reasoning_content?: string | null;
      tool_calls?: ApiToolCall[];
    };
  }>;
  usage?: ApiUsage | null;
  error?: { message?: string };
}

export class AiRequestError extends Error {
  status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.name = 'AiRequestError';
    this.status = status;
  }
}

const TEMPERATURE_ERROR_PATTERN = /invalid temperature|only 1 is allowed|temperature[^\n]*(only|must|allowed|unsupported|not supported)/i;

export const isTemperatureError = (error: unknown): boolean =>
  error instanceof AiRequestError && error.status === 400 && TEMPERATURE_ERROR_PATTERN.test(error.message);

/** 模型请求在数秒内没有任何响应时，自动调整随机性并重试一次。 */
export const TEMPERATURE_RETRY_TIMEOUT_MS = 6000;

export type TemperatureAdjustReason = 'temperature-error' | 'no-response';

export interface ChatRetryOptions {
  onTemperatureAdjusted?: (temperature: number, reason: TemperatureAdjustReason) => void;
}

class NoResponseTimeoutError extends Error {
  constructor() {
    super('模型数秒无响应');
    this.name = 'NoResponseTimeoutError';
  }
}

const normalizeUsage = (raw: ApiUsage | null | undefined): ApiUsage | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const prompt = typeof raw.prompt_tokens === 'number' ? raw.prompt_tokens : 0;
  const completion = typeof raw.completion_tokens === 'number' ? raw.completion_tokens : 0;
  const total = typeof raw.total_tokens === 'number' ? raw.total_tokens : prompt + completion;
  if (prompt === 0 && completion === 0 && total === 0) return undefined;
  return {
    prompt_tokens: prompt,
    completion_tokens: completion,
    total_tokens: total,
    ...(typeof raw.prompt_cache_hit_tokens === 'number' ? { prompt_cache_hit_tokens: raw.prompt_cache_hit_tokens } : {}),
    ...(typeof raw.prompt_cache_miss_tokens === 'number' ? { prompt_cache_miss_tokens: raw.prompt_cache_miss_tokens } : {}),
  };
};

const endpointOf = (baseUrl: string): string => `${normalizeBaseUrl(baseUrl)}/chat/completions`;

const errorMessageOf = (status: number, body: string): string => {
  try {
    const parsed = JSON.parse(body) as ChatResponse;
    if (parsed.error?.message) return `${parsed.error.message}（HTTP ${status}）`;
  } catch {
    // ignore
  }
  const text = body.trim();
  return text ? `${text.slice(0, 240)}（HTTP ${status}）` : `请求失败（HTTP ${status}）`;
};

const buildChatBody = (
  config: AiConfig,
  messages: ApiMessage[],
  tools: ToolDefinition[],
  stream: boolean,
  includeUsage = true,
  temperatureOverride?: number | null,
): Record<string, unknown> => {
  const preset = providerPreset(config.provider);
  const thinkingSupported = supportsThinking(config);
  const thinkingEnabled =
    thinkingSupported && (Boolean(preset?.thinkingAlwaysOn) || config.thinking === 'enabled');
  const style = preset?.thinkingStyle ?? 'thinking-object';
  const thinkingFields: Record<string, unknown> = {};
  if (thinkingSupported) {
    if (style === 'thinking-object') {
      thinkingFields.thinking = { type: thinkingEnabled ? 'enabled' : 'disabled' };
    } else if (style === 'enable-thinking') {
      thinkingFields.enable_thinking = thinkingEnabled;
    } else if (style === 'minimax') {
      thinkingFields.thinking = { type: thinkingEnabled ? 'adaptive' : 'disabled' };
      thinkingFields.reasoning_split = true;
    }
  }
  const efforts = preset?.reasoningEfforts ?? [];
  const sendEffort = thinkingEnabled && efforts.length > 0 && Boolean(config.reasoningEffort);
  const temperature =
    temperatureOverride !== undefined ? temperatureOverride : thinkingEnabled ? null : config.temperature;
  return {
    model: config.model.trim(),
    messages,
    ...thinkingFields,
    ...(sendEffort ? { reasoning_effort: config.reasoningEffort } : {}),
    ...(temperature !== null ? { temperature } : {}),
    max_tokens: config.maxTokens,
    ...(tools.length > 0 ? { tools, tool_choice: 'auto' } : {}),
    ...(stream ? { stream: true, ...(includeUsage ? { stream_options: { include_usage: true } } : {}) } : {}),
  };
};

async function postCompletion(
  config: AiConfig,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<ChatResponse> {
  if (!config.baseUrl.trim()) throw new AiRequestError('尚未配置 AI 接口地址');
  let response: Response;
  try {
    response = await fetch(endpointOf(config.baseUrl), {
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
    throw new AiRequestError('网络请求失败：请检查 Base URL、网络连接或服务端 CORS。');
  }
  if (!response.ok) {
    throw new AiRequestError(errorMessageOf(response.status, await response.text().catch(() => '')), response.status);
  }
  try {
    const parsed = (await response.json()) as ChatResponse;
    const { usage: rawUsage, ...rest } = parsed;
    const usage = normalizeUsage(rawUsage);
    return { ...rest, ...(usage ? { usage } : {}) };
  } catch {
    throw new AiRequestError('接口返回的不是 JSON，请确认 Base URL 指向 OpenAI 兼容接口。');
  }
}

export function chatCompletion(
  config: AiConfig,
  messages: ApiMessage[],
  tools: ToolDefinition[],
  signal?: AbortSignal,
): Promise<ChatResponse> {
  return postCompletion(config, buildChatBody(config, messages, tools, false), signal);
}

const linkAbortSignal = (signal: AbortSignal | undefined, controller: AbortController): (() => void) => {
  if (!signal) return () => {};
  if (signal.aborted) {
    controller.abort();
    return () => {};
  }
  const onAbort = () => controller.abort();
  signal.addEventListener('abort', onAbort, { once: true });
  return () => signal.removeEventListener('abort', onAbort);
};

export async function chatCompletionStream(
  config: AiConfig,
  messages: ApiMessage[],
  tools: ToolDefinition[],
  signal: AbortSignal | undefined,
  handlers: StreamHandlers,
  retry?: ChatRetryOptions,
): Promise<ChatResponse> {
  if (!config.baseUrl.trim()) throw new AiRequestError('尚未配置 AI 接口地址');
  const preset = providerPreset(config.provider);
  const thinkingEnabled =
    supportsThinking(config) && (Boolean(preset?.thinkingAlwaysOn) || config.thinking === 'enabled');
  const initialTemperature = thinkingEnabled ? null : config.temperature;
  const canAdjustTemperature = initialTemperature !== null && initialTemperature !== 1;

  const attempt = async (
    temperatureOverride: number | null | undefined,
    allowIdleRetry: boolean,
  ): Promise<ChatResponse> => {
    const controller = new AbortController();
    const unlink = linkAbortSignal(signal, controller);
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    let idleExpired = false;
    let responseStarted = false;
    const clearIdle = () => {
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = undefined;
      }
    };
    const markResponse = () => {
      if (responseStarted) return;
      responseStarted = true;
      clearIdle();
    };
    const armIdle = () => {
      if (!allowIdleRetry) return;
      idleTimer = setTimeout(() => {
        idleExpired = true;
        controller.abort();
      }, TEMPERATURE_RETRY_TIMEOUT_MS);
    };
    const request = (body: Record<string, unknown>) =>
      fetch(endpointOf(config.baseUrl), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          ...(config.apiKey.trim() ? { Authorization: `Bearer ${config.apiKey.trim()}` } : {}),
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

    try {
      armIdle();
      let response: Response;
      try {
        response = await request(buildChatBody(config, messages, tools, true, true, temperatureOverride));
        if (!response.ok) {
          const errorBody = await response.text().catch(() => '');
          // 部分 OpenAI 兼容网关不认识 stream_options，遇到 400 时降级重试。
          if (response.status === 400 && /stream_options|include_usage/i.test(errorBody)) {
            response = await request(buildChatBody(config, messages, tools, true, false, temperatureOverride));
            if (!response.ok) {
              throw new AiRequestError(
                errorMessageOf(response.status, await response.text().catch(() => '')),
                response.status,
              );
            }
          } else {
            throw new AiRequestError(errorMessageOf(response.status, errorBody), response.status);
          }
        }
      } catch (error) {
        if (idleExpired) throw new NoResponseTimeoutError();
        if (error instanceof DOMException && error.name === 'AbortError') throw error;
        if (error instanceof AiRequestError) throw error;
        throw new AiRequestError('网络请求失败：请检查 Base URL、网络连接或服务端 CORS。');
      }

      const contentType = response.headers.get('content-type') ?? '';
      if (contentType.includes('application/json')) {
        let parsed: ChatResponse;
        try {
          parsed = (await response.json()) as ChatResponse;
        } catch {
          if (idleExpired) throw new NoResponseTimeoutError();
          throw new AiRequestError('接口返回的不是 JSON，请确认 Base URL 指向 OpenAI 兼容接口。');
        }
        markResponse();
        const message = parsed.choices?.[0]?.message;
        if (message?.reasoning_content) handlers.onReasoning?.(message.reasoning_content);
        if (message?.content) handlers.onContent?.(message.content);
        const { usage: rawUsage, ...rest } = parsed;
        const usage = normalizeUsage(rawUsage);
        return { ...rest, ...(usage ? { usage } : {}) };
      }
      if (!contentType.includes('text/event-stream')) {
        throw new AiRequestError('接口未返回流式内容，请确认服务支持 stream。');
      }
      if (!response.body) throw new AiRequestError('流式响应没有内容。');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let content = '';
      let reasoning = '';
      let errorText = '';
      let usage: ApiUsage | undefined;
      const toolCalls: ApiToolCall[] = [];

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
        const chunkUsage = normalizeUsage(chunk.usage);
        if (chunkUsage) usage = chunkUsage;
        const choice = chunk.choices?.[0];
        if (choice) markResponse();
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
          delta.tool_calls?.forEach((part, position) => {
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

      try {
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
      } catch (error) {
        if (idleExpired) throw new NoResponseTimeoutError();
        if (error instanceof DOMException && error.name === 'AbortError') throw error;
        if (error instanceof AiRequestError) throw error;
        throw new AiRequestError('流式响应中断，请检查网络。');
      }
      markResponse();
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
        ...(usage ? { usage } : {}),
      };
    } finally {
      clearIdle();
      unlink();
    }
  };

  try {
    return await attempt(undefined, canAdjustTemperature);
  } catch (error) {
    if (signal?.aborted) throw error;
    const temperatureError = isTemperatureError(error);
    const timeoutError = error instanceof NoResponseTimeoutError;
    if (!temperatureError && !timeoutError) throw error;
    const reason: TemperatureAdjustReason = temperatureError ? 'temperature-error' : 'no-response';
    const result = await attempt(1, false);
    retry?.onTemperatureAdjusted?.(1, reason);
    return result;
  }
}

export interface ModelListResult {
  ok: boolean;
  models: string[];
  message: string;
}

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
    return { ok: false, models: [], message: '获取模型列表失败：请检查网络、Base URL 或 CORS。' };
  }
  if (!response.ok) {
    return {
      ok: false,
      models: [],
      message: errorMessageOf(response.status, await response.text().catch(() => '')),
    };
  }
  let parsed: { data?: unknown; models?: unknown };
  try {
    parsed = (await response.json()) as { data?: unknown; models?: unknown };
  } catch {
    return { ok: false, models: [], message: '模型列表接口返回的不是 JSON。' };
  }
  const rawList = Array.isArray(parsed.data)
    ? parsed.data
    : Array.isArray(parsed.models)
      ? parsed.models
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
    message: models.length > 0 ? `已获取 ${models.length} 个模型` : '接口未返回模型，请手动填写。',
  };
}

export interface ConnectionTestResult {
  ok: boolean;
  text: string;
  temperatureAdjusted?: number;
}

export async function testAiConnection(config: AiConfig): Promise<ConnectionTestResult> {
  const messages: ApiMessage[] = [{ role: 'user', content: '只回复 OK' }];
  const testBody = (temperatureOverride?: number | null) => ({
    ...buildChatBody(config, messages, [], false, true, temperatureOverride),
    max_tokens: 32,
  });
  const success = (response: ChatResponse, adjusted?: number): ConnectionTestResult => {
    const content = response.choices?.[0]?.message?.content;
    const base = content ? `连接成功：${content.slice(0, 40)}` : '连接成功，模型已响应。';
    return adjusted === undefined
      ? { ok: true, text: base }
      : { ok: true, text: `${base}（已自动将随机性调整为 ${adjusted}）`, temperatureAdjusted: adjusted };
  };
  let failure: unknown;
  try {
    return success(await postCompletion(config, testBody()));
  } catch (error) {
    failure = error;
  }
  if (isTemperatureError(failure)) {
    try {
      return success(await postCompletion(config, testBody(1)), 1);
    } catch (retryError) {
      failure = retryError;
    }
  }
  if (failure instanceof AiRequestError) {
    const hint =
      failure.status === 401 || failure.status === 403
        ? ' 请检查 API Key。'
        : failure.status === 404
          ? ' 请检查 Base URL（DeepSeek 为 https://api.deepseek.com）。'
          : '';
    return { ok: false, text: `${failure.message}${hint}` };
  }
  return { ok: false, text: failure instanceof Error ? failure.message : '连接失败' };
}
