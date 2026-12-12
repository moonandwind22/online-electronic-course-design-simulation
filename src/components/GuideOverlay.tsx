import { useEffect, useState } from 'react';
import type { Domain } from '../model/types';
import { domainMeta } from '../model/domains';
import { useCircuitStore } from '../store/useCircuitStore';
import { useUiStore } from '../store/useUiStore';

const ONBOARD_KEY = (domain: Domain) => `ecs.onboarded.${domain}`;
const SEEN_TEMPLATES_KEY = 'ecs.seenTemplates';

const seenTemplates = (): Set<string> => {
  if (typeof localStorage === 'undefined') return new Set();
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_TEMPLATES_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
};

const markTemplateSeen = (id: string): void => {
  if (typeof localStorage === 'undefined') return;
  const seen = seenTemplates();
  seen.add(id);
  localStorage.setItem(SEEN_TEMPLATES_KEY, JSON.stringify([...seen]));
};

const onboarded = (domain: Domain): boolean => {
  if (typeof localStorage === 'undefined') return true;
  return localStorage.getItem(ONBOARD_KEY(domain)) === '1';
};

const domainTip = (domain: Domain): string => {
  if (domain === 'analog' || domain === 'power') return '点击“运行”后，在底坞示波器观察 CH1 / CH2 波形，可调时基、幅度与触发。';
  if (domain === 'mcs51' || domain === 'stm32') return '先在底坞“固件”面板烧录示例 HEX，再点击“运行”观察 LED、串口与寄存器。';
  return '点击“运行”后，在底坞逻辑分析仪观察网络波形与实测频率。';
};

export function GuideOverlay() {
  const doc = useCircuitStore((s) => s.doc);
  const setShortcutsOpen = useUiStore((s) => s.setShortcutsOpen);
  const [onboarding, setOnboarding] = useState<Domain | null>(null);
  const [hint, setHint] = useState<{ id: string; title: string; description: string } | null>(null);

  useEffect(() => {
    setOnboarding(onboarded(doc.domain) ? null : doc.domain);
  }, [doc.domain]);

  useEffect(() => {
    if (onboarding || !onboarded(doc.domain)) {
      setHint(null);
      return;
    }
    if (!doc.id.startsWith('demo-') || seenTemplates().has(doc.id)) {
      setHint(null);
      return;
    }
    setHint({ id: doc.id, title: doc.name, description: doc.description });
  }, [doc.id, doc.name, doc.description, doc.domain, onboarding]);

  const finishOnboarding = () => {
    if (onboarding && typeof localStorage !== 'undefined') {
      localStorage.setItem(ONBOARD_KEY(onboarding), '1');
    }
    setOnboarding(null);
  };

  const closeHint = () => {
    if (hint) markTemplateSeen(hint.id);
    setHint(null);
  };

  return (
    <>
      {onboarding && (
        <div className="guide-scrim" role="dialog" aria-modal="true" aria-label="快速上手">
          <div className="guide-card">
            <p className="guide-kicker">QUICK START · {domainMeta(onboarding).label}</p>
            <h2 className="guide-title">三步搭好第一个电路</h2>
            <p className="guide-desc">
              从器件库取器件、在画布上连线、运行仿真，整个流程都在浏览器里完成，工程会自动保存。
            </p>
            <ol className="guide-steps">
              <li className="guide-step">
                <span className="guide-step-index">1</span>
                <span>从左侧器件库点击或拖入器件；搜索型号或功能可以快速定位。</span>
              </li>
              <li className="guide-step">
                <span className="guide-step-index">2</span>
                <span>点击引脚开始连线，再点另一个引脚完成；空格旋转，Delete 删除，F 适配视图。</span>
              </li>
              <li className="guide-step">
                <span className="guide-step-index">3</span>
                <span>点击“运行”启动仿真，在底坞查看逻辑分析仪、示波器或串口终端。</span>
              </li>
            </ol>
            <div className="guide-actions">
              <button
                className="btn btn--ghost btn--sm"
                onClick={() => {
                  finishOnboarding();
                  setShortcutsOpen(true);
                }}
              >
                查看快捷键
              </button>
              <button className="btn btn--primary btn--sm" onClick={finishOnboarding}>
                开始使用
              </button>
            </div>
          </div>
        </div>
      )}

      {hint && !onboarding && (
        <aside className="template-hint" role="note" aria-label="实验提示">
          <div className="template-hint-head">
            <span className="template-hint-title">实验目的 · {hint.title}</span>
            <button className="template-hint-close" onClick={closeHint}>
              关闭
            </button>
          </div>
          <p className="template-hint-desc">{hint.description}</p>
          <p className="template-hint-desc">{domainTip(doc.domain)}</p>
        </aside>
      )}
    </>
  );
}
