import { Sparkles } from 'lucide-react';
import { useAiStore } from '../../store/useAiStore';
import { useUiStore } from '../../store/useUiStore';

/** 关闭 AI 助手抽屉后，仍在运行的对话用顶部小浮窗提示。 */
export function AiRunningIndicator() {
  const sending = useAiStore((s) => s.sending);
  const stop = useAiStore((s) => s.stop);
  const aiOpen = useUiStore((s) => s.aiOpen);
  const setAiOpen = useUiStore((s) => s.setAiOpen);

  if (!sending || aiOpen) return null;

  return (
    <div className="ai-running" role="status" aria-live="polite">
      <button
        className="ai-running-main"
        onClick={() => setAiOpen(true)}
        title="打开 AI 助手查看进度"
      >
        <span className="ai-running-dot" />
        <Sparkles className="icon" />
        <span className="ai-running-text">AI 正在运行…</span>
        <span className="ai-running-hint">点击查看</span>
      </button>
      <button className="ai-running-stop" onClick={stop} title="停止当前 AI 回合">
        停止
      </button>
    </div>
  );
}
