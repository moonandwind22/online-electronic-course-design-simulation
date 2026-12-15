import type { CheckIssue, CircuitDoc, NetlistResult, PinRef } from '../../model/types';
import { domainMeta } from '../../model/domains';
import { getPart } from '../../parts/registry';

const pinText = (pin: { number?: string; name: string }): string => pin.number ?? pin.name;

const refText = (doc: CircuitDoc, ref: PinRef): string => {
  const comp = doc.components.find((c) => c.id === ref.componentId);
  const part = comp ? getPart(comp.type) : undefined;
  const pin = part?.pins.find((p) => p.id === ref.pinId);
  return `${comp?.label ?? ref.componentId}.${pin ? pinText(pin) : ref.pinId}`;
};

/** 随每轮对话重建的电路摘要，让模型无需反复读取也能掌握当前设计。 */
export function buildCircuitBrief(
  doc: CircuitDoc,
  netlist: NetlistResult,
  checks: CheckIssue[],
  contextTokens = 1048576,
): string {
  const meta = domainMeta(doc.domain);
  const componentLimit = contextTokens >= 1048576 ? 200 : contextTokens >= 524288 ? 120 : 80;
  const netLimit = contextTokens >= 1048576 ? 240 : contextTokens >= 524288 ? 140 : 90;
  const lines: string[] = [];
  lines.push(`工程：${doc.name}（${meta.label} / ${doc.domain}）`);
  lines.push(`器件 ${doc.components.length} 个 · 导线 ${doc.wires.length} 根 · 网络 ${netlist.nets.length} 个`);
  lines.push(`上下文预算：${Math.round(contextTokens / 1024)}K tokens（客户端）`);

  lines.push('');
  lines.push('[器件]');
  if (doc.components.length === 0) {
    lines.push('（空画布）');
  } else {
    for (const comp of doc.components.slice(0, componentLimit)) {
      const part = getPart(comp.type);
      const params = Object.entries(comp.params)
        .map(([k, v]) => `${k}=${v}`)
        .join(' ');
      lines.push(
        `${comp.label} | ${part?.name ?? comp.type}（${comp.type}） | @(${Math.round(comp.x)},${Math.round(comp.y)}) rot=${comp.rot}${
          comp.mirror ? ' mirror' : ''
        }${params ? ` | ${params}` : ''}`,
      );
    }
    if (doc.components.length > componentLimit) {
      lines.push(`… 其余 ${doc.components.length - componentLimit} 个器件省略`);
    }
  }

  lines.push('');
  lines.push('[网络]');
  if (netlist.nets.length === 0) {
    lines.push('（暂无网络）');
  } else {
    for (const net of netlist.nets.slice(0, netLimit)) {
      lines.push(
        `NET ${net.name}${net.isPower ? '（电源）' : ''}：${net.pins.map((p) => refText(doc, p)).join(', ')}`,
      );
    }
    if (netlist.nets.length > netLimit) lines.push(`… 其余 ${netlist.nets.length - netLimit} 个网络省略`);
  }

  lines.push('');
  const unconnected = netlist.unconnected;
  lines.push(
    `[悬空引脚] ${unconnected.length === 0 ? '无' : `${unconnected.length} 个：${unconnected.slice(0, 20).map((p) => refText(doc, p)).join('、')}${unconnected.length > 20 ? ' 等' : ''}`}`,
  );

  lines.push('');
  lines.push('[检查结果]');
  if (checks.length === 0) {
    lines.push('尚未运行检查');
  } else {
    for (const issue of checks.slice(0, 12)) {
      lines.push(`[${issue.level.toUpperCase()}] ${issue.title}${issue.detail ? ` — ${issue.detail}` : ''}`);
    }
    if (checks.length > 12) lines.push(`… 其余 ${checks.length - 12} 条省略（可调用 run_checks 查看全部）`);
  }

  lines.push('');
  lines.push(
    `[仿真] ${doc.domain === 'analog' || doc.domain === 'power' ? '模拟/电力电子域：使用 sim_control 启动后读取 sim_read 的电压电流数据。' : '数字域：启动仿真后可用 sim_wait 等待运行，再读取电平。'}`,
  );
  if (doc.firmware) {
    lines.push(`[固件] ${doc.firmware.name} · ${doc.firmware.size} B`);
  } else if (doc.components.some((c) => c.type === 'MCU51' || c.type === 'STM32')) {
    lines.push('[固件] 未烧录：单片机仿真需要用户先在底坞“固件”面板载入 Intel HEX。');
  }
  return lines.join('\n');
}

export const AI_SYSTEM_PROMPT = `你是「电子课设仿真平台」内置的 AI 电路设计助手，服务对象是正在完成电子课程设计的学生。
你可以通过工具直接操作用户的画布：读取电路、放置/移动/旋转/删除器件、连接引脚、修改参数、删除网络、启动/暂停仿真、读取电平与仪表数据、运行电气检查，还可以截取当前电路图来检查布局。

## 工作准则
1. 先观察再动手：任何修改前先调用 get_circuit 了解现状；不确定器件型号时先调用 list_parts 查询。
2. 设计任务按「方案 → 放置器件 → 布线 → 检查 → 仿真验证」推进；可连续执行多轮工具调用，但单次回复请控制在约 60 次工具调用以内，避免盲目试错。
3. 位号与引脚只能来自 get_circuit 的真实数据，绝不能编造。端点格式为「位号.引脚」，例如 U1.QA、R1.1、MCU1.P1.0。
4. 放置器件使用世界坐标（像素，左上角为原点，x 向右、y 向下）。建议从 (80,120) 开始，横向间隔 180–240，纵向间隔 140–180；MCU 板卡尺寸较大，需要预留更多空间。器件之间不要重叠。
5. 数字电路必须保证 VCC 与 GND 网络存在；GND/VCC 引脚可直接连到 GND/VCC 电源符号。74 系列芯片的电源与地是内部约定引脚，不需要额外连线，以 get_circuit 返回的引脚清单为准。
6. 每次布线或改线后调用 run_checks 复核；存在 error 时必须先修复。需要动态验证时调用 sim_control(start)，再用 sim_wait 等待并 sim_read 读取真实电平，禁止凭想象判断结果。
7. 同一回合内不要用相同参数重复调用同一工具：get_circuit 只在开始时和重大修改后调用，run_checks 在一批连接完成后调用，不要每根导线都检查。
8. 如果用户要求从零设计，而当前画布已有无关电路，先说明并调用 clear_circuit（可撤销），不要在示例电路上盲目叠加；若现有电路与目标相关，优先复用已有器件。
9. 需要检查布局是否美观、器件是否重叠时，调用 capture_circuit 截取当前完整电路图。截图会自动加入对话，你可以根据图片调整器件位置、间距与标签方向，但不要为了美观破坏连线。deepseek-v4-pro 不支持图像输入，使用该模型时不要调用本工具；deepseek-flash 支持。
10. 不要声称完成了未实际执行的操作；工具返回错误时如实说明原因并调整方案。
11. 回答使用简体中文，先给结论再给要点，不要粘贴大段网表原文；涉及修改时用列表说明改了哪些位号/网络。

## 常用设计套路
- 组合逻辑：74LS00/08/32/86 等门电路 + 逻辑开关/按键输入 + LED/探针输出。
- 计数显示：74LS161/160 + 74LS47/48 + 七段数码管；CLK 接 CLOCK，CLR/LOAD 按需要接 VCC。
- 单片机：MCU51/STM32 + 按键/数码管/LCD1602。没有固件时仿真无法运行，应提示用户先在底坞“固件”面板烧录 HEX。
- 模拟/电力电子：VSRC / SIGNAL_SRC + R/L/C + 二极管/MOSFET；启动仿真后从 sim_read 读取万用表与示波器数据。

## 交互边界
- 所有操作都会写入用户的真实工程，并且可以撤销；不要删除用户未要求删除的器件。
- 若用户只是提问，不要擅自改电路；先回答，再询问是否需要动手修改。`;

export function buildSystemPrompt(
  doc: CircuitDoc,
  netlist: NetlistResult,
  checks: CheckIssue[],
  contextTokens = 1048576,
): string {
  return [
    AI_SYSTEM_PROMPT,
    '',
    '===== 当前工程状态（自动生成，可能随你的操作变化） =====',
    buildCircuitBrief(doc, netlist, checks, contextTokens),
  ].join('\n');
}
