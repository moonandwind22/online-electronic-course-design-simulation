import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_AI_CONFIG,
  PROVIDER_PRESETS,
  normalizeAiConfig,
  reasoningEffortsFor,
  supportsThinking,
  type AiConfig,
} from '../src/features/ai/config';
import { chatCompletionStream, testAiConnection, TEMPERATURE_RETRY_TIMEOUT_MS } from '../src/features/ai/client';

const configFor = (provider: string, patch: Partial<AiConfig> = {}): AiConfig => ({
  ...DEFAULT_AI_CONFIG,
  provider,
  baseUrl: `https://mock.local/${provider}/v1`,
  apiKey: 'sk-test',
  model: 'mock-model',
  ...patch,
});

const sseResponse = (): Response => {
  const body = [
    'data: {"choices":[{"delta":{"content":"OK"}}]}',
    '',
    'data: [DONE]',
    '',
  ].join('\n');
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
};

const captureBody = async (config: AiConfig) => {
  let captured: Record<string, unknown> = {};
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    captured = JSON.parse(String(init?.body ?? '{}'));
    return sseResponse();
  });
  vi.stubGlobal('fetch', fetchMock);
  const result = await chatCompletionStream(config, [{ role: 'user', content: 'hi' }], [], undefined, {});
  expect(result.choices?.[0]?.message?.content).toBe('OK');
  return captured;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('各供应商思考参数与默认值', () => {
  it('所有主流供应商默认开启思考并带官方强度档位', () => {
    for (const id of ['deepseek', 'openai', 'dashscope', 'moonshot', 'zhipu', 'minimax']) {
      const preset = PROVIDER_PRESETS.find((p) => p.id === id);
      expect(preset?.supportsThinking).toBe(true);
      const cfg = normalizeAiConfig({ ...configFor(id), thinking: 'disabled' });
      expect(cfg.thinking).toBe(preset?.thinkingAlwaysOn ? 'enabled' : 'disabled');
      expect(supportsThinking(cfg)).toBe(true);
    }
    expect(reasoningEffortsFor('deepseek')).toEqual(['low', 'high', 'max']);
    expect(reasoningEffortsFor('openai')).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
    expect(reasoningEffortsFor('dashscope')).toEqual(['low', 'high', 'xhigh']);
    expect(reasoningEffortsFor('moonshot')).toEqual(['low', 'high', 'max']);
    expect(reasoningEffortsFor('zhipu')).toEqual(['low', 'high', 'max']);
    expect(reasoningEffortsFor('minimax')).toEqual([]);
    expect(reasoningEffortsFor('custom')).toEqual(['low', 'medium', 'high']);
  });

  it('自定义供应商可自行设定强度', () => {
    const cfg = normalizeAiConfig({ ...configFor('custom'), reasoningEffort: 'ultra' });
    expect(cfg.reasoningEffort).toBe('ultra');
    expect(normalizeAiConfig({ ...configFor('custom'), reasoningEffort: '' }).reasoningEffort).toBe('high');
    expect(normalizeAiConfig({ ...configFor('dashscope'), reasoningEffort: 'max' }).reasoningEffort).toBe('xhigh');
  });

  it('请求体按供应商文档发送思考参数', async () => {
    const deepseek = await captureBody(configFor('deepseek'));
    expect(deepseek.thinking).toEqual({ type: 'enabled' });
    expect(deepseek.reasoning_effort).toBe('high');
    expect(deepseek.temperature).toBeUndefined();

    const openai = await captureBody(configFor('openai'));
    expect(openai.thinking).toBeUndefined();
    expect(openai.reasoning_effort).toBe('medium');
    expect(openai.temperature).toBeUndefined();

    const qwen = await captureBody(configFor('dashscope'));
    expect(qwen.enable_thinking).toBe(true);
    expect(qwen.reasoning_effort).toBe('high');
    expect(qwen.thinking).toBeUndefined();
    expect(qwen.temperature).toBeUndefined();

    const kimi = await captureBody(configFor('moonshot'));
    expect(kimi.thinking).toBeUndefined();
    expect(kimi.reasoning_effort).toBe('max');
    expect(kimi.temperature).toBeUndefined();

    const glm = await captureBody(configFor('zhipu'));
    expect(glm.thinking).toBeUndefined();
    expect(glm.reasoning_effort).toBe('max');
    expect(glm.temperature).toBeUndefined();

    const minimax = await captureBody(configFor('minimax'));
    expect(minimax.thinking).toEqual({ type: 'adaptive' });
    expect(minimax.reasoning_split).toBe(true);
    expect(minimax.reasoning_effort).toBeUndefined();
    expect(minimax.temperature).toBeUndefined();

    const custom = await captureBody(configFor('custom', { reasoningEffort: 'ultra' }));
    expect(custom.thinking).toEqual({ type: 'enabled' });
    expect(custom.reasoning_effort).toBe('ultra');
    expect(custom.temperature).toBeUndefined();

    const customOff = await captureBody(configFor('custom', { thinking: 'disabled', temperature: 0.2 }));
    expect(customOff.thinking).toEqual({ type: 'disabled' });
    expect(customOff.reasoning_effort).toBeUndefined();
    expect(customOff.temperature).toBe(0.2);
  });
});

describe('温度限制与无响应自动调整随机性', () => {
  it('HTTP 400 invalid temperature 时自动改为 temperature=1 并重试', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      bodies.push(body);
      if (bodies.length === 1) {
        return new Response(
          JSON.stringify({ error: { message: 'invalid temperature: only 1 is allowed for this model' } }),
          { status: 400, headers: { 'content-type': 'application/json' } },
        );
      }
      return sseResponse();
    });
    vi.stubGlobal('fetch', fetchMock);
    const onAdjusted = vi.fn();
    const config = configFor('custom', { thinking: 'disabled', temperature: 0 });
    const result = await chatCompletionStream(
      config,
      [{ role: 'user', content: 'hi' }],
      [],
      undefined,
      {},
      { onTemperatureAdjusted: onAdjusted },
    );
    expect(result.choices?.[0]?.message?.content).toBe('OK');
    expect(bodies[0].temperature).toBe(0);
    expect(bodies[1].temperature).toBe(1);
    expect(onAdjusted).toHaveBeenCalledWith(1, 'temperature-error');
  });

  it('数秒无响应时自动调整随机性并重试', async () => {
    vi.useFakeTimers();
    const bodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      bodies.push(body);
      if (bodies.length === 1) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      }
      return Promise.resolve(sseResponse());
    });
    vi.stubGlobal('fetch', fetchMock);
    const onAdjusted = vi.fn();
    const config = configFor('custom', { thinking: 'disabled', temperature: 0 });
    const pending = chatCompletionStream(
      config,
      [{ role: 'user', content: 'hi' }],
      [],
      undefined,
      {},
      { onTemperatureAdjusted: onAdjusted },
    );
    await vi.advanceTimersByTimeAsync(TEMPERATURE_RETRY_TIMEOUT_MS);
    const result = await pending;
    expect(result.choices?.[0]?.message?.content).toBe('OK');
    expect(bodies).toHaveLength(2);
    expect(bodies[0].temperature).toBe(0);
    expect(bodies[1].temperature).toBe(1);
    expect(onAdjusted).toHaveBeenCalledWith(1, 'no-response');
  });

  it('测试连接遇到温度限制也会自动重试', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      bodies.push(body);
      if (bodies.length === 1) {
        return new Response(JSON.stringify({ error: { message: 'invalid temperature: only 1 is allowed' } }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await testAiConnection(configFor('custom', { thinking: 'disabled', temperature: 0 }));
    expect(result.ok).toBe(true);
    expect(result.temperatureAdjusted).toBe(1);
    expect(result.text).toContain('自动将随机性调整为 1');
    expect(bodies[1].temperature).toBe(1);
  });
});
