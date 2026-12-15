import { create } from 'zustand';
import {
  isAiConfigured,
  loadAiConfig,
  normalizeAiConfig,
  normalizeBaseUrl,
  persistAiConfig,
  type AiConfig,
} from '../features/ai/config';
import { runAgent, type AgentToolRun } from '../features/ai/agent';
import { AiRequestError, fetchModelList } from '../features/ai/client';
import { uid } from '../lib/id';
import { useUiStore } from './useUiStore';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** DeepSeek 思考模式返回的 reasoning_content，需要在后续请求中回传。 */
  reasoning?: string;
  at: number;
  pending?: boolean;
  error?: boolean;
  status?: string;
  canContinue?: boolean;
  toolRuns?: AgentToolRun[];
}

interface AiState {
  config: AiConfig;
  messages: ChatMessage[];
  sending: boolean;
  models: string[];
  modelsFor: string;
  modelsLoading: boolean;
  modelsMessage: string;
  saveConfig: (config: AiConfig) => void;
  fetchModels: (config?: AiConfig) => Promise<{ ok: boolean; message: string }>;
  send: (text: string) => Promise<void>;
  stop: () => void;
  clear: () => void;
}

let controller: AbortController | null = null;

const describeError = (error: unknown): string => {
  if (error instanceof AiRequestError) {
    if (error.status === 401 || error.status === 403) {
      return `${error.message} 请在「模型设置」检查 API Key。`;
    }
    if (error.status === 404) {
      return `${error.message} 请检查 Base URL 与模型名。`;
    }
    if (error.status === 400) {
      return `${error.message} 可能是模型不支持函数调用，或参数不被接受。`;
    }
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return '未知错误';
};

export const useAiStore = create<AiState>()((set, get) => ({
  config: loadAiConfig(),
  messages: [],
  sending: false,
  models: [],
  modelsFor: '',
  modelsLoading: false,
  modelsMessage: '',

  saveConfig: (config) => {
    const next = normalizeAiConfig(config);
    persistAiConfig(next);
    const nextBase = normalizeBaseUrl(next.baseUrl);
    set({
      config: next,
      ...(get().modelsFor === nextBase ? {} : { models: [], modelsFor: '', modelsMessage: '' }),
    });
  },

  fetchModels: async (input) => {
    const target = input ?? get().config;
    if (!target.baseUrl.trim()) {
      const message = '请先填写 Base URL。';
      set({ modelsMessage: message });
      return { ok: false, message };
    }
    set({ modelsLoading: true, modelsMessage: '正在获取模型列表…' });
    try {
      const result = await fetchModelList(target);
      set({
        ...(result.ok
          ? { models: result.models, modelsFor: normalizeBaseUrl(target.baseUrl) }
          : {}),
        modelsMessage: result.message,
      });
      return { ok: result.ok, message: result.message };
    } catch {
      const message = '获取模型列表失败，请手动填写模型名。';
      set({ modelsMessage: message });
      return { ok: false, message };
    } finally {
      set({ modelsLoading: false });
    }
  },

  send: async (text) => {
    const content = text.trim();
    if (!content || get().sending) return;

    const now = Date.now();
    const userMessage: ChatMessage = {
      id: uid('aimsg'),
      role: 'user',
      content,
      at: now,
    };

    if (!isAiConfigured(get().config)) {
      set({
        messages: [
          ...get().messages,
          userMessage,
          {
            id: uid('aimsg'),
            role: 'assistant',
            content: '还没有配置 AI 模型。请切换到「模型设置」，填写 Base URL、API Key 与模型名后再试。',
            at: now,
            error: true,
          },
        ],
      });
      return;
    }

    const history = get()
      .messages.filter((m) => !m.error && m.content.trim().length > 0)
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content, reasoning: m.reasoning }));

    const assistantId = uid('aimsg');
    const assistantMessage: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      at: now,
      pending: true,
      toolRuns: [],
    };

    set({
      messages: [...get().messages, userMessage, assistantMessage],
      sending: true,
    });

    controller = new AbortController();
    const signal = controller.signal;

    const patchAssistant = (patch: Partial<ChatMessage>) => {
      set((state) => ({
        messages: state.messages.map((m) => (m.id === assistantId ? { ...m, ...patch } : m)),
      }));
    };

    try {
      const result = await runAgent({
        config: get().config,
        history,
        userText: content,
        signal,
        onToolRun: (run) => {
          set((state) => ({
            messages: state.messages.map((m) =>
              m.id === assistantId ? { ...m, toolRuns: [...(m.toolRuns ?? []), run] } : m,
            ),
          }));
        },
        onStatus: (status) => patchAssistant({ status }),
        onDelta: ({ content: streamed, reasoning }) =>
          patchAssistant({ content: streamed, reasoning: reasoning || undefined }),
      });
      patchAssistant({
        content: result.content,
        reasoning: result.reasoning || undefined,
        pending: false,
        canContinue: result.canContinue,
        status: undefined,
      });
      if (!useUiStore.getState().aiOpen) {
        useUiStore.getState().showToast(
          result.canContinue ? 'AI 已暂停，打开助手可继续执行' : 'AI 已完成回复',
          result.canContinue ? 'warn' : 'ok',
        );
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        patchAssistant({ content: '已停止本回合。', pending: false, status: undefined });
        if (!useUiStore.getState().aiOpen) useUiStore.getState().showToast('AI 已停止', 'info');
      } else {
        patchAssistant({
          content: `请求失败：${describeError(error)}`,
          pending: false,
          error: true,
          status: undefined,
        });
        if (!useUiStore.getState().aiOpen) {
          useUiStore.getState().showToast('AI 请求失败，打开助手查看详情', 'error');
        }
      }
    } finally {
      controller = null;
      set({ sending: false });
    }
  },

  stop: () => {
    controller?.abort();
  },

  clear: () => {
    controller?.abort();
    set({ messages: [], sending: false });
  },
}));
