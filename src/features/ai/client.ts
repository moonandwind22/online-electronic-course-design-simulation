import type { AiConfig } from './config';

/** OpenAI Chat Completions 兼容协议的最小类型集合。 */

export interface ApiToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ApiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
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
      tool_calls?: ApiToolCall[];
    };
  }>;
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

const endpointOf = (baseUrl: string): string => `${baseUrl.trim().replace(/\/+$/, '')}/chat/completions`;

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

export function chatCompletion(
  config: AiConfig,
  messages: ApiMessage[],
  tools: ToolDefinition[],
  signal?: AbortSignal,
): Promise<ChatResponse> {
  return postCompletion(
    config,
    {
      model: config.model.trim(),
      messages,
      temperature: config.temperature,
      max_tokens: config.maxTokens,
      ...(tools.length > 0 ? { tools, tool_choice: 'auto' } : {}),
    },
    signal,
  );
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
      max_tokens: 8,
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
            ? ' 请检查 Base URL 是否包含正确的版本路径（通常以 /v1 结尾）。'
            : '';
      return { ok: false, text: `${error.message}${hint}` };
    }
    return { ok: false, text: error instanceof Error ? error.message : '连接失败' };
  }
}
