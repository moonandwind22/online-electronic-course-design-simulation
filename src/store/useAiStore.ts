import { create } from 'zustand';
import {
  isAiConfigured,
  loadAiConfig,
  normalizeAiConfig,
  normalizeBaseUrl,
  persistAiConfig,
  type AiConfig,
} from '../features/ai/config';
import { runAgent, type AgentToolRun, type AgentUsage } from '../features/ai/agent';
import { AiRequestError, fetchModelList } from '../features/ai/client';
import { uid } from '../lib/id';
import { useUiStore } from './useUiStore';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  images?: string[];
  at: number;
  pending?: boolean;
  error?: boolean;
  status?: string;
  canContinue?: boolean;
  toolRuns?: AgentToolRun[];
  usage?: AgentUsage;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

interface AiState {
  config: AiConfig;
  conversations: Conversation[];
  activeConversationId: string;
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
  newConversation: () => void;
  selectConversation: (id: string) => void;
  deleteConversation: (id: string) => void;
  addScreenshot: (dataUrl: string) => void;
}

const CONVERSATIONS_KEY = 'ecs.ai.conversations.v1';
const MAX_CONVERSATIONS = 30;
const MAX_MESSAGES = 80;

const createConversation = (): Conversation => {
  const now = Date.now();
  return { id: uid('conv'), title: '新对话', messages: [], createdAt: now, updatedAt: now };
};

const isChatMessage = (value: unknown): value is ChatMessage => {
  if (!value || typeof value !== 'object') return false;
  const m = value as Partial<ChatMessage>;
  return typeof m.id === 'string' && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && typeof m.at === 'number';
};

const isConversation = (value: unknown): value is Conversation => {
  if (!value || typeof value !== 'object') return false;
  const c = value as Partial<Conversation>;
  return typeof c.id === 'string' && typeof c.title === 'string' && Array.isArray(c.messages) && typeof c.createdAt === 'number' && typeof c.updatedAt === 'number';
};

const loadInitial = () => {
  if (typeof localStorage === 'undefined') {
    const conv = createConversation();
    return { conversations: [conv], activeConversationId: conv.id, messages: [] as ChatMessage[] };
  }
  try {
    const raw = localStorage.getItem(CONVERSATIONS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    const list = Array.isArray(parsed)
      ? parsed
          .filter(isConversation)
          .map((conv) => ({
            ...conv,
            title: conv.title.trim() || '新对话',
            messages: conv.messages.filter(isChatMessage).map((m) => ({ ...m, pending: false, status: undefined })),
          }))
      : [];
    if (list.length === 0) {
      const conv = createConversation();
      return { conversations: [conv], activeConversationId: conv.id, messages: [] as ChatMessage[] };
    }
    list.sort((a, b) => b.updatedAt - a.updatedAt);
    return { conversations: list, activeConversationId: list[0].id, messages: list[0].messages };
  } catch {
    const conv = createConversation();
    return { conversations: [conv], activeConversationId: conv.id, messages: [] as ChatMessage[] };
  }
};

const stripMessage = (m: ChatMessage): ChatMessage => ({
  id: m.id,
  role: m.role,
  content: m.content,
  reasoning: m.reasoning ? m.reasoning.slice(0, 6000) : undefined,
  at: m.at,
  error: m.error,
  canContinue: m.canContinue,
  toolRuns: m.toolRuns?.slice(-40).map((run) => ({ ...run, message: run.message.slice(0, 240) })),
  usage: m.usage,
});

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let pendingPersist: (() => void) | null = null;
const schedulePersist = (snapshot: () => void) => {
  pendingPersist = snapshot;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    const run = pendingPersist;
    pendingPersist = null;
    run?.();
  }, 500);
};

const saveConversations = (state: { conversations: Conversation[]; activeConversationId: string; messages: ChatMessage[] }) => {
  if (typeof localStorage === 'undefined') return;
  try {
    const list = state.conversations
      .map((conv) => ({
        ...conv,
        messages: (conv.id === state.activeConversationId ? state.messages : conv.messages).slice(-MAX_MESSAGES).map(stripMessage),
      }))
      .slice(0, MAX_CONVERSATIONS);
    localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(list));
  } catch {
    // 存储空间不足时忽略。
  }
};

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    const run = pendingPersist;
    pendingPersist = null;
    run?.();
  });
}

let controller: AbortController | null = null;

const supportsImageInput = (config: AiConfig): boolean => {
  const model = config.model.toLowerCase();
  if (model.includes('deepseek-v4-pro') || model.includes('reasoner')) return false;
  return true;
};

const isLayoutRequest = (text: string): boolean =>
  /(布局|美观|好看|重叠|间距|对齐|排列|排布|摆放|位置|挪动|移动.*(器件|元件)|调整.*(位置|布局)|截图)/i.test(text);

const describeError = (error: unknown): string => {
  if (error instanceof AiRequestError) {
    if (error.status === 401 || error.status === 403) return `${error.message} 请在「模型设置」检查 API Key。`;
    if (error.status === 404) return `${error.message} 请检查 Base URL 与模型名。`;
    if (error.status === 400) return `${error.message} 可能是模型不支持函数调用或图像输入。`;
    return error.message;
  }
  return error instanceof Error ? error.message : '未知错误';
};

const boot = loadInitial();

export const useAiStore = create<AiState>()((set, get) => {
  const applyMessages = (messages: ChatMessage[], title?: string) => {
    set((state) => ({
      messages,
      conversations: state.conversations.map((conv) =>
        conv.id === state.activeConversationId ? { ...conv, messages, title: title ?? conv.title, updatedAt: Date.now() } : conv,
      ),
    }));
    schedulePersist(() => saveConversations(get()));
  };

  return {
    config: loadAiConfig(),
    conversations: boot.conversations,
    activeConversationId: boot.activeConversationId,
    messages: boot.messages,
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
          ...(result.ok ? { models: result.models, modelsFor: normalizeBaseUrl(target.baseUrl) } : {}),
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
      const userMessage: ChatMessage = { id: uid('aimsg'), role: 'user', content, at: now };
      const active = get().conversations.find((conv) => conv.id === get().activeConversationId);
      const nextTitle = active && active.title === '新对话' ? content.replace(/\s+/g, ' ').slice(0, 24) : undefined;

      if (!isAiConfigured(get().config)) {
        applyMessages(
          [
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
          nextTitle,
        );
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
      applyMessages([...get().messages, userMessage, assistantMessage], nextTitle);
      set({ sending: true });

      controller = new AbortController();
      const signal = controller.signal;

      const patchAssistant = (patch: Partial<ChatMessage>) => {
        applyMessages(get().messages.map((message) => (message.id === assistantId ? { ...message, ...patch } : message)));
      };
      const appendToolRun = (run: AgentToolRun) => {
        applyMessages(
          get().messages.map((message) =>
            message.id === assistantId ? { ...message, toolRuns: [...(message.toolRuns ?? []), run] } : message,
          ),
        );
      };

      try {
        const initialImages: string[] = [];
        if (isLayoutRequest(content) && supportsImageInput(get().config)) {
          try {
            const { captureCircuitImage } = await import('../features/ai/screenshot');
            const shot = await captureCircuitImage();
            initialImages.push(shot.dataUrl);
            appendToolRun({
              name: 'capture_circuit',
              label: '截取电路图 · 自动布局检查',
              status: 'ok',
              message: '已自动截取当前电路图并发送给模型（不在对话中显示图片）',
            });
            patchAssistant({ status: '已自动截取电路图，正在检查布局' });
          } catch {
            // 截图失败时继续用网表信息处理。
          }
        }

        const result = await runAgent({
          config: get().config,
          history,
          userText: content,
          images: initialImages,
          signal,
          onToolRun: appendToolRun,
          onStatus: (status) => patchAssistant({ status }),
          onDelta: ({ content: streamed, reasoning }) =>
            patchAssistant({ content: streamed, reasoning: reasoning || undefined }),
          onTemperatureAdjusted: (temperature, reason) => {
            const current = get().config;
            if (current.temperature !== temperature) {
              get().saveConfig({ ...current, temperature });
            }
            useUiStore
              .getState()
              .showToast(
                reason === 'temperature-error'
                  ? `当前模型仅支持 temperature=${temperature}，已自动调整随机性并重试`
                  : `模型数秒无响应，已自动将随机性调整为 ${temperature} 并重试`,
                'info',
              );
          },
        });
        patchAssistant({
          content: result.content,
          reasoning: result.reasoning || undefined,
          pending: false,
          canContinue: result.canContinue,
          status: undefined,
          usage: result.usage,
        });
        if (!useUiStore.getState().aiOpen) {
          useUiStore.getState().showToast(result.canContinue ? 'AI 已暂停，打开助手可继续执行' : 'AI 已完成回复', result.canContinue ? 'warn' : 'ok');
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          patchAssistant({ content: '已停止本回合。', pending: false, status: undefined });
          if (!useUiStore.getState().aiOpen) useUiStore.getState().showToast('AI 已停止', 'info');
        } else {
          patchAssistant({ content: `请求失败：${describeError(error)}`, pending: false, error: true, status: undefined });
          if (!useUiStore.getState().aiOpen) useUiStore.getState().showToast('AI 请求失败，打开助手查看详情', 'error');
        }
      } finally {
        controller = null;
        set({ sending: false });
        saveConversations(get());
      }
    },

    stop: () => controller?.abort(),

    clear: () => {
      controller?.abort();
      applyMessages([], '新对话');
      set({ sending: false });
      saveConversations(get());
    },

    newConversation: () => {
      if (get().sending) {
        useUiStore.getState().showToast('请先停止当前 AI 回合', 'warn');
        return;
      }
      const current = get().conversations.find((conv) => conv.id === get().activeConversationId);
      if (current && get().messages.length === 0) {
        set({
          conversations: get().conversations.map((conv) => (conv.id === current.id ? { ...conv, title: '新对话', updatedAt: Date.now() } : conv)),
        });
        saveConversations(get());
        return;
      }
      const conv = createConversation();
      set({ conversations: [conv, ...get().conversations].slice(0, MAX_CONVERSATIONS), activeConversationId: conv.id, messages: [] });
      saveConversations(get());
    },

    selectConversation: (id) => {
      if (get().sending) {
        useUiStore.getState().showToast('请先停止当前 AI 回合', 'warn');
        return;
      }
      const target = get().conversations.find((conv) => conv.id === id);
      if (!target) return;
      set({ activeConversationId: id, messages: target.messages });
      saveConversations(get());
    },

    deleteConversation: (id) => {
      if (get().sending) {
        useUiStore.getState().showToast('请先停止当前 AI 回合', 'warn');
        return;
      }
      const remaining = get().conversations.filter((conv) => conv.id !== id);
      if (remaining.length === 0) {
        const conv = createConversation();
        set({ conversations: [conv], activeConversationId: conv.id, messages: [] });
        saveConversations(get());
        return;
      }
      if (get().activeConversationId === id) {
        const next = [...remaining].sort((a, b) => b.updatedAt - a.updatedAt)[0];
        set({ conversations: remaining, activeConversationId: next.id, messages: next.messages });
      } else {
        set({ conversations: remaining });
      }
      saveConversations(get());
    },

    addScreenshot: (dataUrl) => {
      const message: ChatMessage = {
        id: uid('aimsg'),
        role: 'assistant',
        content: '已截取当前电路图，可继续让 AI 根据截图调整布局。',
        images: [dataUrl],
        at: Date.now(),
      };
      applyMessages([...get().messages, message]);
    },
  };
});
