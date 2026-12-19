import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  Copy,
  Cpu,
  Download,
  FolderOpen,
  Maximize,
  Plus,
  RotateCcw,
  RotateCw,
  ScrollText,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { CheckIssue, NetlistResult } from '../../model/types';
import { useCircuitStore } from '../../store/useCircuitStore';
import { useSimStore } from '../../store/useSimStore';
import { useUiStore } from '../../store/useUiStore';
import { useAiStore } from '../../store/useAiStore';
import { getPart } from '../../parts/registry';
import { domainMeta } from '../../model/domains';
import { buildAiNetlistText } from './formats';
import { ModelPicker } from './ModelPicker';
import { PopupSelect } from '../../components/PopupSelect';
import { captureCircuitImage } from './screenshot';
import {
  CONTEXT_PRESETS,
  DEFAULT_AI_CONFIG,
  PROVIDER_PRESETS,
  TEMPERATURE_PRESETS,
  TOOL_CALL_LIMITS,
  TOOL_CALL_LIMIT_HINT,
  TOOL_CALL_LIMIT_PRESETS,
  apiKeyForProvider,
  contextWindowLabel,
  isAiConfigured,
  normalizeBaseUrl,
  reasoningEffortLabel,
  rememberProviderKey,
  resolveModelOptions,
  supportsThinking,
  type AiConfig,
} from './config';
import { AI_TOOLS } from './tools';
import { estimateTextTokens } from './agent';
import { testAiConnection, type ConnectionTestResult } from './client';

interface Props {
  netlist: NetlistResult;
  checks: CheckIssue[];
}

type Format = 'compact' | 'natural' | 'json';
type Tab = 'chat' | 'netlist' | 'settings';

const QUICK_PROMPTS = [
  '检查当前电路并修复发现的问题',
  '用 74LS161 + 74LS47 设计一个 0–9 计数显示电路',
  '检查当前电路布局，调整器件位置让整体更美观',
];

const formatTime = (timestamp: number): string => {
  const date = new Date(timestamp);
  const now = new Date();
  if (date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()) {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }
  return `${date.getMonth() + 1}月${date.getDate()}日`;
};

const formatCount = (value: number): string => Math.max(0, Math.round(value)).toLocaleString('zh-CN');

function ContextRing({ used, limit }: { used: number; limit: number }) {
  const ratio = limit > 0 ? Math.min(1, Math.max(0, used / limit)) : 0;
  const pct = Math.round(ratio * 100);
  const radius = 7.5;
  const circumference = 2 * Math.PI * radius;
  const dash = circumference * ratio;
  return (
    <span
      className={`ai-context ${ratio >= 0.9 ? 'is-danger' : ratio >= 0.7 ? 'is-warn' : ''}`}
      title={`上下文使用率 ${pct}% · 约 ${formatCount(used)} / ${formatCount(limit)} tokens`}
      role="img"
      aria-label={`上下文使用率 ${pct}%`}
    >
      <svg className="ai-context-ring" viewBox="0 0 20 20" aria-hidden="true">
        <circle className="ai-context-track" cx="10" cy="10" r={radius} />
        <circle
          className="ai-context-fill"
          cx="10"
          cy="10"
          r={radius}
          strokeDasharray={`${dash} ${Math.max(0, circumference - dash)}`}
          transform="rotate(-90 10 10)"
        />
      </svg>
      <span className="ai-context-pct">{pct}%</span>
    </span>
  );
}

export function AiAssistantDrawer(props: Props) {
  const open = useUiStore((s) => s.aiOpen);
  if (!open) return null;
  return <AiAssistantDrawerContent {...props} />;
}

function AiAssistantDrawerContent({ netlist, checks }: Props) {
  const doc = useCircuitStore((s) => s.doc);
  const setAiOpen = useUiStore((s) => s.setAiOpen);
  const showToast = useUiStore((s) => s.showToast);
  const config = useAiStore((s) => s.config);
  const conversations = useAiStore((s) => s.conversations);
  const activeConversationId = useAiStore((s) => s.activeConversationId);
  const messages = useAiStore((s) => s.messages);
  const sending = useAiStore((s) => s.sending);
  const send = useAiStore((s) => s.send);
  const stop = useAiStore((s) => s.stop);
  const clear = useAiStore((s) => s.clear);
  const saveConfig = useAiStore((s) => s.saveConfig);
  const newConversation = useAiStore((s) => s.newConversation);
  const selectConversation = useAiStore((s) => s.selectConversation);
  const deleteConversation = useAiStore((s) => s.deleteConversation);
  const addScreenshot = useAiStore((s) => s.addScreenshot);
  const models = useAiStore((s) => s.models);
  const modelsFor = useAiStore((s) => s.modelsFor);
  const modelsLoading = useAiStore((s) => s.modelsLoading);
  const modelsMessage = useAiStore((s) => s.modelsMessage);
  const fetchModels = useAiStore((s) => s.fetchModels);

  const running = useSimStore((s) => s.running);
  const time = useSimStore((s) => s.time);
  const events = useSimStore((s) => s.events);
  const netLevels = useSimStore((s) => s.netLevels);
  const pinLevels = useSimStore((s) => s.pinLevels);

  const [tab, setTab] = useState<Tab>('chat');
  const [format, setFormat] = useState<Format>('compact');
  const [includeSnapshot, setIncludeSnapshot] = useState(true);
  const [includeChecks, setIncludeChecks] = useState(true);
  const [input, setInput] = useState('');
  const [draft, setDraft] = useState<AiConfig>(config);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const autoFetchRef = useRef('');
  const chatFetchRef = useRef('');
  const convMenuRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  const configured = isAiConfigured(config);
  const preset = PROVIDER_PRESETS.find((p) => p.id === draft.provider) ?? PROVIDER_PRESETS[0];
  const configPreset = PROVIDER_PRESETS.find((p) => p.id === config.provider) ?? PROVIDER_PRESETS[0];
  const configEfforts = configPreset.reasoningEfforts;
  const draftEfforts = preset.reasoningEfforts;
  const configThinking =
    supportsThinking(config) && (Boolean(configPreset.thinkingAlwaysOn) || config.thinking === 'enabled');
  const draftThinking =
    supportsThinking(draft) && (Boolean(preset.thinkingAlwaysOn) || draft.thinking === 'enabled');
  const savedModels = modelsFor === normalizeBaseUrl(config.baseUrl) ? models : [];
  const draftModels = modelsFor === normalizeBaseUrl(draft.baseUrl) ? models : [];
  const modelOptions = useMemo(
    () => resolveModelOptions(config.provider, config.model, savedModels),
    [config.model, config.provider, savedModels],
  );
  const draftModelOptions = useMemo(
    () => resolveModelOptions(draft.provider, draft.model, draftModels),
    [draft.model, draft.provider, draftModels],
  );
  const activeConversation = conversations.find((conv) => conv.id === activeConversationId);
  const temperaturePreset = TEMPERATURE_PRESETS.find((p) => p.value === draft.temperature)?.value ?? 'custom';
  const toolLimitPreset = TOOL_CALL_LIMIT_PRESETS.find((p) => p.value === draft.toolCallLimit)?.value ?? 'custom';

  const netlistText = useMemo(
    () =>
      buildAiNetlistText(
        format,
        doc,
        netlist,
        checks,
        { running, time, events, netLevels, pinLevels, notes: [] },
        getPart,
        { includeSnapshot, includeChecks },
      ),
    [format, doc, netlist, checks, running, time, events, netLevels, pinLevels, includeSnapshot, includeChecks],
  );

  const contextUsed = useMemo(() => {
    let usageIndex = -1;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'assistant' && messages[i].usage) {
        usageIndex = i;
        break;
      }
    }
    let used = usageIndex >= 0 ? messages[usageIndex].usage?.contextTokens ?? 0 : 0;
    for (let i = usageIndex + 1; i < messages.length; i += 1) {
      const message = messages[i];
      used += estimateTextTokens(message.content) + estimateTextTokens(message.reasoning ?? '') + 8;
      used +=
        message.toolRuns?.reduce((sum, run) => sum + estimateTextTokens(run.label) + estimateTextTokens(run.message), 0) ?? 0;
      if (message.images?.length) used += message.images.length * 800;
    }
    const draft = input.trim();
    if (draft) used += estimateTextTokens(draft);
    return Math.max(0, Math.round(used));
  }, [messages, input]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAiOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setAiOpen]);

  useEffect(() => setDraft(config), [config]);

  useEffect(() => {
    if (tab !== 'settings') return;
    const key = draft.apiKey.trim();
    const baseUrl = normalizeBaseUrl(draft.baseUrl);
    if (key.length < 12 || !baseUrl) return;
    const signature = `${baseUrl}|${key}`;
    if (autoFetchRef.current === signature) return;
    const timer = window.setTimeout(() => {
      if (autoFetchRef.current === signature) return;
      autoFetchRef.current = signature;
      void fetchModels(draft);
    }, 900);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.apiKey, draft.baseUrl, tab, fetchModels]);

  useEffect(() => {
    if (tab !== 'chat' || !config.apiKey.trim() || !config.baseUrl.trim()) return;
    const baseUrl = normalizeBaseUrl(config.baseUrl);
    if (modelsFor === baseUrl) return;
    const signature = `chat|${baseUrl}|${config.apiKey.trim()}`;
    if (chatFetchRef.current === signature) return;
    chatFetchRef.current = signature;
    void fetchModels(config);
  }, [tab, config.apiKey, config.baseUrl, modelsFor, fetchModels]);

  // 只有用户本来就在底部时才跟随新内容，避免运行时强制滚到底。
  useEffect(() => {
    const el = threadRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => {
    if (tab === 'chat') inputRef.current?.focus();
  }, [tab]);

  useEffect(() => {
    if (!historyOpen) return;
    const close = () => setHistoryOpen(false);
    const onPointerDown = (event: MouseEvent) => {
      if (!convMenuRef.current?.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [historyOpen]);

  const handleThreadScroll = () => {
    const el = threadRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(netlistText);
      showToast('网表已复制到剪贴板', 'ok');
    } catch {
      showToast('复制失败，请手动全选复制', 'warn');
    }
  };

  const download = () => {
    const ext = format === 'json' ? 'json' : 'txt';
    const blob = new Blob([netlistText], { type: format === 'json' ? 'application/json' : 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.name.replace(/\s+/g, '_')}_${doc.domain}_netlist.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`已下载 .${ext} 网表`, 'ok');
  };

  const submit = (text?: string) => {
    const value = (text ?? input).trim();
    if (!value || sending) return;
    if (!configured) {
      setTab('settings');
      showToast('请先配置 AI 模型', 'warn');
      return;
    }
    stickRef.current = true;
    setInput('');
    void send(value);
  };

  const handleComposerKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const saveDraft = () => {
    saveConfig(draft);
    setTestResult(null);
    showToast('AI 模型配置已保存', 'ok');
  };

  const runTest = async () => {
    setTesting(true);
    setTestResult(null);
    const result = await testAiConnection(draft);
    if (result.temperatureAdjusted !== undefined) {
      setDraft((prev) => ({ ...prev, temperature: result.temperatureAdjusted as number }));
    }
    setTestResult(result);
    setTesting(false);
  };

  const switchProvider = (id: string) => {
    const next = PROVIDER_PRESETS.find((p) => p.id === id);
    setDraft((prev) => {
      const providerApiKeys = rememberProviderKey(prev.providerApiKeys, prev.provider, prev.apiKey);
      const apiKey = apiKeyForProvider(providerApiKeys, id);
      return next && next.id !== 'custom'
        ? {
            ...prev,
            provider: next.id,
            baseUrl: next.baseUrl,
            model: next.model,
            contextTokens: next.contextTokens,
            apiKey,
            providerApiKeys,
            thinking: 'enabled',
            reasoningEffort: next.defaultReasoningEffort,
          }
        : {
            ...prev,
            provider: id,
            apiKey,
            providerApiKeys,
            thinking: 'enabled',
            reasoningEffort: next?.defaultReasoningEffort ?? prev.reasoningEffort,
          };
    });
    autoFetchRef.current = '';
    setTestResult(null);
  };

  const patchSavedConfig = (patch: Partial<AiConfig>) => saveConfig({ ...config, ...patch });

  const refreshChatModels = async () => {
    const result = await fetchModels(config);
    showToast(result.message, result.ok ? 'ok' : 'warn');
  };

  const switchSavedProvider = (id: string) => {
    const next = PROVIDER_PRESETS.find((p) => p.id === id);
    const providerApiKeys = rememberProviderKey(config.providerApiKeys, config.provider, config.apiKey);
    const apiKey = apiKeyForProvider(providerApiKeys, id);
    if (next && next.id !== 'custom') {
      saveConfig({
        ...config,
        provider: next.id,
        baseUrl: next.baseUrl,
        model: next.model,
        contextTokens: next.contextTokens,
        apiKey,
        providerApiKeys,
        thinking: 'enabled',
        reasoningEffort: next.defaultReasoningEffort,
      });
    } else {
      saveConfig({
        ...config,
        provider: id,
        apiKey,
        providerApiKeys,
        thinking: 'enabled',
        reasoningEffort: next?.defaultReasoningEffort ?? config.reasoningEffort,
      });
    }
    showToast(`已切换供应商：${next?.label ?? id}`, 'info');
  };

  const fetchDraftModels = async () => {
    autoFetchRef.current = `${normalizeBaseUrl(draft.baseUrl)}|${draft.apiKey.trim()}`;
    await fetchModels(draft);
  };

  const handleNewConversation = () => {
    newConversation();
    stickRef.current = true;
    setHistoryOpen(false);
    setTab('chat');
  };

  const handleSelectConversation = (id: string) => {
    selectConversation(id);
    stickRef.current = true;
    setHistoryOpen(false);
  };

  const handleCapture = async () => {
    setCapturing(true);
    try {
      const shot = await captureCircuitImage();
      addScreenshot(shot.dataUrl);
      showToast('已截取当前电路图', 'ok');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '截图失败', 'warn');
    } finally {
      setCapturing(false);
    }
  };

  const footerText =
    tab === 'chat'
      ? 'AI 会直接操作画布，所有修改都进入撤销栈。'
      : tab === 'netlist'
        ? '本地确定性生成，不调用 AI API；可复制给任意模型排查。'
        : '配置只保存在本机浏览器，不会上传到平台服务器。';

  return (
    <>
      <div className="ai-scrim" onClick={() => setAiOpen(false)} />
      <aside className="ai-drawer" role="dialog" aria-label="AI 助手">
        <header className="ai-head">
          <div>
            <h2 className="ai-title">AI 助手</h2>
            <div className="ai-sub">
              {activeConversation?.title ?? '新对话'} · {doc.name} · {domainMeta(doc.domain).label} · 器件 {doc.components.length} · 网络 {netlist.nets.length}
            </div>
          </div>
          <div className="ai-head-actions">
            <button className="icon-btn" title="新建对话" onClick={handleNewConversation} disabled={sending}>
              <Plus className="icon" />
            </button>
            <div className="ai-conv-menu" ref={convMenuRef}>
              <button className={`icon-btn ${historyOpen ? 'is-active' : ''}`} title="历史对话" onClick={() => setHistoryOpen((v) => !v)}>
                <FolderOpen className="icon" />
              </button>
              {historyOpen && (
                <div className="ai-conv-panel">
                  <div className="ai-conv-head">
                    <span>对话记录</span>
                    <button className="btn btn--ghost btn--sm" onClick={handleNewConversation} disabled={sending}>
                      <Plus className="icon" /> 新建
                    </button>
                  </div>
                  <div className="ai-conv-list">
                    {conversations.length === 0 ? (
                      <div className="ai-conv-empty">暂无历史对话</div>
                    ) : (
                      conversations.map((conv) => (
                        <div key={conv.id} className={`ai-conv-item ${conv.id === activeConversationId ? 'is-active' : ''}`}>
                          <button className="ai-conv-main" onClick={() => handleSelectConversation(conv.id)} disabled={sending}>
                            <span className="ai-conv-title">{conv.title || '新对话'}</span>
                            <span className="ai-conv-meta">{conv.messages.length} 条 · {formatTime(conv.updatedAt)}</span>
                          </button>
                          <button className="icon-btn ai-conv-delete" title="删除对话" onClick={() => deleteConversation(conv.id)} disabled={sending}>
                            <Trash2 className="icon" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
            <button ref={closeRef} className="icon-btn" onClick={() => setAiOpen(false)} aria-label="关闭">
              <X className="icon" />
            </button>
          </div>
        </header>

        <nav className="ai-tabs" role="tablist" aria-label="AI 助手功能">
          <button className={`ai-tab ${tab === 'chat' ? 'is-active' : ''}`} onClick={() => setTab('chat')} role="tab" aria-selected={tab === 'chat'}>
            <Sparkles className="icon" /> 对话
          </button>
          <button className={`ai-tab ${tab === 'netlist' ? 'is-active' : ''}`} onClick={() => setTab('netlist')} role="tab" aria-selected={tab === 'netlist'}>
            <ScrollText className="icon" /> 网表
          </button>
          <button className={`ai-tab ${tab === 'settings' ? 'is-active' : ''}`} onClick={() => setTab('settings')} role="tab" aria-selected={tab === 'settings'}>
            <Cpu className="icon" /> 模型设置
          </button>
          <span className="ai-tab-spacer" />
          {sending && (
            <span className="ai-sending-chip">
              <span className="ai-running-dot" /> AI 运行中
            </span>
          )}
        </nav>

        {tab === 'chat' && (
          <div className="ai-body ai-body--chat">
            <div className="ai-thread" ref={threadRef} onScroll={handleThreadScroll}>
              {messages.length === 0 ? (
                <div className="ai-empty">
                  <div className="ai-empty-badge"><Sparkles className="icon" /></div>
                  <h3>让 AI 直接设计与验证</h3>
                  <p>已内置电路设计提示词与 {AI_TOOLS.length} 个操作工具：读取网表、放置器件、网络标签连线、运行检查、仿真、示波器/逻辑分析仪/万用表测量、截图、矩阵键盘/按键/开关/拨码等交互器件，以及 51/STM32 固件汇编烧录与串口调试测试。配置任意 OpenAI 兼容模型后即可开始。</p>
                  <div className="ai-quick">
                    {QUICK_PROMPTS.map((prompt) => (
                      <button key={prompt} className="ai-quick-btn" onClick={() => submit(prompt)}>{prompt}</button>
                    ))}
                  </div>
                  {!configured && (
                    <button className="btn btn--primary btn--sm ai-empty-cta" onClick={() => setTab('settings')}>
                      <Cpu className="icon" /> 配置 AI 模型
                    </button>
                  )}
                </div>
              ) : (
                messages.map((message) => {
                  const latestRun = message.toolRuns?.[message.toolRuns.length - 1] ?? null;
                  return (
                    <div key={message.id} className={`ai-msg ai-msg--${message.role}${message.error ? ' is-error' : ''}`}>
                      <div className="ai-msg-role">
                        {message.role === 'user' ? '你' : 'AI 助手'}
                        {message.pending && <RotateCw className="icon ai-spin" />}
                        {message.status && !message.pending ? ` · ${message.status}` : ''}
                      </div>

                      {message.role === 'assistant' && (message.reasoning || message.pending) && (
                        <details className="ai-reasoning" open={message.pending}>
                          <summary>思考过程{message.pending ? ' · 进行中…' : ''}</summary>
                          <div className="ai-reasoning-body">{message.reasoning || '等待模型输出思考内容…'}</div>
                        </details>
                      )}

                      {message.toolRuns && latestRun && (
                        <details className="ai-oplog">
                          <summary>
                            <span className="ai-oplog-title">操作记录 · {message.toolRuns.length} 步</span>
                            <span className={`dot ${latestRun.status === 'error' ? 'dot--error' : 'dot--high'}`} />
                            <span className="ai-oplog-latest">{latestRun.label}</span>
                            <ChevronDown className="icon ai-oplog-caret" />
                          </summary>
                          <div className="ai-oplog-list">
                            {message.toolRuns.map((run, index) => (
                              <div key={`${run.name}-${index}`} className={`ai-toolrun ${run.status === 'error' ? 'is-error' : ''}`}>
                                <span className={`dot ${run.status === 'error' ? 'dot--error' : 'dot--high'}`} />
                                <span><strong>{run.label}</strong>{run.message ? ` · ${run.message}` : ''}</span>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}

                      {message.images?.map((src, index) => (
                        <figure className="ai-shot" key={`${message.id}-img-${index}`}>
                          <img src={src} alt="当前电路截图" />
                          <figcaption>当前电路截图</figcaption>
                        </figure>
                      ))}

                      {message.role === 'user'
                        ? message.content && <div className="ai-bubble">{message.content}</div>
                        : message.content
                          ? <div className="ai-bubble ai-markdown"><ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown></div>
                          : message.pending
                            ? <div className="ai-bubble">正在思考并调用工具…</div>
                            : null}

                      {message.role === 'assistant' && !message.pending && message.usage && (
                        <div
                          className="ai-usage"
                          title={
                            message.usage.cacheHitTokens !== undefined
                              ? `缓存命中 ${formatCount(message.usage.cacheHitTokens)} tokens${
                                  message.usage.cacheMissTokens !== undefined
                                    ? ` · 缓存未命中 ${formatCount(message.usage.cacheMissTokens)} tokens`
                                    : ''
                                }`
                              : undefined
                          }
                        >
                          <span className="ai-usage-total">本次使用 {formatCount(message.usage.totalTokens)} tokens</span>
                          <span>输入 {formatCount(message.usage.promptTokens)} · 输出 {formatCount(message.usage.completionTokens)}</span>
                          {message.usage.calls > 1 && <span>{message.usage.calls} 次请求</span>}
                          {message.usage.estimated && <span>估算</span>}
                        </div>
                      )}

                      {message.role === 'assistant' && message.canContinue && !sending && (
                        <button className="btn btn--ghost btn--sm ai-continue" onClick={() => submit('继续')}>
                          <Send className="icon" /> 继续执行
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            <div className="ai-composer">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleComposerKey}
                placeholder="描述你的设计需求，例如：用 74LS161 和 74LS47 设计 0–9 计数显示，并启动仿真验证。"
                aria-label="给 AI 助手发送消息"
              />
              <div className="ai-composer-bar">
                <div className="ai-composer-controls">
                  <PopupSelect
                    className="ai-provider-select"
                    compact
                    dense
                    preferTop
                    minPanelWidth={140}
                    value={config.provider}
                    options={PROVIDER_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
                    onChange={(value) => switchSavedProvider(value)}
                    ariaLabel="供应商"
                    title="切换供应商"
                  />
                  <ModelPicker
                    compact
                    preferTop
                    value={config.model}
                    options={modelOptions}
                    onChange={(model) => patchSavedConfig({ model })}
                    onRefresh={() => void refreshChatModels()}
                    refreshing={modelsLoading}
                    status={modelsMessage}
                    placeholder="选择模型"
                  />
                  <PopupSelect
                    compact
                    dense
                    preferTop
                    minPanelWidth={150}
                    value={String(config.contextTokens)}
                    options={CONTEXT_PRESETS.map((item) => ({ value: String(item.value), label: item.label }))}
                    onChange={(value) => patchSavedConfig({ contextTokens: Number(value) })}
                    ariaLabel="上下文窗口"
                    title="上下文窗口"
                  />
                  {supportsThinking(config) && (
                    <PopupSelect
                      compact
                      dense
                      preferTop
                      minPanelWidth={140}
                      value={configPreset.thinkingAlwaysOn ? 'enabled' : config.thinking}
                      options={
                        configPreset.thinkingAlwaysOn
                          ? [{ value: 'enabled', label: '思考开启' }]
                          : [
                              { value: 'enabled', label: '思考开启' },
                              { value: 'disabled', label: '思考关闭' },
                            ]
                      }
                      onChange={(value) => patchSavedConfig({ thinking: value === 'disabled' ? 'disabled' : 'enabled' })}
                      disabled={Boolean(configPreset.thinkingAlwaysOn)}
                      ariaLabel="思考模式"
                      title={configPreset.thinkingAlwaysOn ? '该模型始终开启思考模式' : '思考模式'}
                    />
                  )}
                  {configThinking && configEfforts.length > 0 && (
                    <PopupSelect
                      compact
                      dense
                      preferTop
                      minPanelWidth={140}
                      value={
                        configEfforts.includes(config.reasoningEffort)
                          ? config.reasoningEffort
                          : config.reasoningEffort || configEfforts[0]
                      }
                      options={[
                        ...(configEfforts.includes(config.reasoningEffort) || !config.reasoningEffort
                          ? []
                          : [{ value: config.reasoningEffort, label: `强度 ${reasoningEffortLabel(config.reasoningEffort)}` }]),
                        ...configEfforts.map((value) => ({
                          value,
                          label: `强度 ${reasoningEffortLabel(value)}`,
                        })),
                      ]}
                      onChange={(value) => patchSavedConfig({ reasoningEffort: value })}
                      ariaLabel="思考强度"
                      title="思考强度"
                    />
                  )}
                </div>
                <div className="ai-actions">
                  <ContextRing used={contextUsed} limit={config.contextTokens} />
                  <button className="icon-btn" title="截取当前电路图" onClick={() => void handleCapture()} disabled={capturing || doc.components.length === 0}>
                    <Maximize className="icon" />
                  </button>
                  <button className="icon-btn" title="清空当前对话" onClick={() => { if (messages.length > 0 && !window.confirm('清空当前对话记录？')) return; clear(); }}>
                    <Trash2 className="icon" />
                  </button>
                  {sending ? (
                    <button className="btn btn--ghost btn--sm" onClick={stop}><X className="icon" /> 停止</button>
                  ) : (
                    <button className="btn btn--primary btn--sm" onClick={() => submit()} disabled={!input.trim()}><Send className="icon" /> 发送</button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'netlist' && (
          <div className="ai-body">
            <div className="ai-controls">
              <div className="seg">
                <button className={`seg-item ${format === 'compact' ? 'is-active' : ''}`} onClick={() => setFormat('compact')}>紧凑文本</button>
                <button className={`seg-item ${format === 'natural' ? 'is-active' : ''}`} onClick={() => setFormat('natural')}>自然语言</button>
                <button className={`seg-item ${format === 'json' ? 'is-active' : ''}`} onClick={() => setFormat('json')}>JSON</button>
              </div>
              <button className={`toggle ${includeSnapshot ? 'is-on' : ''}`} onClick={() => setIncludeSnapshot((v) => !v)}><span className="toggle-track" /> 包含仿真快照</button>
              <button className={`toggle ${includeChecks ? 'is-on' : ''}`} onClick={() => setIncludeChecks((v) => !v)}><span className="toggle-track" /> 包含检查结果</button>
              <div className="ai-actions">
                <button className="btn btn--ghost btn--sm" onClick={download}><Download className="icon" /> 下载</button>
                <button className="btn btn--primary btn--sm" onClick={copy}><Copy className="icon" /> 复制</button>
              </div>
            </div>
            <pre className="ai-preview">{netlistText}</pre>
          </div>
        )}

        {tab === 'settings' && (
          <div className="ai-body ai-body--settings">
            <div className="ai-form">
              <div className="ai-note">支持任意 OpenAI Chat Completions 兼容接口。API Key 仅保存在本机浏览器，不会上传到平台服务器。</div>

              <div className="ai-field">
                <label htmlFor="ai-provider">服务商</label>
                <PopupSelect
                  id="ai-provider"
                  value={draft.provider}
                  options={PROVIDER_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
                  onChange={switchProvider}
                  ariaLabel="服务商"
                />
                <span className="ai-field-hint">{preset.hint}</span>
              </div>

              <div className="ai-field">
                <label htmlFor="ai-base-url">Base URL</label>
                <input id="ai-base-url" value={draft.baseUrl} onChange={(e) => setDraft((prev) => ({ ...prev, baseUrl: e.target.value }))} placeholder="https://api.example.com/v1" spellCheck={false} />
                <span className="ai-field-hint">程序会自动请求 /chat/completions。</span>
              </div>

              <div className="ai-field">
                <label htmlFor="ai-api-key">API Key</label>
                <div className="ai-key-row">
                  <input
                    id="ai-api-key"
                    type={showKey ? 'text' : 'password'}
                    value={draft.apiKey}
                    onChange={(e) => setDraft((prev) => ({ ...prev, apiKey: e.target.value }))}
                    onBlur={() => { if (draft.apiKey.trim().length >= 12 && draft.baseUrl.trim()) void fetchDraftModels(); }}
                    placeholder="sk-...（本地 Ollama 可留空）"
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <button className="btn btn--ghost btn--sm" onClick={() => setShowKey((v) => !v)}>{showKey ? '隐藏' : '显示'}</button>
                </div>
                <span className="ai-field-hint">填写后会尝试自动获取模型列表；Key 只保存在本机浏览器。</span>
              </div>

              <div className="ai-field">
                <label>模型名</label>
                <div className="ai-model-row">
                  <ModelPicker
                    value={draft.model}
                    options={draftModelOptions}
                    onChange={(model) => setDraft((prev) => ({ ...prev, model }))}
                    onRefresh={() => void fetchDraftModels()}
                    refreshing={modelsLoading}
                    status={modelsMessage}
                    placeholder="选择或输入模型"
                  />
                  <button className="btn btn--ghost btn--sm" onClick={() => void fetchDraftModels()} disabled={modelsLoading}>
                    <RotateCw className={`icon ${modelsLoading ? 'ai-spin' : ''}`} /> {modelsLoading ? '获取中' : '获取'}
                  </button>
                </div>
                <span className="ai-field-hint">{modelsMessage || '打开列表可搜索或手动输入模型名。'}</span>
              </div>

              <div className="ai-field-row">
                <div className="ai-field">
                  <label htmlFor="ai-context">上下文窗口</label>
                  <PopupSelect
                    id="ai-context"
                    value={String(draft.contextTokens)}
                    options={CONTEXT_PRESETS.map((item) => ({ value: String(item.value), label: item.label }))}
                    onChange={(value) => setDraft((prev) => ({ ...prev, contextTokens: Number(value) }))}
                    ariaLabel="上下文窗口"
                  />
                  <span className="ai-field-hint">客户端历史与电路快照预算。</span>
                </div>
                <div className="ai-field">
                  <label htmlFor="ai-max-tokens">最大输出 tokens</label>
                  <input id="ai-max-tokens" type="number" min={256} max={393216} step={1024} value={draft.maxTokens} onChange={(e) => setDraft((prev) => ({ ...prev, maxTokens: Number(e.target.value) || 0 }))} />
                  <span className="ai-field-hint">只限制单次回复；DeepSeek 最多 384K。</span>
                </div>
              </div>

              {supportsThinking(draft) && (
                <div className="ai-field-row">
                  <div className="ai-field">
                    <label htmlFor="ai-thinking">思考模式</label>
                    <PopupSelect
                      id="ai-thinking"
                      value={preset.thinkingAlwaysOn ? 'enabled' : draft.thinking}
                      options={
                        preset.thinkingAlwaysOn
                          ? [{ value: 'enabled', label: '开启（模型固定）' }]
                          : [
                              { value: 'enabled', label: '开启（默认）' },
                              { value: 'disabled', label: '关闭' },
                            ]
                      }
                      onChange={(value) => setDraft((prev) => ({ ...prev, thinking: value === 'disabled' ? 'disabled' : 'enabled' }))}
                      disabled={Boolean(preset.thinkingAlwaysOn)}
                      ariaLabel="思考模式"
                    />
                  </div>
                  {draftThinking && draftEfforts.length > 0 && (
                    <div className="ai-field">
                      <label htmlFor="ai-effort">思考强度</label>
                      {preset.id === 'custom' ? (
                        <div className="ai-key-row">
                          <input
                            id="ai-effort"
                            value={draft.reasoningEffort}
                            onChange={(e) => setDraft((prev) => ({ ...prev, reasoningEffort: e.target.value }))}
                            placeholder="low / medium / high"
                            spellCheck={false}
                            autoComplete="off"
                          />
                          <PopupSelect
                            className="ai-preset-select"
                            dense
                            value={draftEfforts.includes(draft.reasoningEffort) ? draft.reasoningEffort : 'custom'}
                            options={[
                              ...(draftEfforts.includes(draft.reasoningEffort)
                                ? []
                                : [{ value: 'custom', label: '自定义' }]),
                              ...draftEfforts.map((value) => ({ value, label: reasoningEffortLabel(value) })),
                            ]}
                            onChange={(value) => {
                              if (value === 'custom') return;
                              setDraft((prev) => ({ ...prev, reasoningEffort: value }));
                            }}
                            ariaLabel="思考强度预设"
                          />
                        </div>
                      ) : (
                        <PopupSelect
                          id="ai-effort"
                          value={
                            draftEfforts.includes(draft.reasoningEffort)
                              ? draft.reasoningEffort
                              : draftEfforts[0]
                          }
                          options={draftEfforts.map((value) => ({
                            value,
                            label: reasoningEffortLabel(value),
                          }))}
                          onChange={(value) => setDraft((prev) => ({ ...prev, reasoningEffort: value }))}
                          ariaLabel="思考强度"
                        />
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="ai-field">
                <label htmlFor="ai-temperature">温度（随机性，0–2）</label>
                <div className="ai-key-row">
                  <input id="ai-temperature" type="number" min={0} max={2} step={0.1} value={draft.temperature} disabled={draftThinking} onChange={(e) => setDraft((prev) => ({ ...prev, temperature: Number(e.target.value) || 0 }))} />
                  <PopupSelect
                    className="ai-preset-select"
                    dense
                    value={String(temperaturePreset)}
                    options={[
                      ...(temperaturePreset === 'custom' ? [{ value: 'custom', label: '自定义' }] : []),
                      ...TEMPERATURE_PRESETS.map((item) => ({ value: String(item.value), label: item.label })),
                    ]}
                    onChange={(value) => {
                      if (value === 'custom') return;
                      setDraft((prev) => ({ ...prev, temperature: Number(value) }));
                    }}
                    disabled={draftThinking}
                    ariaLabel="温度预设"
                  />
                </div>
                <span className="ai-field-hint">
                  {draftThinking
                    ? '思考模式开启时通常固定或忽略随机性；如模型仅接受 temperature=1，系统会自动调整并重试。'
                    : '部分模型仅接受 temperature=1；返回温度限制错误或数秒无响应时会自动调整并重试。'}
                </span>
              </div>

              <div className="ai-field">
                <label htmlFor="ai-tool-limit">本轮工具调用上限（次）</label>
                <div className="ai-key-row">
                  <input
                    id="ai-tool-limit"
                    type="number"
                    min={TOOL_CALL_LIMITS.min}
                    max={TOOL_CALL_LIMITS.max}
                    step={5}
                    value={draft.toolCallLimit}
                    onChange={(e) => setDraft((prev) => ({ ...prev, toolCallLimit: Number(e.target.value) || 0 }))}
                  />
                  <PopupSelect
                    className="ai-preset-select"
                    dense
                    value={String(toolLimitPreset)}
                    options={[
                      ...(toolLimitPreset === 'custom' ? [{ value: 'custom', label: '自定义' }] : []),
                      ...TOOL_CALL_LIMIT_PRESETS.map((item) => ({ value: String(item.value), label: item.label })),
                    ]}
                    onChange={(value) => {
                      if (value === 'custom') return;
                      setDraft((prev) => ({ ...prev, toolCallLimit: Number(value) }));
                    }}
                    ariaLabel="工具调用上限预设"
                  />
                </div>
                <span className="ai-field-hint">{TOOL_CALL_LIMIT_HINT}</span>
              </div>

              <div className="ai-form-actions">
                <button className="btn btn--primary btn--sm" onClick={saveDraft}><CheckCircle2 className="icon" /> 保存配置</button>
                <button className="btn btn--ghost btn--sm" onClick={runTest} disabled={testing}><Activity className="icon" /> {testing ? '测试中…' : '测试连接'}</button>
                <button className="btn btn--ghost btn--sm" onClick={() => { setDraft({ ...DEFAULT_AI_CONFIG }); autoFetchRef.current = ''; setTestResult(null); }}>
                  <RotateCcw className="icon" /> 填入默认值
                </button>
              </div>

              {testResult && <div className={`ai-config-status ${testResult.ok ? 'is-ok' : 'is-error'}`}>{testResult.text}</div>}
              <div className="ai-note">浏览器会直接请求你填写的地址。若网络失败，通常是 CORS 限制：可换用支持浏览器直连的服务，或使用本地 Ollama。</div>
            </div>
          </div>
        )}

        <footer className="ai-foot">
          <span className="ai-foot-text"><Sparkles className="icon" />{footerText}</span>
          <span className="ai-meta">{configPreset.label} · {config.model || '未选择模型'} · {contextWindowLabel(config.contextTokens)}{configThinking ? (configEfforts.length > 0 ? ` · 思考 ${reasoningEffortLabel(config.reasoningEffort)}` : ' · 思考开启') : ''} · 工具上限 {config.toolCallLimit} 次</span>
        </footer>
      </aside>
    </>
  );
}
