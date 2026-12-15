import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  Activity,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  RotateCcw,
  RotateCw,
  ScrollText,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { CheckIssue, NetlistResult } from '../../model/types';
import { useCircuitStore } from '../../store/useCircuitStore';
import { useSimStore } from '../../store/useSimStore';
import { useUiStore } from '../../store/useUiStore';
import { useAiStore } from '../../store/useAiStore';
import { getPart } from '../../parts/registry';
import { domainMeta } from '../../model/domains';
import { buildAiNetlistText } from './formats';
import { DEFAULT_AI_CONFIG, PROVIDER_PRESETS, REASONING_EFFORTS, TEMPERATURE_PRESETS, CONTEXT_PRESETS, contextWindowLabel, isAiConfigured, modelSuggestions, normalizeBaseUrl, supportsThinking, type AiConfig } from './config';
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
  '解释当前电路的信号流，并给出改进建议',
];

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
  const messages = useAiStore((s) => s.messages);
  const sending = useAiStore((s) => s.sending);
  const send = useAiStore((s) => s.send);
  const stop = useAiStore((s) => s.stop);
  const clear = useAiStore((s) => s.clear);
  const saveConfig = useAiStore((s) => s.saveConfig);
  const models = useAiStore((s) => s.models);
  const modelsFor = useAiStore((s) => s.modelsFor);
  const modelsLoading = useAiStore((s) => s.modelsLoading);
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
  const [modelStatus, setModelStatus] = useState('');
  const closeRef = useRef<HTMLButtonElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const autoFetchRef = useRef('');
  const chatFetchRef = useRef('');

  const configured = isAiConfigured(config);
  const preset = PROVIDER_PRESETS.find((p) => p.id === draft.provider) ?? PROVIDER_PRESETS[0];
  const configThinking = supportsThinking(config) && config.thinking === 'enabled';
  const draftThinking = supportsThinking(draft) && draft.thinking === 'enabled';
  const savedModels = modelsFor === normalizeBaseUrl(config.baseUrl) ? models : [];
  const draftModels = modelsFor === normalizeBaseUrl(draft.baseUrl) ? models : [];
  const modelOptions = useMemo(
    () => [
      ...new Set(
        [config.model, ...savedModels, ...modelSuggestions(config.provider)].filter(
          (m): m is string => Boolean(m),
        ),
      ),
    ],
    [config.model, config.provider, savedModels],
  );
  const draftModelOptions = useMemo(
    () => [
      ...new Set(
        [draft.model, ...draftModels, ...modelSuggestions(draft.provider)].filter(
          (m): m is string => Boolean(m),
        ),
      ),
    ],
    [draft.model, draft.provider, draftModels],
  );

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

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAiOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setAiOpen]);

  useEffect(() => {
    setDraft(config);
  }, [config]);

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
      void fetchModels(draft).then((result) => setModelStatus(result.message));
    }, 900);
    return () => window.clearTimeout(timer);
    // 只在 Key 或 Base URL 变化时自动拉取一次模型列表。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.apiKey, draft.baseUrl, tab, fetchModels]);

  useEffect(() => {
    if (tab !== 'chat') return;
    if (!config.apiKey.trim() || !config.baseUrl.trim()) return;
    const baseUrl = normalizeBaseUrl(config.baseUrl);
    if (modelsFor === baseUrl) return;
    const signature = `chat|${baseUrl}|${config.apiKey.trim()}`;
    if (chatFetchRef.current === signature) return;
    chatFetchRef.current = signature;
    void fetchModels(config);
  }, [tab, config.apiKey, config.baseUrl, modelsFor, fetchModels]);

  useEffect(() => {
    const el = threadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => {
    if (tab === 'chat') inputRef.current?.focus();
  }, [tab]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(netlistText);
      showToast('网表已复制到剪贴板', 'ok');
    } catch {
      const area = document.createElement('textarea');
      area.value = netlistText;
      area.style.position = 'fixed';
      area.style.left = '-9999px';
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand('copy');
        showToast('网表已复制到剪贴板', 'ok');
      } catch {
        showToast('复制失败，请手动全选复制', 'warn');
      }
      document.body.removeChild(area);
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
    setTestResult(result);
    setTesting(false);
  };

  const switchProvider = (id: string) => {
    const next = PROVIDER_PRESETS.find((p) => p.id === id);
    setDraft((prev) =>
      next && next.id !== 'custom'
        ? {
            ...prev,
            provider: next.id,
            baseUrl: next.baseUrl,
            model: next.model,
            contextTokens: next.contextTokens,
          }
        : { ...prev, provider: id },
    );
    autoFetchRef.current = '';
    setModelStatus('');
    setTestResult(null);
  };

  const patchSavedConfig = (patch: Partial<AiConfig>) => {
    saveConfig({ ...config, ...patch });
  };

  const refreshChatModels = async () => {
    const result = await fetchModels(config);
    showToast(result.message, result.ok ? 'ok' : 'warn');
  };

  const fetchDraftModels = async () => {
    autoFetchRef.current = `${normalizeBaseUrl(draft.baseUrl)}|${draft.apiKey.trim()}`;
    const result = await fetchModels(draft);
    setModelStatus(result.message);
  };

  const temperaturePreset =
    TEMPERATURE_PRESETS.find((p) => p.value === draft.temperature)?.value ?? 'custom';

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
              {doc.name} · {domainMeta(doc.domain).label} · 器件 {doc.components.length} · 网络 {netlist.nets.length}
            </div>
          </div>
          <button ref={closeRef} className="icon-btn" onClick={() => setAiOpen(false)} aria-label="关闭">
            <X className="icon" />
          </button>
        </header>

        <nav className="ai-tabs" role="tablist" aria-label="AI 助手功能">
          <button
            className={`ai-tab ${tab === 'chat' ? 'is-active' : ''}`}
            onClick={() => setTab('chat')}
            role="tab"
            aria-selected={tab === 'chat'}
          >
            <Sparkles className="icon" /> 对话
          </button>
          <button
            className={`ai-tab ${tab === 'netlist' ? 'is-active' : ''}`}
            onClick={() => setTab('netlist')}
            role="tab"
            aria-selected={tab === 'netlist'}
          >
            <ScrollText className="icon" /> 网表
          </button>
          <button
            className={`ai-tab ${tab === 'settings' ? 'is-active' : ''}`}
            onClick={() => setTab('settings')}
            role="tab"
            aria-selected={tab === 'settings'}
          >
            <Cpu className="icon" /> 模型设置
          </button>
          <span className="ai-tab-spacer" />
          <span className="ai-model-chip ${configured ? 'is-ready' : ''}">
            <span className={`dot ${configured ? 'dot--live' : 'dot--warn'}`} />
            {configured ? `${config.model} · ${contextWindowLabel(config.contextTokens)}` : '未配置'}
          </span>
        </nav>

        {tab === 'chat' && (
          <div className="ai-chatbar">
            <span className="ai-chatbar-label">模型</span>
            <select
              value={config.model}
              onChange={(e) => patchSavedConfig({ model: e.target.value })}
              title="在对话中切换模型"
            >
              {!config.model && <option value="">未配置模型</option>}
              {modelOptions.map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
            <span className="ai-chatbar-label">上下文</span>
            <select
              value={config.contextTokens}
              onChange={(e) => patchSavedConfig({ contextTokens: Number(e.target.value) })}
              title="客户端上下文预算"
            >
              {CONTEXT_PRESETS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
            {supportsThinking(config) && (
              <>
                <span className="ai-chatbar-label">思考</span>
                <select
                  value={config.thinking}
                  onChange={(e) =>
                    patchSavedConfig({ thinking: e.target.value === 'disabled' ? 'disabled' : 'enabled' })
                  }
                  title="开启或关闭思考模式"
                >
                  <option value="enabled">开启</option>
                  <option value="disabled">关闭</option>
                </select>
                {config.thinking === 'enabled' && (
                  <select
                    value={config.reasoningEffort}
                    onChange={(e) =>
                      patchSavedConfig({
                        reasoningEffort:
                          e.target.value === 'low'
                            ? 'low'
                            : e.target.value === 'max'
                              ? 'max'
                              : 'high',
                      })
                    }
                    title="思考强度"
                  >
                    {REASONING_EFFORTS.map((item) => (
                      <option key={item.value} value={item.value}>
                        强度 {item.label}
                      </option>
                    ))}
                  </select>
                )}
              </>
            )}
            <span className="ai-chatbar-spacer" />
            <button
              className="icon-btn ai-chatbar-btn"
              title="刷新模型列表"
              onClick={() => void refreshChatModels()}
              disabled={modelsLoading}
            >
              <RotateCw className={`icon ${modelsLoading ? 'ai-spin' : ''}`} />
            </button>
          </div>
        )}

        {tab === 'chat' && (
          <div className="ai-body ai-body--chat">
            <div className="ai-thread" ref={threadRef}>
              {messages.length === 0 ? (
                <div className="ai-empty">
                  <div className="ai-empty-badge">
                    <Sparkles className="icon" />
                  </div>
                  <h3>让 AI 直接设计与验证</h3>
                  <p>
                    已内置电路设计提示词与 15 个操作工具：读取网表、放置器件、自动布线、运行检查与仿真。配置任意 OpenAI
                    兼容模型后即可开始。
                  </p>
                  <div className="ai-quick">
                    {QUICK_PROMPTS.map((prompt) => (
                      <button key={prompt} className="ai-quick-btn" onClick={() => submit(prompt)}>
                        {prompt}
                      </button>
                    ))}
                  </div>
                  {!configured && (
                    <button className="btn btn--primary btn--sm ai-empty-cta" onClick={() => setTab('settings')}>
                      <Cpu className="icon" /> 配置 AI 模型
                    </button>
                  )}
                </div>
              ) : (
                messages.map((message) => (
                  <div
                    key={message.id}
                    className={`ai-msg ai-msg--${message.role}${message.error ? ' is-error' : ''}`}
                  >
                    <div className="ai-msg-role">
                      {message.role === 'user' ? '你' : 'AI 助手'}
                      {message.pending && <RotateCw className="icon ai-spin" />}
                      {message.status && !message.pending ? ` · ${message.status}` : ''}
                    </div>
                    {message.role === 'assistant' && message.reasoning && (
                      <details className="ai-reasoning">
                        <summary>思考过程</summary>
                        <div className="ai-reasoning-body">{message.reasoning}</div>
                      </details>
                    )}
                    {(message.content || message.pending) && (
                      <div className="ai-bubble">{message.content || '正在思考并调用工具…'}</div>
                    )}
                    {message.toolRuns?.map((run, index) => (
                      <div
                        key={`${run.name}-${index}`}
                        className={`ai-toolrun ${run.status === 'error' ? 'is-error' : ''}`}
                      >
                        <span className={`dot ${run.status === 'error' ? 'dot--error' : 'dot--high'}`} />
                        <span>
                          <strong>{run.label}</strong>
                          {run.message ? ` · ${run.message}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                ))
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
                <span className="ai-hint">Enter 发送 · Shift+Enter 换行 · Ctrl/Cmd+Z 撤销 AI 操作</span>
                <div className="ai-actions">
                  <button
                    className="icon-btn"
                    title="清空对话"
                    onClick={() => {
                      if (messages.length > 0 && !window.confirm('清空当前对话记录？')) return;
                      clear();
                    }}
                  >
                    <Trash2 className="icon" />
                  </button>
                  {sending ? (
                    <button className="btn btn--ghost btn--sm" onClick={stop}>
                      <X className="icon" /> 停止
                    </button>
                  ) : (
                    <button className="btn btn--primary btn--sm" onClick={() => submit()} disabled={!input.trim()}>
                      <Send className="icon" /> 发送
                    </button>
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
                <button className={`seg-item ${format === 'compact' ? 'is-active' : ''}`} onClick={() => setFormat('compact')}>
                  紧凑文本
                </button>
                <button className={`seg-item ${format === 'natural' ? 'is-active' : ''}`} onClick={() => setFormat('natural')}>
                  自然语言
                </button>
                <button className={`seg-item ${format === 'json' ? 'is-active' : ''}`} onClick={() => setFormat('json')}>
                  JSON
                </button>
              </div>
              <button className={`toggle ${includeSnapshot ? 'is-on' : ''}`} onClick={() => setIncludeSnapshot((v) => !v)}>
                <span className="toggle-track" /> 包含仿真快照
              </button>
              <button className={`toggle ${includeChecks ? 'is-on' : ''}`} onClick={() => setIncludeChecks((v) => !v)}>
                <span className="toggle-track" /> 包含检查结果
              </button>
              <div className="ai-actions">
                <button className="btn btn--ghost btn--sm" onClick={download}>
                  <Download className="icon" /> 下载
                </button>
                <button className="btn btn--primary btn--sm" onClick={copy}>
                  <Copy className="icon" /> 复制
                </button>
              </div>
            </div>
            <pre className="ai-preview">{netlistText}</pre>
          </div>
        )}

        {tab === 'settings' && (
          <div className="ai-body ai-body--settings">
            <div className="ai-form">
              <div className="ai-note">
                支持任意 OpenAI Chat Completions 兼容接口。API Key 仅保存在本机浏览器，不会上传到平台服务器。
              </div>

              <div className="ai-field">
                <label htmlFor="ai-provider">服务商</label>
                <select id="ai-provider" value={draft.provider} onChange={(e) => switchProvider(e.target.value)}>
                  {PROVIDER_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <span className="ai-field-hint">{preset.hint}</span>
              </div>

              <div className="ai-field">
                <label htmlFor="ai-base-url">Base URL</label>
                <input
                  id="ai-base-url"
                  value={draft.baseUrl}
                  onChange={(e) => setDraft((prev) => ({ ...prev, baseUrl: e.target.value }))}
                  placeholder="https://api.example.com/v1"
                  spellCheck={false}
                />
                <span className="ai-field-hint">需指向兼容接口根路径，程序会自动请求 /chat/completions。</span>
              </div>

              <div className="ai-field">
                <label htmlFor="ai-api-key">API Key</label>
                <div className="ai-key-row">
                  <input
                    id="ai-api-key"
                    type={showKey ? 'text' : 'password'}
                    value={draft.apiKey}
                    onChange={(e) => setDraft((prev) => ({ ...prev, apiKey: e.target.value }))}
                    onBlur={() => {
                      if (draft.apiKey.trim().length >= 12 && draft.baseUrl.trim()) {
                        void fetchDraftModels();
                      }
                    }}
                    placeholder="sk-...（本地 Ollama 可留空）"
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <button className="btn btn--ghost btn--sm" onClick={() => setShowKey((v) => !v)}>
                    {showKey ? '隐藏' : '显示'}
                  </button>
                </div>
                <span className="ai-field-hint">填写后会尝试自动获取模型列表；Key 只保存在本机浏览器。</span>
              </div>

              <div className="ai-field">
                <label htmlFor="ai-model">模型名</label>
                <div className="ai-key-row">
                  <input
                    id="ai-model"
                    value={draft.model}
                    onChange={(e) => setDraft((prev) => ({ ...prev, model: e.target.value }))}
                    placeholder="deepseek-flash"
                    spellCheck={false}
                    list="ai-model-options"
                  />
                  <button
                    className="btn btn--ghost btn--sm"
                    onClick={() => void fetchDraftModels()}
                    disabled={modelsLoading}
                  >
                    <RotateCw className={`icon ${modelsLoading ? 'ai-spin' : ''}`} />
                    {modelsLoading ? '获取中' : '获取模型'}
                  </button>
                </div>
                <datalist id="ai-model-options">
                  {draftModelOptions.map((model) => (
                    <option key={model} value={model} />
                  ))}
                </datalist>
                <span className="ai-field-hint">
                  {modelStatus || '模型需支持函数调用（Function Calling / Tools）；也可手动输入。'}
                </span>
              </div>

              <div className="ai-field-row">
                <div className="ai-field">
                  <label htmlFor="ai-context">上下文窗口</label>
                  <select
                    id="ai-context"
                    value={draft.contextTokens}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, contextTokens: Number(e.target.value) }))
                    }
                  >
                    {CONTEXT_PRESETS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                  <span className="ai-field-hint">客户端历史与电路快照预算，DeepSeek 支持 1M。</span>
                </div>
                <div className="ai-field">
                  <label htmlFor="ai-max-tokens">最大输出 tokens</label>
                  <input
                    id="ai-max-tokens"
                    type="number"
                    min={256}
                    max={393216}
                    step={1024}
                    value={draft.maxTokens}
                    onChange={(e) => setDraft((prev) => ({ ...prev, maxTokens: Number(e.target.value) || 0 }))}
                  />
                  <span className="ai-field-hint">只限制单次回复；DeepSeek 最多 384K。</span>
                </div>
              </div>

              {supportsThinking(draft) && (
                <div className="ai-field-row">
                  <div className="ai-field">
                    <label htmlFor="ai-thinking">思考模式</label>
                    <select
                      id="ai-thinking"
                      value={draft.thinking}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          thinking: e.target.value === 'disabled' ? 'disabled' : 'enabled',
                        }))
                      }
                    >
                      <option value="enabled">开启（默认）</option>
                      <option value="disabled">关闭</option>
                    </select>
                    <span className="ai-field-hint">DeepSeek 默认开启，关闭后响应更快。</span>
                  </div>
                  <div className="ai-field">
                    <label htmlFor="ai-effort">思考强度</label>
                    <select
                      id="ai-effort"
                      value={draft.reasoningEffort}
                      disabled={draft.thinking === 'disabled'}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          reasoningEffort:
                            e.target.value === 'low'
                              ? 'low'
                              : e.target.value === 'max'
                                ? 'max'
                                : 'high',
                        }))
                      }
                    >
                      {REASONING_EFFORTS.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                    <span className="ai-field-hint">强度越高推理越充分，耗时和用量也越高。</span>
                  </div>
                </div>
              )}

              <div className="ai-field">
                <label htmlFor="ai-temperature">温度（随机性，0–2）</label>
                <div className="ai-key-row">
                  <input
                    id="ai-temperature"
                    type="number"
                    min={0}
                    max={2}
                    step={0.1}
                    value={draft.temperature}
                    disabled={draftThinking}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, temperature: Number(e.target.value) || 0 }))
                    }
                  />
                  <select
                    value={String(temperaturePreset)}
                    disabled={draftThinking}
                    onChange={(e) => {
                      if (e.target.value === 'custom') return;
                      setDraft((prev) => ({ ...prev, temperature: Number(e.target.value) }));
                    }}
                    title="按场景套用 DeepSeek 推荐温度"
                  >
                    {temperaturePreset === 'custom' && <option value="custom">自定义</option>}
                    {TEMPERATURE_PRESETS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>
                <span className="ai-field-hint">
                  {draftThinking
                    ? '思考模式下 DeepSeek 会忽略 temperature，请用“思考强度”控制推理。'
                    : '数值越高输出越发散。DeepSeek 建议：代码 / 数学 0.0，数据分析 1.0，通用对话 1.3。'}
                </span>
              </div>

              <div className="ai-form-actions">
                <button className="btn btn--primary btn--sm" onClick={saveDraft}>
                  <CheckCircle2 className="icon" /> 保存配置
                </button>
                <button className="btn btn--ghost btn--sm" onClick={runTest} disabled={testing}>
                  <Activity className="icon" /> {testing ? '测试中…' : '测试连接'}
                </button>
                <button
                  className="btn btn--ghost btn--sm"
                  onClick={() => {
                    setDraft({ ...DEFAULT_AI_CONFIG });
                    autoFetchRef.current = '';
                    setModelStatus('');
                    setTestResult(null);
                  }}
                >
                  <RotateCcw className="icon" /> 填入默认值
                </button>
              </div>

              {testResult && (
                <div className={`ai-config-status ${testResult.ok ? 'is-ok' : 'is-error'}`}>{testResult.text}</div>
              )}

              <div className="ai-note">
                浏览器会直接请求你填写的地址。若提示网络失败，通常是服务端未开放 CORS：可换用支持浏览器直连的服务，或使用本地
                Ollama（启动前设置 OLLAMA_ORIGINS=*）。
              </div>
            </div>
          </div>
        )}

        <footer className="ai-foot">
          <span className="ai-foot-text">
            <Sparkles className="icon" />
            {footerText}
          </span>
          <span className="ai-meta">
            {config.model || '未选择模型'} · {contextWindowLabel(config.contextTokens)}
            {configThinking ? ` · 思考 ${config.reasoningEffort}` : ''}
          </span>
        </footer>
      </aside>
    </>
  );
}
