"""Generate editor-compatible simulation SVGs directly from extracted PartDef contracts."""
from __future__ import annotations

import html
import json
import shutil
from pathlib import Path

INK = "var(--eda-ink,currentColor)"
MUTED = "var(--eda-muted,#94A3B8)"
BODY = "var(--eda-symbol-body,#FFFFFF)"
SOFT = "var(--eda-soft,#F8FAFC)"
PIN = "var(--eda-pin-line,#94A3B8)"
ACCENT = "var(--eda-accent,#F59E0B)"
FONT = "ui-monospace,SFMono-Regular,Consolas,monospace"


def esc(value):
    return html.escape(str(value), quote=True)


def txt(x, y, value, size=8, anchor="start", fill=INK, weight=500, cls=""):
    return f'<text x="{x}" y="{y}" text-anchor="{anchor}" fill="{fill}" stroke="none" font-family="{FONT}" font-size="{size}" font-weight="{weight}" class="{cls}">{esc(value)}</text>'


def line(x1, y1, x2, y2, cls="pin-line", stroke=PIN, width=1.25):
    return f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{stroke}" stroke-width="{width}" class="{cls}"/>'


def pin_svg(pin, part, labeled=False, force_label=False):
    x, y, direction = pin["x"], pin["y"], pin["dir"]
    length = 25 if part["symbol"] == "chip" and direction in ("left", "right") else 14 if part["symbol"] == "board" and direction in ("left", "right") else 24 if part["symbol"] == "sevenseg" and direction == "left" else 12
    x2, y2 = x, y
    if direction == "left": x2 += length
    if direction == "right": x2 -= length
    if direction == "up": y2 += length
    if direction == "down": y2 -= length
    kind = pin.get("kind", "passive")
    active = kind in ("output", "power")
    fill = ACCENT if active else BODY
    stroke = ACCENT if active else PIN
    number = pin.get("number", "")
    direction_meta = "bidirectional" if kind == "bidir" else kind
    attrs = f'data-pin="{esc(pin["id"])}" data-name="{esc(pin["name"])}" data-kind="{kind}" data-direction="{direction_meta}" data-x="{x}" data-y="{y}" data-dir="{direction}"'
    if number:
        attrs += f' data-number="{esc(number)}"'
    content = line(x, y, x2, y2)
    content += f'<circle cx="{x}" cy="{y}" r="3.2" fill="{fill}" stroke="{stroke}" stroke-width="1.05" class="pin-dot"/>'
    if labeled and number and direction in ("left", "right"):
        content += txt(x + 9 if direction == "left" else x - 9, y - 5, number, 5.5, "start" if direction == "left" else "end", MUTED, cls="pin-number")
    if (labeled and part["symbol"] != "sevenseg" and direction in ("left", "right")) or force_label:
        if direction in ("left", "right"):
            label_inset = 33 if part["symbol"] == "chip" else 20
            content += txt(x + label_inset if direction == "left" else x - label_inset, y + 2.6, pin["name"], 6.5, "start" if direction == "left" else "end", INK, 600, "pin-name")
        else:
            content += txt(x + 5, y + 3 if direction == "down" else y + 3, pin["name"], 5.8, "start", INK, 600, "pin-name")
    return f'<g id="pin-{esc(pin["id"])}" {attrs}>{content}<title>{esc(part["type"])}.{esc(pin["id"])} · {esc(pin["name"])}</title></g>'


def model_badge(model):
    if not model:
        return ""
    kind = model["kind"]
    if kind == "gates":
        operators = {gate["op"] for gate in model["gates"]}
        badge = " / ".join(sorted(operators)).upper()
        return badge + (" · OC" if any(gate.get("oc") for gate in model["gates"]) else "")
    if kind == "buffers":
        return "INVERTING BUFFER" if any(unit.get("invert") for unit in model["units"]) else "BUFFER"
    badges = {
        "transceiver": "BUS TRANSCEIVER", "dff": "D FLIP-FLOP", "register": "REGISTER",
        "latch": "TRANSPARENT LATCH", "ripple": "DUAL RIPPLE", "shift164": "SIPO SHIFT",
        "shift595": "SHIFT + LATCH", "decoder3to8": "3-TO-8 DECODER", "decoder2to4": "DUAL 2-TO-4",
        "mux8": "8-TO-1 MUX", "adder4": "4-BIT ADDER", "comparator4": "4-BIT COMPARE",
        "cd4017": "DECADE COUNTER",
    }
    if kind == "counter":
        return f'{"DECADE" if model["mod"] == 10 else "BINARY"} · {model["clear"].upper()} CLR'
    if kind == "bcd7":
        return f'BCD-7SEG · ACTIVE {model["active"].upper()}'
    return badges.get(kind, kind.upper())


def chip_body(part, model=None):
    w, h = part["width"], part["height"]
    body = f'<rect x="25" y="10" width="{w - 50}" height="{h - 20}" rx="9" fill="{BODY}" stroke="{INK}" stroke-width="1.5" class="chip-body"/>'
    body += f'<path d="M{w / 2 - 7} 10a7 7 0 0 0 14 0" fill="none" stroke="{INK}" stroke-width="1.3" class="chip-notch"/>'
    body += txt(w / 2, 24, part["name"], 8.5, "middle", INK, 700, "chip-type")
    badge = model_badge(model)
    if badge:
        body += txt(w / 2, 34, badge, 5, "middle", MUTED, 600, "chip-model")
    return body


def board_body(part):
    w, h = part["width"], part["height"]
    body = f'<rect x="14" y="10" width="{w - 28}" height="{h - 20}" rx="14" fill="{BODY}" stroke="{INK}" stroke-width="1.6" class="board-body"/>'
    body += f'<path d="M14 46h{w - 28}" stroke="{INK}" stroke-width="1.2"/>'
    body += txt(w / 2, 34, part["name"], 11, "middle", INK, 700)
    body += txt(w / 2, 62, part["subtitle"], 6.5, "middle", MUTED)
    if part["type"] == "MCU51":
        for i in range(8):
            body += f'<circle cx="{w / 2 - 42 + i * 12}" cy="{h - 24}" r="3.2" fill="{SOFT}" stroke="{MUTED}"/>'
    if part["type"] == "STM32":
        body += f'<circle cx="{w - 34}" cy="54" r="3.6" fill="{SOFT}" stroke="{ACCENT}"/>'
        body += txt(w - 46, 57, "PC13", 6, "end", MUTED)
    return body


def sevenseg_body(part):
    paths = {
        "a": "M42 30L46 26H74L78 30L74 34H46L42 30Z", "b": "M86 34L90 38V90L86 94L82 90V38L86 34Z",
        "c": "M86 102L90 106V158L86 162L82 158V106L86 102Z", "d": "M42 166L46 162H74L78 166L74 170H46L42 166Z",
        "e": "M34 102L38 106V158L34 162L30 158V106L34 102Z", "f": "M34 34L38 38V90L34 94L30 90V38L34 34Z",
        "g": "M42 98L46 94H74L78 98L74 102H46L42 98Z",
    }
    body = f'<rect x="22" y="12" width="76" height="{part["height"] - 24}" rx="10" fill="{BODY}" stroke="{INK}" stroke-width="1.5"/>'
    for name, path in paths.items():
        body += f'<path d="{path}" fill="{SOFT}" stroke="{MUTED}" stroke-width="0.6" data-segment="{name}"/>'
    body += f'<circle cx="88" cy="176" r="3.6" fill="{SOFT}" stroke="{MUTED}" data-segment="dp"/>'
    body += txt(60, part["height"] - 8, "CA / CC", 6.5, "middle", MUTED, 600)
    return body


def generic_body(part):
    symbol, w, h = part["symbol"], part["width"], part["height"]
    if symbol == "nand":
        return f'<path d="M10 8H38Q64 8 64 28Q64 48 38 48H10Z" fill="{BODY}" stroke="{INK}" stroke-width="1.6"/><circle cx="68" cy="28" r="4.5" fill="{BODY}" stroke="{INK}" stroke-width="1.4"/>' + txt(30, 31, "&", 13, "middle", INK, 700)
    if symbol == "resistor":
        return f'<path d="M18 14L22 6L30 22L38 6L46 22L54 6L62 22L66 14" fill="none" stroke="{INK}" stroke-width="1.8"/>' + txt(42, 36, "1 kΩ", 6.5, "middle", MUTED)
    if symbol == "capacitor":
        return f'<path d="M32 6V34M52 6V34" stroke="{INK}" stroke-width="2"/>' + txt(42, 46, "10 µF", 6.5, "middle", MUTED)
    if symbol == "inductor":
        return f'<path d="M18 14A6 8 0 0 1 30 14A6 8 0 0 1 42 14A6 8 0 0 1 54 14A6 8 0 0 1 66 14" fill="none" stroke="{INK}" stroke-width="1.8"/>' + txt(42, 36, "220 µH", 6.5, "middle", MUTED)
    if symbol in ("diode", "led"):
        arrows = f'<path d="M60 8L68 2M64 10L72 4M68 2l-3 1 1 3zM72 4l-3 1 1 3z" fill="none" stroke="{ACCENT}" stroke-width="1.4"/>' if symbol == "led" else ""
        return f'<path d="M24 6L56 20L24 34Z M56 6V34" fill="{SOFT}" stroke="{INK}" stroke-width="1.6"/>{arrows}'
    if symbol == "source":
        return f'<circle cx="42" cy="26" r="20" fill="{BODY}" stroke="{INK}" stroke-width="1.6"/>' + txt(52, 20, "+", 10, "middle", INK, 700) + txt(32, 34, "−", 10, "middle", INK, 700) + txt(42, 56, "12 V", 6.5, "middle", MUTED)
    if symbol == "clock":
        return f'<rect x="12" y="10" width="60" height="44" rx="8" fill="{BODY}" stroke="{INK}" stroke-width="1.5"/><path d="M22 38H30V20H42V38H54V20H62" fill="none" stroke="{INK}" stroke-width="1.6"/>' + txt(50, 62, "1 Hz", 6.5, "middle", MUTED)
    if symbol == "switch" and part["type"] == "SWITCH":
        return f'<circle cx="22" cy="20" r="3" fill="{BODY}" stroke="{INK}"/><circle cx="58" cy="20" r="3" fill="{BODY}" stroke="{INK}"/><path d="M22 20L52 6" stroke="{INK}" stroke-width="1.8"/>' + txt(42, 38, "断开", 6, "middle", MUTED)
    if symbol == "switch":
        label = "PUSH" if part["type"] == "BUTTON" else "0 / 1"
        return f'<rect x="12" y="4" width="60" height="32" rx="7" fill="{BODY}" stroke="{INK}" stroke-width="1.5"/>' + txt(42, 24, label, 8, "middle", INK, 700)
    if symbol == "buzzer":
        return f'<circle cx="38" cy="34" r="17" fill="{BODY}" stroke="{INK}" stroke-width="1.5"/><path d="M22 24Q14 34 22 44M54 24Q62 34 54 44" fill="none" stroke="{MUTED}" stroke-width="1.4"/>' + txt(38, 56, "静音", 6, "middle", MUTED)
    if symbol == "probe":
        return f'<path d="M16 27L34 13L52 27L34 41Z" fill="{BODY}" stroke="{INK}" stroke-width="1.5"/><circle cx="34" cy="27" r="4" fill="{SOFT}" stroke="{MUTED}"/>' + txt(34, 52, "高阻", 6.5, "middle", MUTED)
    if symbol == "power-vcc":
        return f'<path d="M22 40V18M10 18H34M16 10H28" fill="none" stroke="{ACCENT}" stroke-width="1.7"/>' + txt(22, 7, "VCC", 7, "middle", INK, 700)
    if symbol == "power-gnd":
        return f'<path d="M22 0V22M8 22H36M13 29H31M18 36H26" fill="none" stroke="{INK}" stroke-width="1.7"/>'
    return f'<rect x="4" y="4" width="{w - 8}" height="{h - 8}" rx="6" fill="{BODY}" stroke="{INK}"/>'


def generic_pin_leads(part):
    """Only draw leads for pins that really exist; no decorative, unconnectable terminals."""
    symbol = part["symbol"]
    paths = []
    if symbol in ("resistor", "inductor"):
        paths = [(0, 14, 18, 14), (66, 14, 84, 14)]
    elif symbol == "capacitor":
        paths = [(0, 20, 32, 20), (52, 20, 84, 20)]
    elif symbol in ("diode", "led"):
        end = 80 if symbol == "led" else 84
        paths = [(0, 20, 24, 20), (56, 20, end, 20)]
    elif symbol == "source":
        paths = [(0, 26, 22, 26), (62, 26, 84, 26)]
    elif symbol == "switch" and part["type"] == "SWITCH":
        paths = [(0, 20, 22, 20), (58, 20, 84, 20)]
    elif symbol == "switch":
        paths = [(72, 20, 84, 20), (42, 40, 42, 36)]
    elif symbol == "clock":
        paths = [(72, 32, 100, 32), (50, 64, 50, 54)]
    elif symbol == "buzzer":
        paths = [(0, 30, 21, 30), (40, 62, 40, 51)]
    elif symbol == "probe":
        paths = [(0, 27, 16, 27)]
    return "".join(line(*coords, cls="symbol-lead") for coords in paths)


def render_part(part, chip_model=None):
    symbol = part["symbol"]
    if symbol == "chip":
        body = chip_body(part, chip_model)
    elif symbol == "board":
        body = board_body(part)
    elif symbol == "sevenseg":
        body = sevenseg_body(part)
    else:
        body = generic_body(part) + generic_pin_leads(part)
    labeled = symbol in ("chip", "board", "sevenseg")
    force_labels = symbol in ("nand", "probe", "power-vcc", "power-gnd")
    pins = "".join(pin_svg(pin, part, labeled, force_labels) for pin in part["pins"])
    attrs = [f'data-part-type="{esc(part["type"])}"', f'data-symbol="{symbol}"', f'data-width="{part["width"]}"', f'data-height="{part["height"]}"']
    if chip_model:
        attrs.append(f'data-model-kind="{chip_model["kind"]}"')
        if "mod" in chip_model: attrs.append(f'data-mod="{chip_model["mod"]}"')
        if "clear" in chip_model: attrs.append(f'data-clear="{chip_model["clear"]}"')
        if "active" in chip_model: attrs.append(f'data-active="{chip_model["active"]}"')
    title_id = f'title-sim-{part["type"].lower()}'
    desc_id = f'desc-sim-{part["type"].lower()}'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {part["width"]} {part["height"]}" width="{part["width"]}" height="{part["height"]}" color="#475569" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-labelledby="{title_id} {desc_id}" {" ".join(attrs)}><title id="{title_id}">{esc(part["name"])} · 仿真符号</title><desc id="{desc_id}">{esc(part["description"])} 引脚契约直接来自编辑器 PartDef。</desc><g id="symbol-body">{body}</g><g id="pins">{pins}</g></svg>\n'


def build_preview(entries):
    cards = "".join(f'<article><a href="../{e["file"]}"><div><img src="../{e["file"]}" alt="{esc(e["name"])}"></div><b>{esc(e["name"])}</b><span>{e["type"]} · {e["pin_count"]} pins</span><code>{esc(e["subtitle"])}</code></a></article>' for e in entries)
    return f'''<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>编辑器仿真符号资产</title><style>*{{box-sizing:border-box}}body{{margin:0;background:#eef2f7;color:#334155;font:14px "Microsoft YaHei",system-ui,sans-serif}}header{{padding:30px;background:#fff;border-bottom:1px solid #dce3ec}}h1{{margin:0 0 8px}}p{{margin:0;color:#64748b}}input{{margin-top:18px;width:min(480px,100%);padding:11px;border:1px solid #cbd5e1;border-radius:9px}}main{{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:14px;padding:24px}}article{{overflow:hidden;border:1px solid #dce3ec;border-radius:14px;background:#fff}}a{{display:block;padding:14px;color:inherit;text-decoration:none}}article div{{height:150px;display:grid;place-items:center}}img{{max-width:100%;max-height:145px}}b,span,code{{display:block}}b{{margin-top:8px}}span{{margin-top:3px;color:#2563eb;font-size:12px}}code{{margin-top:5px;color:#64748b;white-space:normal}}</style></head><body><header><h1>编辑器仿真符号 · 73 款</h1><p>直接由 DIGITAL_CHIPS / PARTS 生成；引脚 ID、方向、类型与连接坐标一致，不创建假引脚。</p><input id="q" placeholder="搜索型号或功能…"></header><main id="grid">{cards}</main><script>const cards=[...document.querySelectorAll('article')];document.getElementById('q').oninput=e=>{{const q=e.target.value.toLowerCase();cards.forEach(c=>c.hidden=!c.textContent.toLowerCase().includes(q))}}</script></body></html>'''


def generate_simulation_assets(root, project_root=None):
    payload = json.loads((root / "simulation" / "parts.json").read_text(encoding="utf-8"))
    chip_models = {chip["type"]: chip["model"] for chip in payload["chips"]}
    entries = []
    for part in payload["parts"]:
        group = "chips" if part["symbol"] == "chip" else "basic"
        path = Path("assets") / "simulation" / group / f'{part["type"].lower()}.svg'
        output = root / path
        output.parent.mkdir(parents=True, exist_ok=True)
        svg = render_part(part, chip_models.get(part["type"]))
        output.write_text(svg, encoding="utf-8")
        if project_root:
            public = project_root / "public" / "simulation-assets" / group / output.name
            public.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(output, public)
        entries.append({"type": part["type"], "name": part["name"], "subtitle": part["subtitle"], "symbol": part["symbol"], "file": path.as_posix(), "public": f'/simulation-assets/{group}/{output.name}', "width": part["width"], "height": part["height"], "pin_count": len(part["pins"]), "pins": part["pins"]})
    (root / "preview" / "simulation.html").write_text(build_preview(entries), encoding="utf-8")
    manifest_path = root / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["simulation_contract"] = "simulation/parts.json"
    manifest["simulation_symbols"] = entries
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    return entries


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    project = root.parent / "online-electronic-course-design-simulation"
    result = generate_simulation_assets(root, project if project.exists() else None)
    print(json.dumps({"status": "generated", "simulation_symbols": len(result), "chips": sum(e["symbol"] == "chip" for e in result), "basic": sum(e["symbol"] != "chip" for e in result), "pins": sum(e["pin_count"] for e in result)}, ensure_ascii=False, indent=2))
