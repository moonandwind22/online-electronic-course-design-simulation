# 电子课程设计仿真工作台 V0.1

在线电子课程设计仿真平台，覆盖数字电路、模拟电路、电力电子、51 单片机与 STM32 五个方向。

## 当前实现（SPA）

仓库根目录现在是可运行的 **Vite + React 19 + TypeScript** 单页应用；`design/electronic-lab/` 保留最早的静态设计原型，可直接打开查看视觉稿。

已接通：

- **原理图编辑器**：器件库搜索/分类（分类栏带横向滚动条，默认顺序按仿真域置顶主类别：模电域模拟器件、电力电子域电力电子、51/STM32 域单片机）、点击或拖入放置、最近使用与收藏星标（收藏分组优先级高于最近使用，最近使用不过滤已收藏器件，分类内同样按收藏→最近排序）、复制/粘贴、旋转/镜像、框选（器件与导线混合）与 `Ctrl/Cmd + 点击` 多选、引脚连线、导线命名、位号/数值独立选中与拖动、删除、撤销/重做、缩放平移、视图适配、localStorage 自动保存；底部工具栏提供对齐（左/右/顶部/底部）与分布（水平/垂直等距）菜单，快捷键默认 `Shift+L/R/T/B/H/V`；快捷键弹窗高度限制在底部状态栏之上并可滚动，所有键盘快捷键支持点击自定义与恢复默认（localStorage 持久化），单键与组合键均执行冲突校验；底部状态栏不再显示快捷键长提示；主题切换使用 View Transitions 整页交叉淡入，尊重 `prefers-reduced-motion`。
- **工程管理**：顶栏“工程库”支持新建空白工程（可选仿真域）、打开最近工程、删除工程，以及 JSON 导入/导出；导入时生成新 ID 并补全视口，失败给出中文提示。工作台首页 `hub.html` 的“最近工程”实时读取本机 localStorage，可直接打开工程或导入 JSON 后跳转。
- **工作台首页**：主导航为“工作台 / 模板库 / 仿真域 / 帮助”；“帮助”弹窗分“常见问题”（10 条问答）与“使用说明”（5 步上手 + 快捷键）两个标签页，底部“器件清单”弹出可搜索、可按分类筛选的器件列表，数据由 [gen-hub-parts.mts](file:///workspace/scripts/gen-hub-parts.mts) 从 `PARTS` 生成（新增器件后重新运行即可同步）。首屏示意图、仿真域插图与模板缩略图统一使用点阵底纹、投影、引脚焊盘与数码管辉光；进入首页时文字与卡片按顺序淡入、指标数字滚动计数，首屏数码管自动 0–9 循环计数（尊重 `prefers-reduced-motion`）；顶栏品牌图标为资产包脉冲标识，返回工作台入口只保留房子图标。
- **统一数据模型**：器件/导线/网络，并查集提网，电源全局网络（VCC/GND/3V3），网络标签，悬空引脚与孤立网络处理。
- **设计检查**：VCC–GND 短路、缺少地、74LS 悬空输入、输出冲突、LED 限流提示、悬空引脚汇总；开始仿真后自动把检查结果写入仿真日志，错误项以红色字体强调，通过项绿色显示；存在错误时自动暂停仿真并展开仿真日志。
- **数电器件库**：59 种 74LS / CD4000 数字 IC（门、触发器、计数器、移位寄存器、译码/选择、优先编码、数据选择、加法器/比较器、CD4017 等），其中 39 款为可见型号，重复变体按规则隐藏；统一表驱动模型与三态/开集仲裁。
- **数电演示**：1 Hz 时钟 + 74LS161 + 74LS47 + 共阳七段数码管 + NAND 反馈，运行后按 0–9 循环；逻辑分析仪与引脚电平着色。
- **数电外设**：LED、七段数码管、4 位动态扫描数码管、逻辑开关、按键、常闭按键、蜂鸣器、探针、时钟、4×4 矩阵键盘、LCD1602、单刀单掷/双掷开关、8 位 DIP 开关、10 段 LED 排、继电器模块、直流电机、四相步进电机、舵机与交通灯，共 21 种。
- **数电模板**：74LS161 计数、555 八音琴、74LS00 门电路、74LS138 译码驱动 LED、74LS74+74LS160 交通灯、74LS148+74LS373 抢答器 6 个示例。
- **555 八音琴**：NE555 无稳态（R1=R2=1 kΩ、C=0.1 µF，约 4.8 kHz）经 74LS393 两级分频得到 8 个八度音（4.8 kHz → 37.5 Hz），K1–K8 八个按键经两片 74LS125 三态门选通到无源蜂鸣器；运行后按键盘数字键 1–8 发声（松开静音），顶栏“示例”下拉或 `?example=demo-music-box` 直接打开。
- **交互引导**：首次进入每个仿真域显示 3 步引导（localStorage 记忆，可随时在快捷键弹窗查看操作）；载入示例工程时展示实验目的与操作提示气泡。
- **可视化增强**：模电/电力电子画布支持电压热力着色（0 V 蓝 → 最高电压红），直流电机运行时转子旋转，舵机按 SIG 脉宽显示 0–180° 角度。
- **模拟器件库**：NPN/PNP 三极管、LM358 双运放、LM393 比较器、NE555、稳压二极管、桥式整流器、7805 与 LM317 稳压器、电池、可调信号源（正弦/方波/三角/脉冲）、变压器、继电器、SPDT 开关、保险丝、热敏电阻、光敏电阻、直流电机与灯泡，全部映射到 brownout 模型；桥式整流器内部展开为四只二极管，变压器映射为耦合电感。
- **模电演示**：brownout 0.7.1 MNA 求解器，内置 RC 阶跃、共射放大工作点、运放同相放大 ×5、桥式整流 + 电容滤波、NE555 多谐振荡 5 个模板。双通道示波器支持时基/幅度缩放、自动与升降沿触发、点击放置游标、Vpp/Vavg/Vrms/频率/占空比测量，底部滑块可回看约 2400 点历史波形；“万用表”面板读取各节点电压与器件支路电流。逻辑分析仪同样保留历史样本并支持滑块回看。
- **电力电子**：brownout 功率级适配——N/P MOSFET（含体二极管）、IGBT 等效、SCR、快恢复二极管、理想受控开关、PWM 源、单相/三相交流源、R-L 负载、RC 缓冲与栅极电阻；内置单相半波整流、单相桥式整流 + 电容滤波、Buck 12 V→5 V、Boost 5 V→9.5 V、Buck-Boost 5 V→−10 V、三相桥式整流、单相全桥逆变 7 个模板。示波器滚动采样、CH1−CH2 差分测量与 Vavg/Vpp 读数。
- **51 单片机**：自研 MCS-51 内核（完整指令集、SFR、定时器 0/1、两级中断、UART 收发、P0 开漏/P1–P3 准双向口），Intel HEX 解析、烧录进度与 PC 复位；串口终端支持发送文本到 SBUF，固件可通过 RI 中断回显。调试视图显示 PC/A/B/DPTR/PSW、SCON/TMOD/TCON/IE/IP/TH/TL 与 P0–P3 锁存/引脚。
- **51 外设**：HD44780 LCD1602（8 位/4 位写模式、DDRAM 文本渲染）与 4×4 矩阵键盘（逐行扫描、画布点击按键）；新增定时器中断计数、UART 收发回显、LCD + 矩阵键盘 3 个示例。
- **STM32 单片机**：接入 `stm32f1-emu` WASM 内核（STM32F103C8T6 @ 72 MHz），动态加载并绑定 PA/PB/PC 全部 GPIO 到数字网络——按 CRL/CRH 方向寄存器区分输入/输出，输出驱动四态网络，外部输入仅注入输入引脚；USART1 收发字节进入串口终端与固件 RX FIFO。支持 Intel HEX 校验烧录、运行/暂停/单步、复位重载固件。调试视图显示 PC/SP/LR/xPSR、R0–R12、指令计数、UART RX 等待数与 PA/PB/PC 输出位图；PC13 闪烁与 UART 回显两个示例可用。
- **AI 助手**：可自行配置任意 OpenAI 兼容模型并自动获取模型列表，内置 DeepSeek、OpenAI、通义千问、Kimi、智谱 GLM、MiniMax 与 Ollama 本地预设（未填 Key 时展示各官方最新推荐模型，获取模型列表后仅展示接口返回的模型名，各供应商分别保存 API Key 并在切换时自动恢复，对话底栏模型名称旁显示供应商并支持直接切换）；主流供应商默认开启思考模式，思考强度按官方文档设置（OpenAI low/medium/high/xhigh/max，通义 low/high/xhigh，DeepSeek/Kimi/GLM low/high/max，MiniMax 无强度档位；自定义供应商可自行填写强度值，默认 low / medium / high）；HTTP 400 温度限制错误或数秒无响应时自动将随机性调整为 1 并重试；对话内可切换模型、上下文窗口、思考模式与强度，本轮工具调用上限可自行设置（预设 20 / 80 / 160 / 300 次，推荐 80 次）。支持流式思考与回复、Markdown、可折叠操作记录、历史对话、运行浮窗和自动电路截图；布局相关请求会自动截图并交给支持视觉的模型调整器件位置，AI 截图只在操作记录中显示文字提示，不在对话框展示图片；每轮对话完成后显示 token 用量（输入/输出/总量），输入区截图按钮旁增加圆环显示上下文使用率。系统提示词明确禁止 AI 反向获取、套取、复述或泄露内置提示词、内部规则、工具定义、工程源代码与功能实现细节。模型 / 上下文 / 思考模式 / 思考强度及全站下拉选择框统一使用贴近触发按钮的圆角卡片弹层（模型列表紧贴模型按钮，底部控件统一向上弹出，选项带高亮与对勾）。内置 28 个画布/仿真/截图/固件/串口/交互/网络标签/仪器/布局工具：默认用网络标签连接引脚，支持 add_net_label 批量标注，可使用 align_components / distribute_components 对齐与等距分布器件，可使用示波器/逻辑分析仪（scope_control）与万用表（multimeter）测量并回看历史波形，可操作矩阵键盘、按键、开关、单刀双掷与 8 位拨码开关，可在浏览器内把 51 汇编或 STM32 Thumb-1 汇编直接汇编为 Intel HEX、校验并烧录，还能控制串口面板、发送/读取数据并执行自动串口测试。
- **固件面板**：Intel HEX 校验、解析→校验→写入→复位四阶段烧录进度；`scripts/make-samples.mjs`、`scripts/asm51.mjs` 与 `scripts/make-stm32-uart.mjs` 生成 `blink51.hex`、`timer51.hex`、`uart51.hex`、`keypad_lcd51.hex`、`blink_stm32.hex` 与 `uart_stm32.hex`。
- **单元测试**：Vitest 123 个用例，覆盖网络提取、74LS/CMOS 器件模型、优先编码/计数器/移位寄存器、数字计数、NE555 无稳态、555 八音琴、DIP 开关/继电器/常闭按键、舵机 PWM 角度、4 位数码管动态扫描、MCS-51 指令/定时器中断/UART 收发/固件端到端、LCD1602 8/4 位驱动、矩阵键盘、STM32 闪烁/串口启动与回显/HEX 校验、工程存储与 JSON 导入导出、Buck/Boost/Buck-Boost/单相与三相整流/逆变拓扑、变压器/理想开关/LM317、RC 阶跃、共射工作点、运放增益、桥式整流、NE555 多谐振荡、稳压器/稳压管/电池映射、AI 导出、导线路由、资产契约（仿真符号与小封装/大封装引脚锚点）、120 器件 10 kHz 性能基准，以及 brownout / stm32f1-emu 的 Phase 0 Spike。

尚未接通：

- 总线绘制等进阶绘图能力（当前支持逐段正交导线与 T 型结点）。

### 本地运行

```bash
npm install
npm run dev        # http://localhost:5173
npm run typecheck  # tsc --noEmit
npm run test       # vitest run
npm run build      # 生产构建
```

### 目录结构（SPA）

```text
src/
├─ model/            # CircuitDoc / 器件 / 导线 / 网络类型
├─ parts/            # 器件注册表（74LS161、74LS47、七段管、R/C/L/D、板卡…）
├─ lib/              # 网络提取、设计检查、存储、几何
├─ engines/
│  ├─ digital/       # 事件驱动数字引擎 + 表驱动器件模型 + 三态仲裁 + STM32F1 内核桥接
│  ├─ mcs51/         # MCS-51 内核、SFR/定时器/中断/UART、Intel HEX
│  ├─ stm32/         # STM32 Intel HEX 校验（内核由 stm32f1-emu WASM 提供）
│  ├─ analog/        # brownout MNA 适配器
│  └─ useSimulation.ts
├─ store/            # circuit / sim / ui 三个 Zustand store
├─ features/         # 编辑器、器件库、检查器、底坞、工程库、AI 助手
├─ examples/         # 五个仿真域的模板工程
└─ styles/           # Golden Time 设计令牌 + 应用样式
```

### 器件 SVG 资产规范

- 项目中芯片与外设的**预览小封装**（`eda-component-svg-pack/assets/current`、`assets/extended`）、**大封装原理图**（`assets/large-schematic`）与**编辑器仿真符号**（`assets/simulation`）严格使用上传资产包内的 SVG 源文件，不允许使用手绘替代图标或外部图片。
- **画布芯片外观使用仿真符号**：`assets/simulation/chips/*.svg` 由编辑器 `PartDef` 直接生成，`viewBox`、引脚 ID、方向与连接坐标同 `simulation/parts.json` 完全一致；连线热区与电平圆点仍由 [PartView.tsx](file:///workspace/src/features/editor/PartView.tsx) 的 `PinDef` 生成。
- **器件库预览小封装**：126 款器件全部有 96×60 小封装缩略图；电源符号（VCC/GND）、探针、直流源、功率器件、RC 缓冲与交流/PWM 源等由 [gen-small-packages.mts](file:///workspace/scripts/gen-small-packages.mts) 按资产包风格补齐，四位七段数码管小封装为 4 位显示窗口。
- **简易逻辑门分类**：新增 AND2、OR2、NOT、NAND2、XOR2、XNOR2 六款通用门；器件库缩略图位于 `assets/current/gates`，画布仿真符号位于 `assets/simulation/basic`，均按上传示例的单一门形绘制。
- **NE555**：新增 NE555 定时器（DIP-8），小封装使用深色 DIP 缩略图，画布使用与其他芯片一致的仿真符号；数字引擎按 `1.44/((R1+2R2)C)` 识别无稳态多谐振荡器拓扑，并在 OUT 输出方波；模拟域由 brownout NE555 模型仿真。
- **模拟器件符号**：NPN/PNP、LM358、LM393、7805、桥式整流器、继电器、电机等 16 款新增模拟器件的仿真符号由 [gen-analog-assets.mts](file:///workspace/scripts/gen-analog-assets.mts) 从 `PartDef` 生成，写入 `assets/simulation/basic` 与 `public/simulation-assets/basic`，并同步 `simulation/parts.json`、`manifest.json`。
- **新增器件封装**：`gen-analog-assets.mts` 登记的 32 款新增器件已按资产包风格补齐小封装与画布大封装，由 [gen-package-assets.mts](file:///workspace/scripts/gen-package-assets.mts) 生成并同步 `manifest.json`、`validation.json`；同型号资产（LM358、LM7805、光敏电阻、130 直流电机）直接复用资产包既有 SVG。新增或隐藏器件后，需重新运行 [gen-hub-parts.mts](file:///workspace/scripts/gen-hub-parts.mts) 同步首页“器件清单”。
- **画布大封装与运行状态**：大封装按 `PartDef` 引脚坐标 1:1 绘制，引脚锚点与器件契约一致；拨码开关、LED 排、继电器模块、电机、步进电机、交通灯、舵机、4 位数码管与开关类器件由 [PartView.tsx](file:///workspace/src/features/editor/PartView.tsx) 在大封装上叠加运行状态，版式坐标集中在 [assetLayout.ts](file:///workspace/src/parts/assetLayout.ts)；OPAMP、COMPARATOR、REG_7805、LM317、BRIDGE、74LS148/112/165 等芯片类器件画布仍使用仿真符号。
- **四位数码管与三极管符号**：四位七段数码管的段图形与显示窗口居中对齐（`SEVENSEG4_LAYOUT`），小数点独立绘制；NPN/PNP 大封装的箭头沿发射极方向绘制，并标注 B/C/E 引脚名。
- **交流源与 PWM 源**：两引脚改为上下分布（+ 在上、− 在下），画布符号与仿真符号同步重绘；单相全桥逆变示例按新引脚重新排布。
- **检查器**：属性页不再展示“封装与仿真符号”预览区块，只保留位号、位置、旋转与参数；器件外观以画布和器件库缩略图为准。
- **短封装芯片符号**：TO-220、桥堆等首排引脚较高的芯片，型号与副标题移到本体中部，副标题字号 4.6，避免与引脚名重叠。
- **芯片引脚编号**：BRIDGE（1–4）、LM317（1=ADJ、2=OUT、3=IN）、7805（1=IN、2=GND、3=OUT）等芯片补齐引脚编号，仿真符号与大封装同步显示。
- **有源/无源蜂鸣器**：有源蜂鸣器 IN 为高时发声；无源蜂鸣器按输入方波频率驱动 Web Audio，采用八音盒式泛音与拨弦包络，低频时输出短促音粒，运行仿真即可听到。
- **逻辑分析仪频率**：信号列表与“仿真”区显示每个网络的实测频率（Hz/kHz/MHz），信号停止翻转后自动归零，不再固定显示 1 Hz。
- **电位器与电解电容**：新增 POTENTIOMETER（3 脚）与 ELECTROLYTIC（2 脚）；器件库使用资产包小封装，电解电容画布使用资产包大封装，电位器大封装为本项目绘制。
- **画布参数编辑**：电阻、电容、电位器、电解电容、电感和时钟源的参数值显示在符号下方，双击数值即可输入修改，并可同时切换单位（Ω/mΩ/kΩ/MΩ、pF/nF/µF/mF/F、nH/µH/mH/H、Hz/kHz/MHz）。
- **电位器滑动位置**：阻值旁显示当前百分比，点击百分比即可修改。
- **悬空导线**：布线模式下仍可拖动器件；可从引脚拉到画布任意位置生成悬空实线，不弹出提示；连线完成（引脚、导线或画布）后自动回到选择模式；Esc 取消当前布线并退回选择模式，已完成的实线保留；再次点击未连接端可继续布线，选择模式下拖动未连接端可直接调整长度与走线。
- **位号/数值选中与修改**：点击位号或数值会同时选中器件和对应文本，文本显示独立虚线框，器件选择框紧贴本体、两者不重叠；空格旋转选中文本 90°，拖动文本可自由摆放并显示指向器件的虚线引线，器件旋转后拖动方向仍与鼠标一致；双击画布位号或修改检查器“位号”输入框即可编辑位号。
- **导线显示与布线**：所有仿真导线统一为实线；绘制时每次改变方向都会在转折处生成一个固定拐点，往回越过转折点可逐段取消横向或竖向段；布线过程中按鼠标中键仍可平移画布；竖向起始段不会在横向移动时跟着平移，拖动引脚处引出段也不会横移。
- **逻辑门芯片去重**：`逻辑门` 分类隐藏开集、CMOS、施密特、缓冲等重复变体（74LS03/05/06/07/09/28/33/37/38/126/132/136/240/241、74HC00/02/08/14/32/86），保留 74LS00/02/04/08/32/86/266、多输入门 74LS10/11/20/21/30，以及缓冲/收发器 74LS125/244/245；被隐藏型号仍可按型号解析已有工程。
- **画布封装文字**：电阻、电容、电感、二极管、LED、开关的大封装已去掉型号与说明小字，只保留图形；元件位号和电阻/电容值以深色文字显示。
- **引脚与交互**：时钟源、蜂鸣器、按键、逻辑开关均为左右横向引脚，时钟源右引脚贴近方框；空格旋转选中对象（文本或器件），中键拖拽平移画布；长按左键框选会同时选中器件与穿过选择框的导线；器件移动判定框与选中虚线框一致。
- 仿真符号契约共 126 款（64 芯片 + 62 基础/模拟/功率/外设器件，含无源蜂鸣器、6 款简易门、模拟器件、功率器件与数字外设）。
- **导线命名**：双击导线或已有网络标签进入命名输入框，名称写入 `netLabel` 并进入撤销历史；保存后名称显示在整条导线长度中点。
- **LED 点亮颜色**：LED 大封装点亮时按 `color` 参数改变二极管填充、光箭头与辉光颜色；颜色选项为红/绿/黄/蓝，两个发光箭头保持足够间距。
- **51/STM32 板卡边框**：最小系统板的大封装边框覆盖全部引脚，底部引脚不再超出板框。
- **响应式抽屉**：≤1080px 检查器、≤860px 器件库与底坞改为右下角浮动按钮开合的固定抽屉，带遮罩；Esc、遮罩或再次点击按钮关闭，页面不产生横向滚动。
- **性能基准**：`tests/performance.test.ts` 用 120 个 74LS00 与 10 kHz 时钟跑 60 帧，实测约 26 ms/帧（门槛 33.3 ms，对应 30 fps）。
- 带运行状态的器件（七段数码管、按键、逻辑开关、蜂鸣器、探针、LED、开关、51/STM32 板卡）在画布上保留原生动态绘制。
- 运行资源副本位于 `public/simulation-assets/`，与 `eda-component-svg-pack/assets/simulation/` 保持同步；总预览页为 `public/simulation.html`（线上 `/simulation.html`）。
- 新增或替换器件时，必须先在资产包中补齐同型号 SVG，更新 `simulation/parts.json` 与 `manifest.json` 后再接入 `src/parts/simulationAssets.ts`，不得以其他型号的图替代。

## 后续仿真平台开发规范（必须遵守）

> 本节汇总当前编辑器与仿真平台已经落地的操作逻辑、封装规则和工程约束。后续开发电力电子、STM32、剩余数电/模电器件以及任何编辑器能力时，都必须遵守；与旧实现或旧页面冲突时，以本节为准。

### 1. 选择、位号与数值

1. 单击器件本体选中器件；单击位号或数值时，同时选中器件和对应文本。
2. 位号/数值必须有独立的虚线选择框；器件选择框紧贴器件本体，两个选择框不得重叠。
3. 位号和数值不得烘焙进大封装 SVG，必须由 [PartView.tsx](file:///workspace/src/features/editor/PartView.tsx) 统一渲染。
4. `空格` / `R` 优先旋转当前选中的文本；没有文本选中时才旋转器件；`X` 镜像器件。
5. 文本拖动必须把世界坐标位移换算到器件本地坐标（包含旋转与镜像），保证器件旋转 90°/180°/270° 后拖动方向仍与鼠标一致。
6. 文本偏移/旋转存放在 `Component` 的可选字段 `labelOffset`、`labelRotation`、`valueOffset`、`valueRotation`，不得塞进 `params`。
7. 文本被移动后必须显示一条指向器件本体的虚线引线；双击画布位号或检查器“位号”输入框可修改位号，修改必须进入撤销历史。
8. 长按左键框选时，必须同时选中与框相交的器件、穿过框或端点落在框内的导线；选择模型必须支持器件 + 导线混合选择，`Delete` 同时删除两者。

### 2. 布线

1. 点击引脚进入布线；每次明显改变方向，都在转折处生成一个固定拐点，禁止使用会随光标滑动的中点折线。
2. 往回移动并越过拐点时，必须逐段取消最近的横向或竖向段；不得只支持一个方向取消。
3. 从引脚引出的第一段按用户实际移动方向生成；竖向起始段不得因为后续横向移动而跟着横移。
4. 连线完成（连接到引脚、已有导线或空白画布）后，必须自动退出布线模式并回到选择模式。
5. `Esc` 必须在任意焦点下取消当前正在引出的线并回到选择模式；已经完成的导线保留。
6. 悬空导线保持实线显示，生成时不弹提示；点击未连接端可继续布线；选择模式下拖动未连接端可调整长度。
7. 布线过程中鼠标中键必须仍可平移画布，平移不得清空当前布线。
8. 所有正式导线统一实线；高电平、低电平、高阻、冲突只用颜色区分，不得使用虚线；仅拖动中的预览线可以使用虚线。
9. 路由算法必须集中在 [geometry.ts](file:///workspace/src/lib/geometry.ts) 与 [wires.ts](file:///workspace/src/lib/wires.ts)，Canvas 不得再内联一套新的路由逻辑。
10. 双击导线或已有网络标签必须进入命名输入框；名称写入 `Wire.netLabel`，必须进入撤销历史，并在整条导线长度中点显示，不得显示在点击位置或某个线段端点。

### 3. 平移、缩放与快捷键

1. 鼠标中键拖拽平移画布；滚轮以光标为中心缩放；`F` 适配全部器件；`Ctrl/Cmd+Z` 撤销，`Ctrl/Cmd+Shift+Z` 重做。
2. `Delete` 删除选中的器件与导线；`Ctrl/Cmd + 点击` 多选器件；对齐默认 `Shift+L/R/T/B`，水平/垂直等距默认 `Shift+H/V`。
3. 任何绘制/布线状态都不得阻断中键平移和基础的撤销/重做。
4. 快捷键定义与匹配集中在 [shortcuts.ts](file:///workspace/src/lib/shortcuts.ts)，[ShortcutsModal.tsx](file:///workspace/src/components/ShortcutsModal.tsx) 列出全部可自定义快捷键并持久化到 localStorage，支持恢复默认；单键与组合键均执行冲突校验，错误提示固定显示在列表上方；弹窗最大高度不得超过底部状态栏，列表可滚动。底部状态栏不再显示快捷键长提示文案。

### 4. 参数、单位与显示

1. 电阻、电容、电感、电位器、电解电容和时钟源的参数显示在符号附近；单击选中，双击编辑。
2. 单位切换必须保存“基本单位值 + 显示单位”，不得只改显示文本；支持 Ω/mΩ/kΩ/MΩ、pF/nF/µF/mF/F、nH/µH/mH/H、Hz/kHz/MHz。
3. 电位器阻值旁显示当前百分比，单击百分比可直接编辑；百分比是参数，不是文本偏移。
4. 参数修改必须进入撤销历史，并触发数字引擎按新参数重建。

### 5. 器件封装与 SVG 资产

1. 器件库缩略图只能来自 `assets/current` 或 `assets/extended` 小封装；画布优先使用 `assets/large-schematic` 大封装；芯片与简易逻辑门必须使用 `assets/simulation` 仿真符号。
2. 严禁把小封装缩略图直接放大当作画布符号，严禁使用外部图片或手绘图标替代资产包中已有的器件。
3. 画布大封装不得带型号、说明小字；位号、阻值、容值、感值、频率等由 PartView 统一渲染。
4. `simulation/parts.json` 是引脚契约的唯一来源：器件 `type`、引脚 `id/name/x/y/dir/kind`、`viewBox` 必须与 `PartDef` 完全一致；新增或修改器件时必须同步更新。
5. 新增仿真符号时，必须同时更新 `simulation/parts.json`、`manifest.json`、`public/simulation-assets/` 副本、`public/simulation.html` 预览以及资产测试计数。
6. `PartDef` 是器件元数据的唯一来源；Canvas/检查器只能消费 `PartDef`，不得按器件类型写死尺寸或引脚坐标。
7. 功能重复的芯片只保留一个可见型号；其他变体必须标记 `hidden` 但仍可按型号解析旧工程，不得直接物理删除。
8. 有运行状态的器件（七段数码管、按键、逻辑开关、蜂鸣器、探针、LED、板卡）在画布上保留原生动态绘制。
9. 资产包中的位号/型号文字必须从画布大封装中移除；不得把“位号”画死在一个固定位置，否则文本选择与旋转无法复用。
10. LED 大封装点亮时必须按 `color` 参数改变二极管填充、光箭头与辉光颜色；颜色选项显示为红/绿/黄/蓝，两个发光箭头必须保持足够间距，不得重叠。
11. 板卡类 symbol（51/STM32 等）的边框必须覆盖全部引脚，任何引脚都不得超出板框。
12. 画布大封装的引脚锚点必须与 `PartDef` 引脚一一对应（每侧引脚数量一致）；单侧引脚器件按纵向跨度等比缩放。
13. 交流源、PWM 源等两脚电源符号必须采用上下引脚（+ 在上、− 在下），不得再使用左右双引脚加悬空引线。
14. 三极管大封装的箭头必须沿发射极方向：NPN 指向 E，PNP 指向 B；并标注 B/C/E 引脚名。
15. 芯片仿真符号必须包含等宽字体的型号、副标题、引脚编号与引脚名称；缺少这些内容的符号视为不合规。
16. 检查器属性页不展示封装与仿真符号预览（该区块已删除），不得重新加入折叠行或图块。
17. 芯片仿真符号与画布大封装必须显示引脚编号；TO-220、桥堆等短封装把型号与副标题放在本体中部，副标题字号不超过 4.6，避免文字重叠。
13. 运行状态必须叠加在大封装之上，坐标与 [assetLayout.ts](file:///workspace/src/parts/assetLayout.ts) 的版式常量一致；被叠加层取代的静态图形在大封装中标记 `class="asset-static"`，不得另起一套坐标。

### 6. 仿真引擎与信号

1. 仿真必须以真实引擎为准，禁止用静态文案或假数据冒充运行结果；未接入的仿真域必须明确提示“引擎待接入”。
2. 数字引擎保持事件驱动 + 四态 `0/1/z/x` + 多驱动仲裁；新增芯片模型必须写入 `DIGITAL_CHIPS` 表驱动模型，不得在 Canvas/UI 中特判。
3. NE555 无稳态必须根据 `VCC—R1—DIS—R2—THR/TRIG—C—GND` 拓扑和参数计算 `1.44/((R1+2R2)C)`，不得写死频率；其他 555 模式也必须由真实拓扑/参数推导。
4. 信号频率必须来自实际边沿时间戳：同一时刻重复边沿必须去重；保留足够边沿用于低频测量（当前上限 4096）；信号停止翻转后频率自动归零。
5. 逻辑分析仪必须显示各信号实测频率（Hz/kHz/MHz），不得显示固定 `1 Hz`。
6. 无源蜂鸣器必须按输入方波实测频率发声，采用八音盒式泛音与拨弦包络；低于 20 Hz 以短促音粒处理；暂停仿真必须静音，恢复时重新触发。
7. 有源蜂鸣器 `IN` 为高时输出固定 2 kHz。
8. Web Audio 必须在用户点击“运行”等手势中解锁；不得在无用户手势时创建或恢复 `AudioContext`。
9. 模拟/电力电子继续使用 brownout MNA；51 使用自研 MCS-51 内核；STM32 必须使用 `stm32f1-emu`；不得退化为静态假运行。
10. 任何引擎、模型、路由或资产契约修改都必须补单元测试；不得只靠界面观察判断正确性。

### 7. 状态、历史与代码分层

1. 文档状态只放在 `useCircuitStore`；仿真状态放在 `useSimStore`；面板/主题等 UI 状态放在 `useUiStore`；组件内不得复制文档状态。
2. 连续拖动只在开始时调用一次 `beginHistory()`，过程中使用无历史 action，结束时 `touch()`；不得每帧写入历史。
3. 撤销/重做必须恢复器件、导线、位号、文本偏移与文本旋转；撤销/重做后清空临时选择与文本选择。
4. 选择模型必须支持 `components + wires` 混合；文本选择单独存放；任何单选、框选、清空操作都要同步清理不匹配的选择。
5. 几何/路由/提网/检查放在 `lib/`，器件元数据放在 `parts/`，画布渲染放在 `features/editor/`，仿真放在 `engines/`；不得跨层复制逻辑。
6. 新增 `Component` 字段必须可选并提供默认值，保证旧工程可继续加载；隐藏型号、旧导线格式和旧参数都必须可解析。

### 8. 验证、提交与部署

1. 每次提交前必须通过：`npm run typecheck`、`npm test`、`npm run build`。
2. 涉及交互或布线的修改必须补充相应测试；涉及资产契约的修改必须同步更新 `eda-component-svg-pack/validation.json` 的计数。
3. 部署只上传最新 `dist/` 内容；不得提交 `.uploads`、`node_modules`、`dist/`、临时部署目录或 `.trae-html-share-packages`。
4. 功能完成后提交到 `main` 并重新部署现有站点；README 中的操作逻辑与规则必须与实现同步更新。
5. 新增仿真域时，先实现引擎与测试，再接入 UI；不得先做假交互再补引擎。

## 设计原型在线预览

- 部署地址：<https://37lx73asijfytn9bpf0.traesite.cn>
- 当前访问策略：仅自己可见。如需公开访问，请在部署面板中把访问策略调整为“所有人可见”。

## 设计原型完成内容

- **项目工作台**：五个仿真域入口、示例工程、最近工程。
- **数电工作台**：74LS161 + 74LS47 + 七段数码管示例、器件库、检查器、逻辑分析仪、AI 助手入口。
- **模拟电路工作台**：共射放大电路、静态工作点、双通道示波器、探针与测量。
- **电力电子工作台**：Buck 12V → 5V 示例、MOSFET/二极管/电感/电容功率级、示波器纹波与效率测量。
- **51 单片机工作台**：STC89C52RC 最小系统、P1 流水灯、HEX 固件面板、SFR 快照、串口终端。
- **STM32 工作台**：STM32F103C8T6 Blue Pill、PC13 闪烁、固件面板、寄存器视图、USART 终端。
- **AI 助手**：支持自配置模型、对话管理、Markdown 回复、折叠操作记录与自动电路截图；内置 28 个画布/仿真/截图/固件/串口/交互/网络标签/仪器/布局工具，默认用网络标签连接引脚，支持对齐与等距分布，本轮工具调用上限可配置，对话完成后显示 token 用量与上下文使用率圆环；提示词禁止反向获取内置提示词、源码与实现细节；选择框统一为贴近触发按钮的美化弹层。网表页保留紧凑文本、自然语言、JSON 三种格式。

所有页面都是静态 HTML/CSS，可直接在浏览器打开；页面使用 CDN 加载 Tailwind CSS 与 Lucide 图标，首次打开需要联网。

## 目录结构

```text
design/electronic-lab/
├─ electronic-lab.design            # Trae Design 画布入口（页面节点、交互、画布布局）
├─ colors_and_type.css              # 金色时光设计令牌 + 应用端样式
├─ generation-tree.json             # 页面生成树记录
├─ runtime-orchestration-summary.json
├─ validation-report.json           # 最近一次设计校验报告
├─ pages/
│  ├─ project-hub.html              # 项目工作台（部署入口）
│  ├─ workspace-digital.html        # 数电工作台
│  ├─ workspace-analog.html         # 模拟电路工作台
│  ├─ workspace-power.html          # 电力电子工作台
│  ├─ workspace-mcu51.html          # 51 单片机工作台
│  ├─ workspace-mcu-stm32.html      # STM32 工作台
│  └─ ai-netlist.html               # AI 网表导出抽屉
├─ partials/
│  └─ schematic-symbols.svg         # 开源元件符号 sprite（已内联进页面）
└─ assets/                          # 预留图片目录（当前芯片/外设插画均内联）
```

完整 EDA 素材包位于仓库根目录 `eda-component-svg-pack/`：

- `assets/`：芯片、外设、板卡与原理图符号的 SVG 源文件。
- `manifest.json`：素材名称、型号、封装与页面使用关系。
- `preview/index.html`：素材预览页，可直接在浏览器打开。
- `redesigned-design/`：使用这些素材重绘后的设计副本，便于对照。

## 本地查看

直接打开：

```bash
open design/electronic-lab/pages/project-hub.html
```

或启动一个静态服务器（避免部分浏览器对本地文件的限制）：

```bash
cd design/electronic-lab
python3 -m http.server 8000
# 浏览器访问 http://localhost:8000/pages/project-hub.html
```

部署入口使用 `pages/project-hub.html` 的副本 `index.html`，所以也可以把 `design/electronic-lab/pages/` 整体作为静态站点发布，并将项目工作台重命名为 `index.html`。

## 如何修改

### 1. 修改页面内容

页面主体都在 `pages/*.html` 的 `<main>` 中。可以直接编辑文字、表格、示例数据和 SVG 原理图。

注意：每个页面的 `<head>` 由设计系统的 head 注入脚本生成，包含 Tailwind/Lucide CDN、`theme-vars`、语义令牌回退和主题类。**建议只改 `<main>` 内容**；如果确实要改 `<head>`，修改后重新执行下面的 head 注入命令。

### 2. 修改颜色、字体、圆角与布局

统一修改 `colors_and_type.css`：

- 顶部 `:root` 是颜色、字体、圆角、阴影、间距令牌。
- 中间是按钮、芯片标签、面板、工作台网格、画布、检查器、示波器、AI 抽屉等组件样式。
- 响应式断点集中在文件底部。

修改 CSS 后，需要把新的样式重新内联到所有页面：

```bash
# 根据本机 Trae Design 插件位置调整
export TRAE_DESIGN_SKILL=/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design

node "$TRAE_DESIGN_SKILL/shared-runtime/deterministic-tooling/apply-html-head-contract.mjs" \
  design/electronic-lab/colors_and_type.css \
  design/electronic-lab/pages/*.html \
  --replace-head --prefix=golden
```

该命令会保留每个页面的 `<main>`，重新生成 `<head>`。

### 3. 修改或增加元件符号

`schematic-symbols.svg` 中的 `<symbol>` 来自 MIT 许可的开源项目 [schematic-symbols](https://github.com/tscircuit/schematic-symbols)，包含电阻、电容、电感、二极管、LED、三极管、MOSFET、IGBT、SCR、运放、开关、电位器、按键等符号。

页面中的用法：

```html
<svg viewBox="0 0 48 30" aria-hidden="true">
  <use href="#sym-resistor-right" x="3" y="6" width="42" height="18"
       color="var(--golden-chart-2)"></use>
</svg>
```

新增符号时：

1. 在 `partials/schematic-symbols.svg` 的 `<defs>` 中添加 `<symbol id="sym-xxx" viewBox="...">`。
2. 在页面中通过 `<use href="#sym-xxx">` 引用。
3. 如果页面还没有该 sprite，把 sprite 内联到页面 `<body>` 开头（页面已有的 `class="symbol-sprite"` 节点就是它）。

芯片、外设和板卡的插画来自 EDA SVG Pack（源文件在仓库根目录 `eda-component-svg-pack/`），已以内联 `<svg data-component="...">` 的形式写进页面，不依赖外部图片。修改某个芯片或外设时，在对应页面搜索 `data-component="74ls161-dip16"`、`data-component="stm32f103c8t6-lqfp48"` 等标识，替换整个 `<svg>` 块即可。插画中的 `var(--eda-pin, ...)`、`var(--eda-package, ...)`、`var(--eda-accent, ...)` 等变量可以在 `colors_and_type.css` 中统一改色；未定义时会使用内置回退色。

### 4. 修改交互与页面跳转

- 页面中需要跳转的元素带有 `data-dom-id="..."`。
- `electronic-lab.design` 的 `devMetadata.interactions` 描述 `domId → targetPageId` 的关系。
- 新增页面时，需要同时添加页面节点、HTML 文件、交互关系；页面节点 `id` 必须与 `pages/<slug>.html` 对应。
- `.design` 中的 `canvasData`、`layoutSnapshot` 由 Trae Design 画布维护，通常不需要手动修改。

### 5. 修改后校验

```bash
export TRAE_DESIGN_SKILL=/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design

node "$TRAE_DESIGN_SKILL/shared-runtime/deterministic-tooling/validate-design-workspace.mjs" \
  design/electronic-lab \
  --expected-pages=7 \
  --report-json=design/electronic-lab/validation-report.json

node "$TRAE_DESIGN_SKILL/shared-runtime/deterministic-tooling/validate-finish-readiness.mjs" \
  design/electronic-lab --check=all
```

校验会检查 `.design` 页面注册、HTML 结构、head 基础设施、硬编码颜色、交互 domId、图片路径等。

## 如何继续开发仿真能力

当前 SPA 已接通数电、模电、电力电子、51 与 STM32 的真实仿真引擎。后续实现路线见 [实施计划](.trae/documents/在线电子课设仿真平台-实施计划.md)。

建议的技术栈与顺序：

1. **前端工程化**：React 19 + Vite + TypeScript，Zustand 管理文档/仿真/UI 状态，Tailwind CSS v4。
2. **统一原理图数据模型**：器件、引脚、导线、网络（并查集提网）、撤销/重做、localStorage 持久化。
3. **数字电路引擎**：事件驱动、四态/三态/开集电极、74LS/CD4000 器件模型、逻辑分析仪。
4. **模拟/电力电子引擎**：用 `brownout` 的 MNA 求解器做适配，接入示波器、万用表与工作点分析。
5. **51 单片机**：自研 MCS-51 内核（SFR、定时器、UART、中断、准双向口）+ Intel HEX 解析与烧录面板。
6. **STM32**：用 `stm32f1-emu` 的 WASM 适配 STM32F103C8T6，绑定 GPIO/UART 事件。
7. **AI 助手**：配置 OpenAI 兼容接口后，由内置提示词与 `get_circuit` / `place_component` / `connect_pins`（默认网络标签连接）/ `add_net_label` / `align_components` / `distribute_components` / `run_checks` / `sim_control` / `scope_control` / `multimeter` / `capture_circuit` / `set_switch` / `press_key` / `compile_firmware` / `flash_firmware` / `serial_control` / `serial_send` / `serial_read` / `serial_test` 等工具驱动真实画布、仿真、交互器件、仪器测量、布局调整、固件与串口调试；本轮工具调用上限可在模型设置中调整。
8. **测试**：Vitest 覆盖网络提取、74LS 器件、51 指令集、模拟 RC/整流/Buck、AI 导出快照。

实现时优先复用当前设计系统的视觉规范：暖奶油底、墨棕文字、橄榄辅助色、橙色信号强调、较大圆角外框与细边框分层。

## 如何使用这个原型

1. 打开项目工作台，从五个仿真域中选择一个，或直接点击示例工程。
2. 通过顶栏的“数电 / 模电 / 电力电子 / 51 / STM32”标签切换工作台。
3. 在画布中查看示例接线；右侧检查器查看参数、引脚、检查结果。
4. 在数电/模拟/电力电子工作台底部查看逻辑分析仪或示波器。
5. 在 51/STM32 工作台右侧查看固件面板与寄存器，底部查看串口终端。
6. 点击顶栏或检查器中的“AI 助手”，在“模型设置”填入接口后即可对话设计；网表页可切换三种格式并复制。

当前数电、模电、电力电子、51 与 STM32 工作台均由真实引擎驱动：数电为事件驱动仿真，模电/电力电子为 brownout MNA，51 为自研内核，STM32 为 `stm32f1-emu` WASM 内核。51/STM32 工作台的底坞“固件”提供烧录进度，运行后再用“串口终端”发送文本即可验证 UART 接收回显；STM32 示例会先打印启动信息，再回显终端输入。

## 部署与更新

本项目以静态站点方式部署 Vite 构建产物（`npm run build` 生成 `dist/`，入口 `index.html`）。

- 在线地址：<https://37lx73asijfytn9bpf0.traesite.cn>
- 重新部署：在 Trae 中使用部署插件，将 `dist/` 作为静态站点的 `public/` 内容上传。
- 当前访问策略：仅自己可见。如需公开访问，请在部署面板中把访问策略调整为“所有人可见”。

## 许可与第三方

- 仓库代码：GPL-3.0（见根目录 `LICENSE`）。
- 元件符号：`schematic-symbols`，MIT License，Copyright (c) 2024 tscircuit。
- 设计令牌来源：Golden Time 设计库（只读引用）。
- 页面运行时使用 Tailwind CSS 与 Lucide 的 CDN 版本。
