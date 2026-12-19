/** AI 模型接入配置：任何 OpenAI Chat Completions 兼容服务均可使用。 */

export type ThinkingMode = 'enabled' | 'disabled';
export type ReasoningEffort = 'low' | 'high' | 'max';

export interface AiConfig {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  contextTokens: number;
  maxTokens: number;
  thinking: ThinkingMode;
  reasoningEffort: ReasoningEffort;
  /** 单轮用户消息内最多允许 AI 调用的工具次数上限。 */
  toolCallLimit: number;
}

export interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  hint: string;
  models: string[];
  contextTokens: number;
  supportsThinking: boolean;
}

export const CONTEXT_PRESETS = [
  { value: 131072, label: '128K' },
  { value: 262144, label: '256K' },
  { value: 524288, label: '512K' },
  { value: 1048576, label: '1M' },
] as const;

export const REASONING_EFFORTS: Array<{ value: ReasoningEffort; label: string; hint: string }> = [
  { value: 'low', label: '低', hint: '响应更快，适合简单问答' },
  { value: 'high', label: '高（默认）', hint: '兼顾速度与推理质量' },
  { value: 'max', label: '最高', hint: '最充分推理，耗时与用量更高' },
];

export const TEMPERATURE_PRESETS = [
  { value: 0, label: '0.0 · 代码 / 数学 / 工具调用' },
  { value: 1, label: '1.0 · 数据抽取 / 分析' },
  { value: 1.3, label: '1.3 · 通用对话 / 翻译' },
  { value: 1.5, label: '1.5 · 创意写作' },
] as const;

export const TOOL_CALL_LIMITS = { min: 5, max: 500, default: 80 } as const;

export const TOOL_CALL_LIMIT_PRESETS = [
  { value: 20, label: '20 次 · 简单问答 / 单点修改' },
  { value: 80, label: '80 次 · 常规设计（推荐）' },
  { value: 160, label: '160 次 · 复杂多模块 / 固件联调' },
  { value: 300, label: '300 次 · 大型布线 / 批量操作' },
] as const;

export const TOOL_CALL_LIMIT_HINT =
  '推荐 80 次：常规电路设计、布线与仿真验证；简单问答/单点修改 20 次；复杂多模块或固件+串口联调 160 次；大型批量调整 300 次。达到上限会暂停并保留进度，可点「继续执行」或调高上限。';

export const clampToolCallLimit = (value: unknown): number => {
  const numeric = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  if (!Number.isFinite(numeric)) return TOOL_CALL_LIMITS.default;
  return Math.min(TOOL_CALL_LIMITS.max, Math.max(TOOL_CALL_LIMITS.min, Math.round(numeric)));
};

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    hint: 'DeepSeek-V4.1-Flash：1M 上下文、384K 输出，支持工具调用、思考模式与图像理解。',
    models: ['deepseek-flash', 'deepseek-v4-pro'],
    contextTokens: 1048576,
    supportsThinking: true,
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-6.3-astra',
    hint: '使用 OpenAI 官方 Key；默认 gpt-6.3-astra（1M 上下文旗舰模型）。',
    models: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'],
    contextTokens: 1048576,
    supportsThinking: false,
  },
  {
    id: 'dashscope',
    label: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen4-max',
    hint: '阿里云百炼兼容模式；默认 qwen4-max（1M 上下文旗舰模型），Key 以 sk- 开头。',
    models: ['qwen4-max', 'qwen3.7-plus', 'qwen3.8-flash', 'qwen4-35b-a3b'],
    contextTokens: 1048576,
    supportsThinking: false,
  },
  {
    id: 'moonshot',
    label: 'Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'kimi-k3.1-pro',
    hint: 'Moonshot 开放平台；默认 kimi-k3.1-pro（1M 上下文旗舰模型），兼容 OpenAI 协议。',
    models: ['kimi-k3.1-pro', 'kimi-k3.1-pro-highspeed', 'kimi-k3'],
    contextTokens: 1048576,
    supportsThinking: false,
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-5.4',
    hint: '智谱开放平台；默认 glm-5.4（1M 上下文旗舰模型）。',
    models: ['glm-5.4', 'glm-5.3', 'glm-5.3-flash', 'glm-5.3-flashx'],
    contextTokens: 1048576,
    supportsThinking: false,
  },
  {
    id: 'minimax',
    label: 'MiniMax',
    baseUrl: 'https://api.minimax.cn/v1',
    model: 'MiniMax-M3',
    hint: 'MiniMax 开放平台 OpenAI 兼容接口；默认 MiniMax-M3（1M 上下文）。',
    models: ['MiniMax-M3', 'MiniMax-M2.7', 'MiniMax-M2.7-highspeed'],
    contextTokens: 1048576,
    supportsThinking: false,
  },
  {
    id: 'ollama',
    label: 'Ollama 本地',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
    hint: '本地模型无需 Key；启动前设置 OLLAMA_ORIGINS=* 允许浏览器跨域。',
    models: ['qwen2.5:7b', 'llama3.1:8b', 'deepseek-r1:7b'],
    contextTokens: 131072,
    supportsThinking: false,
  },
  {
    id: 'custom',
    label: '自定义 / 代理',
    baseUrl: '',
    model: '',
    hint: '填写任意兼容 /v1/chat/completions 的地址。若代理 DeepSeek，可使用思考模式。',
    models: [],
    contextTokens: 131072,
    supportsThinking: true,
  },
];

export const DEFAULT_AI_CONFIG: AiConfig = {
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com',
  apiKey: '',
  model: 'deepseek-flash',
  temperature: 0,
  contextTokens: 1048576,
  maxTokens: 8192,
  thinking: 'enabled',
  reasoningEffort: 'high',
  toolCallLimit: TOOL_CALL_LIMITS.default,
};

const CONFIG_KEY = 'ecs.ai.config.v1';

export const normalizeBaseUrl = (baseUrl: string): string => baseUrl.trim().replace(/\/+$/, '');

export const providerPreset = (id: string): ProviderPreset | undefined =>
  PROVIDER_PRESETS.find((p) => p.id === id);

export const supportsThinking = (config: Pick<AiConfig, 'provider' | 'baseUrl'>): boolean => {
  const preset = providerPreset(config.provider);
  if (preset?.supportsThinking) return true;
  return /deepseek/i.test(config.baseUrl);
};

export const contextWindowLabel = (tokens: number): string =>
  CONTEXT_PRESETS.find((p) => p.value === tokens)?.label ?? `${Math.round(tokens / 1024)}K`;

export const modelSuggestions = (id: string): string[] => providerPreset(id)?.models ?? [];

/** 获取过模型列表后只展示接口返回的模型名；未获取时展示当前模型与预设推荐模型。 */
export const resolveModelOptions = (
  provider: string,
  currentModel: string,
  fetchedModels: string[],
): string[] =>
  fetchedModels.length > 0
    ? [...fetchedModels]
    : [...new Set([currentModel, ...modelSuggestions(provider)].filter((model): model is string => Boolean(model)))];

const LEGACY_DEFAULT_MODELS: Record<string, string[]> = {
  deepseek: ['deepseek-chat', 'deepseek-v4-flash'],
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
  dashscope: ['qwen-plus', 'qwen-max', 'qwen-turbo'],
  moonshot: ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k'],
  zhipu: ['glm-4-flash', 'glm-4-plus'],
};

const sanitize = (raw: Partial<AiConfig> | null): AiConfig => {
  if (!raw) return { ...DEFAULT_AI_CONFIG };
  const provider =
    typeof raw.provider === 'string' && raw.provider ? raw.provider : DEFAULT_AI_CONFIG.provider;
  const preset = providerPreset(provider) ?? providerPreset(DEFAULT_AI_CONFIG.provider) ?? PROVIDER_PRESETS[0];
  let baseUrl = typeof raw.baseUrl === 'string' ? raw.baseUrl : preset.baseUrl;
  let model = typeof raw.model === 'string' ? raw.model : preset.model;
  if (provider !== 'custom' && LEGACY_DEFAULT_MODELS[provider]?.includes(model)) model = preset.model;
  if (provider === 'deepseek' && /api\.deepseek\.com/i.test(baseUrl)) {
    if (normalizeBaseUrl(baseUrl) === 'https://api.deepseek.com/v1') baseUrl = preset.baseUrl;
  }
  const contextTokens = CONTEXT_PRESETS.some((p) => p.value === raw.contextTokens)
    ? (raw.contextTokens as number)
    : preset.contextTokens;
  return {
    provider,
    baseUrl,
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
    model: model || preset.model,
    temperature:
      typeof raw.temperature === 'number' && Number.isFinite(raw.temperature)
        ? Math.min(2, Math.max(0, raw.temperature))
        : DEFAULT_AI_CONFIG.temperature,
    contextTokens,
    maxTokens:
      typeof raw.maxTokens === 'number' && Number.isFinite(raw.maxTokens)
        ? Math.min(393216, Math.max(256, Math.round(raw.maxTokens)))
        : DEFAULT_AI_CONFIG.maxTokens,
    thinking: raw.thinking === 'disabled' ? 'disabled' : 'enabled',
    reasoningEffort:
      raw.reasoningEffort === 'low' || raw.reasoningEffort === 'max'
        ? raw.reasoningEffort
        : 'high',
    toolCallLimit: clampToolCallLimit(raw.toolCallLimit),
  };
};

export function loadAiConfig(): AiConfig {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_AI_CONFIG };
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    return sanitize(raw ? (JSON.parse(raw) as Partial<AiConfig>) : null);
  } catch {
    return { ...DEFAULT_AI_CONFIG };
  }
}

export function persistAiConfig(config: AiConfig): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(sanitize(config)));
  } catch {
    // 隐私模式下 localStorage 可能不可写，静默忽略。
  }
}

export function normalizeAiConfig(config: AiConfig): AiConfig {
  return sanitize(config);
}

export function isAiConfigured(config: AiConfig): boolean {
  return Boolean(config.baseUrl.trim() && config.model.trim());
}

export function providerLabel(id: string): string {
  return providerPreset(id)?.label ?? '自定义';
}
