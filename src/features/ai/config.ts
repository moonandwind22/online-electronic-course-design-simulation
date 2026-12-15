/** AI 模型接入配置：任何 OpenAI Chat Completions 兼容服务均可使用。 */

export interface AiConfig {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
}

export interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  hint: string;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    hint: '在 platform.deepseek.com 创建 API Key，支持函数调用。',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    hint: '使用 OpenAI 官方 Key；部分网络环境需要代理。',
  },
  {
    id: 'dashscope',
    label: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    hint: '阿里云百炼兼容模式，Key 以 sk- 开头。',
  },
  {
    id: 'moonshot',
    label: 'Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-8k',
    hint: 'Moonshot 开放平台，兼容 OpenAI 协议。',
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    hint: '智谱开放平台，glm-4-flash 免费额度较多。',
  },
  {
    id: 'ollama',
    label: 'Ollama 本地',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
    hint: '本地模型无需 Key；启动前设置 OLLAMA_ORIGINS=* 允许浏览器跨域。',
  },
  {
    id: 'custom',
    label: '自定义 / 代理',
    baseUrl: '',
    model: '',
    hint: '填写任意兼容 /v1/chat/completions 的地址与模型名。',
  },
];

export const DEFAULT_AI_CONFIG: AiConfig = {
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  temperature: 0.2,
  maxTokens: 2048,
};

const CONFIG_KEY = 'ecs.ai.config.v1';

const sanitize = (raw: Partial<AiConfig> | null): AiConfig => {
  if (!raw) return { ...DEFAULT_AI_CONFIG };
  return {
    provider: typeof raw.provider === 'string' && raw.provider ? raw.provider : DEFAULT_AI_CONFIG.provider,
    baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl : DEFAULT_AI_CONFIG.baseUrl,
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
    model: typeof raw.model === 'string' ? raw.model : DEFAULT_AI_CONFIG.model,
    temperature:
      typeof raw.temperature === 'number' && Number.isFinite(raw.temperature)
        ? Math.min(2, Math.max(0, raw.temperature))
        : DEFAULT_AI_CONFIG.temperature,
    maxTokens:
      typeof raw.maxTokens === 'number' && Number.isFinite(raw.maxTokens)
        ? Math.min(16384, Math.max(256, Math.round(raw.maxTokens)))
        : DEFAULT_AI_CONFIG.maxTokens,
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

export function isAiConfigured(config: AiConfig): boolean {
  return Boolean(config.baseUrl.trim() && config.model.trim());
}

export function providerLabel(id: string): string {
  return PROVIDER_PRESETS.find((p) => p.id === id)?.label ?? '自定义';
}
