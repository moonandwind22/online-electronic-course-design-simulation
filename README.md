# Vibe Circuit simulation · 电子课程设计仿真工作台

Vibe Circuit simulation 是一个运行在浏览器里的电子课程设计仿真工作台。它把原理图绘制、真实电路仿真、固件烧录调试和 AI 辅助设计放在同一张画布上，打开网页就能完成从连线到验证的完整课设流程，无需安装任何桌面软件。

项目覆盖 **数字电路、模拟电路、电力电子、51 单片机与 STM32** 五个仿真域，内置 24 个可直接打开的示例电路。所有示例均使用网络标签连接，电路布局经过自动检查，确保器件与器件、器件与导线之间互不重叠。

## 功能特性

- **原理图编辑器**：器件库搜索与分类、点击/拖拽放置、旋转镜像、框选、引脚连线、网络标签（画布工具栏 `N` 按钮可快速新建）、导线命名、复制粘贴、撤销重做、缩放平移与本地自动保存。
- **统一数据模型**：器件、导线、网络与并查集提网，支持电源全局网络（VCC / GND / 3V3）、网络标签合并、悬空引脚与孤立网络检查。
- **设计检查**：VCC–GND 短路、缺少地、74LS 悬空输入、输出冲突、LED 限流提示与悬空引脚汇总。
- **数字电路**：59 种 74LS / CD4000 数字 IC 与 21 种数字外设，事件驱动四态仿真（0/1/z/x）、三态/开集仲裁、逻辑分析仪与引脚电平着色。
- **模拟电路**：brownout MNA 求解器，三极管、运放、比较器、NE555、稳压器、变压器、桥式整流等器件；双通道示波器支持时基/幅度缩放、触发、游标与 Vpp/Vavg/Vrms/频率/占空比测量，底部滑块可回看约 2400 点历史波形，万用表读取节点电压与支路电流。
- **电力电子**：MOSFET / IGBT / SCR / 快恢复二极管 / PWM 源等功率器件，内置 Buck、Boost、Buck-Boost、单相/三相整流与单相全桥逆变拓扑，支持电压热力着色与纹波测量。
- **51 单片机**：自研 MCS-51 内核（完整指令集、SFR、定时器、中断、UART、准双向口），支持 Intel HEX 校验烧录、SFR 调试视图、串口终端、LCD1602 与 4×4 矩阵键盘。
- **STM32**：接入 `stm32f1-emu` WASM 内核（STM32F103C8T6 @ 72 MHz），GPIO 与 USART1 实时联动，支持固件烧录、单步运行、寄存器查看与串口收发。
- **AI 助手**：可配置任意 OpenAI 兼容模型，支持流式对话、自动电路截图（仅以工具记录文字提示，不在对话框展示图片）、对话完成后显示本轮 token 用量、输入区圆环显示上下文使用率，以及 26 个画布/仿真/示波器/万用表/固件/串口/网络标签工具；可直接读写网表、放置器件、默认用网络标签连线、运行仿真与调试串口。
- **工作台首页**：五个仿真域入口、模板库、示例选择弹窗、最近工程与器件清单；「从示例开始」可一键跳转到任意示例电路。

## 五个仿真域

| 仿真域 | 引擎 | 示例 |
| --- | --- | --- |
| 数字电路 | 事件驱动数字引擎 | 74LS161 计数器、555 八音琴、74LS00 门电路、74LS138 译码器、交通灯、抢答器 |
| 模拟电路 | brownout MNA | RC 阶跃响应、共射放大器、运放同相放大、桥式整流滤波、NE555 多谐振荡 |
| 电力电子 | brownout 功率级 | Buck、Boost、Buck-Boost、单相半波/桥式整流、三相桥式整流、单相全桥逆变 |
| 51 单片机 | 自研 MCS-51 内核 | P1.0 流水灯、定时器中断计数、UART 收发回显、LCD1602 + 矩阵键盘 |
| STM32 | stm32f1-emu WASM | PC13 板载 LED、USART1 收发回显 |

## 快速开始

```bash
npm install
npm run dev        # 本地开发，默认 http://localhost:5173
npm run typecheck  # TypeScript 类型检查
npm test           # Vitest 单元测试
npm run build      # 生产构建，输出到 dist/
npm run preview    # 预览生产构建
```

打开首页 `/hub.html`，点击「从示例开始」即可选择示例；也可以从首页的仿真域卡片进入对应工作台。

## 技术栈

- React 19 + TypeScript + Vite 7
- Zustand 状态管理
- Tailwind CSS v4 与 Golden Time 设计令牌
- brownout（模拟 / 电力电子 MNA 求解）
- stm32f1-emu（STM32F103 WASM 内核）
- Vitest 单元测试

## 目录结构

```text
src/
├─ model/            # CircuitDoc / 器件 / 导线 / 网络类型
├─ parts/            # 器件注册表与仿真符号
├─ lib/              # 网表提取、设计检查、几何与存储
├─ engines/          # 数字 / 模拟 / 电力电子 / 51 / STM32 仿真引擎
├─ store/            # circuit / sim / ui 三个 Zustand store
├─ features/         # 编辑器、器件库、检查器、底坞、工程库、AI 助手
├─ examples/         # 五个仿真域的 24 个示例工程
└─ styles/           # 设计令牌与应用样式
public/
├─ hub.html          # 工作台首页
├─ simulation.html   # 仿真符号总预览
└─ simulation-assets # 仿真符号资源
design/              # 早期静态设计原型
eda-component-svg-pack/ # 器件 SVG 素材包
tests/               # Vitest 单元测试与示例布局检查
```

## 相关文档

- 开发规范、实现细节与设计原型说明见 [Agent.md](./Agent.md)。
- 在线体验地址：<https://37lx73asijfytn9bpf0.traesite.cn>

## 许可

- 项目代码：GPL-3.0，见 [LICENSE](./LICENSE)。
- 元件符号：`schematic-symbols`（MIT License，Copyright (c) 2024 tscircuit）。
- 设计令牌来源：Golden Time 设计库。
