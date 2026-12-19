export type ShortcutAction =
  | 'rotate'
  | 'mirror'
  | 'delete'
  | 'netlabel'
  | 'fit'
  | 'undo'
  | 'redo'
  | 'copy'
  | 'paste'
  | 'ai'
  | 'alignLeft'
  | 'alignRight'
  | 'alignTop'
  | 'alignBottom'
  | 'distributeH'
  | 'distributeV';

export type ShortcutGroup = 'canvas' | 'edit' | 'layout' | 'ai';

export interface ShortcutDef {
  id: ShortcutAction;
  label: string;
  description: string;
  group: ShortcutGroup;
  defaults: string[];
}

export const SHORTCUT_GROUP_LABELS: Record<ShortcutGroup, string> = {
  canvas: '画布操作',
  edit: '编辑',
  layout: '对齐与分布',
  ai: 'AI',
};

export const SHORTCUT_DEFS: ShortcutDef[] = [
  { id: 'rotate', label: '旋转选中对象', description: '旋转选中文本或器件', group: 'canvas', defaults: ['Space', 'R'] },
  { id: 'mirror', label: '镜像选中器件', description: '水平镜像选中器件', group: 'canvas', defaults: ['X'] },
  { id: 'delete', label: '删除选中', description: '删除选中器件或导线', group: 'canvas', defaults: ['Delete', 'Backspace'] },
  { id: 'netlabel', label: '新建网络标签', description: '进入网络标签工具，点击引脚或导线添加', group: 'canvas', defaults: ['N'] },
  { id: 'fit', label: '适配视图', description: '缩放并居中显示全部器件', group: 'canvas', defaults: ['F'] },
  { id: 'undo', label: '撤销', description: '撤销上一步画布修改', group: 'edit', defaults: ['Mod+Z'] },
  { id: 'redo', label: '重做', description: '重做已撤销的修改', group: 'edit', defaults: ['Mod+Shift+Z', 'Mod+Y'] },
  { id: 'copy', label: '复制', description: '复制选中器件与内部导线', group: 'edit', defaults: ['Mod+C'] },
  { id: 'paste', label: '粘贴', description: '粘贴并偏移 20 px', group: 'edit', defaults: ['Mod+V'] },
  { id: 'alignLeft', label: '左对齐', description: '选中器件按最左边缘对齐', group: 'layout', defaults: ['Shift+L'] },
  { id: 'alignRight', label: '右对齐', description: '选中器件按最右边缘对齐', group: 'layout', defaults: ['Shift+R'] },
  { id: 'alignTop', label: '顶部对齐', description: '选中器件按最顶部边缘对齐', group: 'layout', defaults: ['Shift+T'] },
  { id: 'alignBottom', label: '底部对齐', description: '选中器件按最底部边缘对齐', group: 'layout', defaults: ['Shift+B'] },
  { id: 'distributeH', label: '水平等距', description: '选中器件水平方向等间距分布', group: 'layout', defaults: ['Shift+H'] },
  { id: 'distributeV', label: '垂直等距', description: '选中器件垂直方向等间距分布', group: 'layout', defaults: ['Shift+V'] },
  { id: 'ai', label: '打开 AI 助手', description: '打开或聚焦 AI 助手抽屉', group: 'ai', defaults: ['Mod+Shift+A'] },
];

export type ShortcutMap = Record<ShortcutAction, string[]>;

export const DEFAULT_SHORTCUTS: ShortcutMap = Object.fromEntries(
  SHORTCUT_DEFS.map((def) => [def.id, [...def.defaults]]),
) as ShortcutMap;

export function resetShortcutDefaults(): ShortcutMap {
  return Object.fromEntries(SHORTCUT_DEFS.map((def) => [def.id, [...def.defaults]])) as ShortcutMap;
}

export function normalizeShortcuts(raw: unknown): ShortcutMap {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const result = resetShortcutDefaults();
  for (const def of SHORTCUT_DEFS) {
    const value = source[def.id];
    if (Array.isArray(value)) {
      const keys = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
      if (keys.length > 0) result[def.id] = [...new Set(keys)];
    }
  }
  return result;
}

/** 将键盘事件规范化为统一的组合键字符串（Mod = Ctrl 或 Cmd）。 */
export function shortcutFromEvent(event: KeyboardEvent): string | null {
  if (['Control', 'Meta', 'Alt', 'Shift'].includes(event.key)) return null;
  let key: string;
  if (event.code === 'Space' || event.key === ' ' || event.key === 'Spacebar') key = 'Space';
  else if (event.key === 'Escape' || event.key === 'Esc') key = 'Escape';
  else if (event.key === 'Del') key = 'Delete';
  else if (event.key === 'Return') key = 'Enter';
  else if (event.key.length === 1) key = event.key.toUpperCase();
  else key = event.key;
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) parts.push('Mod');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

export function shortcutMatches(event: KeyboardEvent, action: ShortcutAction, map: ShortcutMap): boolean {
  const combo = shortcutFromEvent(event);
  return combo !== null && (map[action] ?? []).includes(combo);
}

export function formatShortcut(combo: string): string {
  return combo
    .split('+')
    .map((part) => {
      if (part === 'Mod') return 'Ctrl / Cmd';
      if (part === 'Space') return '空格';
      if (part === 'Alt') return 'Alt';
      if (part === 'Shift') return 'Shift';
      if (part === 'Escape') return 'Esc';
      return part;
    })
    .join(' + ');
}

export function formatShortcutList(keys: string[]): string {
  return keys.map(formatShortcut).join(' 或 ');
}
