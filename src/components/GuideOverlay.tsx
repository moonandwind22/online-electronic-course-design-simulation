import { useEffect, useState } from 'react';
import type { Domain } from '../model/types';
import { domainMeta } from '../model/domains';
import { useCircuitStore } from '../store/useCircuitStore';
import { useUiStore } from '../store/useUiStore';

const ONBOARD_KEY = (domain: Domain) => `ecs.onboarded.${domain}`;
const SEEN_TEMPLATES_KEY = 'ecs.seenTemplates';

interface DomainGuide {
  title: string;
  description: string;
  steps: Array<{ title: string; detail: string }>;
}

const GUIDES: Record<Domain, DomainGuide> = {
  digital: {
    title: '三步搭好第一个数字电路',
    description: '数字域用门电路、74LS 芯片和外设验证逻辑；连线后运行，用逻辑分析仪观察电平与频率。',
    steps: [
      { title: '取芯片与外设', detail: '从左侧拖入 74LS00、74LS161 等芯片，以及 LED、按键、时钟等外设。' },
      { title: '按引脚连线', detail: '点击引脚开始连线，再点另一个引脚完成；空格旋转，Delete 删除，F 适配视图。' },
      { title: '运行与观测', detail: '点击“运行”，在底坞逻辑分析仪查看网络波形、实测频率与引脚电平。' },
    ],
  },
  analog: {
    title: '三步搭好第一个模拟电路',
    description: '模拟域用 brownout MNA 求解，适合 RC、运放、三极管、稳压与整流电路。',
    steps: [
      { title: '取器件与信号源', detail: '放置电阻、电容、运放或三极管，并从“信号源”分类取 VSRC / 交流源给电路供电。' },
      { title: '接好参考地', detail: '每个电路至少需要一个 GND；信号源负端与负载回路要共地，避免悬空节点。' },
      { title: '运行与测量', detail: '运行后在底坞示波器选择 CH1/CH2，调时基、幅度与触发，用游标读 Vpp/Vavg/Vrms。' },
    ],
  },
  power: {
    title: '三步搭好第一个功率级',
    description: '电力电子域按开关周期推进，适合整流、Buck/Boost、逆变与三相拓扑。',
    steps: [
      { title: '取功率器件', detail: '放置 MOSFET / IGBT / 二极管与电感、电容，栅极用 PWM 源驱动。' },
      { title: '布置开关节点', detail: '把开关节点、输出与功率地分开走线，并给关键节点加网络标签，方便示波器选择。' },
      { title: '运行与差分测量', detail: '运行后观察开关节点与输出；用 CH1−CH2 差分和 Vavg/Vpp 判断拓扑是否正常工作。' },
    ],
  },
  mcs51: {
    title: '三步运行第一个 51 工程',
    description: '51 域使用自研 MCS-51 内核，需要先在固件面板烧录 Intel HEX。',
    steps: [
      { title: '放板卡与外设', detail: '放置 51 最小系统板，再添加 LED、数码管、矩阵键盘或 LCD1602。' },
      { title: '烧录固件', detail: '在底坞“固件”面板选择示例 HEX 或上传文件，完成校验与烧录。' },
      { title: '运行与调试', detail: '运行后观察 LED / 串口，在调试视图查看 PC、SFR 与 P0–P3 锁存/引脚。' },
    ],
  },
  stm32: {
    title: '三步运行第一个 STM32 工程',
    description: 'STM32 域使用 stm32f1-emu WASM 内核，按真实固件执行 GPIO 与 USART1。',
    steps: [
      { title: '放 Blue Pill 板卡', detail: '放置 STM32F103C8T6 板卡，按需连接 LED 或串口终端。' },
      { title: '烧录 HEX', detail: '在底坞“固件”面板选择或上传 blink_stm32.hex，完成校验与烧录。' },
      { title: '运行与观察', detail: '运行后看 PC13 闪烁与串口输出，在调试视图查看 PC / 寄存器 / UART 状态。' },
    ],
  },
};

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
  if (domain === 'analog') return '点击“运行”后，在底坞示波器观察 CH1 / CH2 波形，可调时基、幅度与触发。';
  if (domain === 'power') return '点击“运行”后，用示波器看开关节点与输出，结合 CH1−CH2 差分和 Vavg 判断拓扑。';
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

  const guide = onboarding ? GUIDES[onboarding] : null;

  return (
    <>
      {onboarding && guide && (
        <div className="guide-scrim" role="dialog" aria-modal="true" aria-label="快速上手">
          <div className="guide-card">
            <p className="guide-kicker">QUICK START · {domainMeta(onboarding).label}</p>
            <h2 className="guide-title">{guide.title}</h2>
            <p className="guide-desc">{guide.description}</p>
            <ol className="guide-steps">
              {guide.steps.map((step, index) => (
                <li className="guide-step" key={step.title}>
                  <span className="guide-step-index">{index + 1}</span>
                  <span className="guide-step-text">
                    <strong>{step.title}</strong>
                    <span>{step.detail}</span>
                  </span>
                </li>
              ))}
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
