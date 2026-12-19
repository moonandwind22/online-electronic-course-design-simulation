import { useEffect, useRef, useState } from 'react';
import { Download, FolderOpen, Plus, Trash2, Upload, X } from 'lucide-react';
import { DOMAINS, domainMeta } from '../../model/domains';
import type { Domain, ProjectMeta } from '../../model/types';
import { loadIndex } from '../../lib/storage';
import { useCircuitStore } from '../../store/useCircuitStore';
import { useSimStore } from '../../store/useSimStore';
import { useUiStore } from '../../store/useUiStore';
import { PopupSelect } from '../../components/PopupSelect';

function formatWhen(ts: number): string {
  if (!ts) return '—';
  const date = new Date(ts);
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (date.toDateString() === now.toDateString()) return `今天 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return `昨天 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

export function ProjectLibrary() {
  const open = useUiStore((s) => s.projectOpen);
  const setOpen = useUiStore((s) => s.setProjectOpen);
  const showToast = useUiStore((s) => s.showToast);
  const doc = useCircuitStore((s) => s.doc);
  const createBlank = useCircuitStore((s) => s.createBlank);
  const openProject = useCircuitStore((s) => s.openProject);
  const deleteProject = useCircuitStore((s) => s.deleteProject);
  const importProject = useCircuitStore((s) => s.importProject);
  const exportProject = useCircuitStore((s) => s.exportProject);
  const [items, setItems] = useState<ProjectMeta[]>([]);
  const [domain, setDomain] = useState<Domain>(doc.domain);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setDomain(doc.domain);
    setItems(loadIndex().sort((a, b) => b.updatedAt - a.updatedAt));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, doc.domain, setOpen]);

  if (!open) return null;

  const refresh = () => setItems(loadIndex().sort((a, b) => b.updatedAt - a.updatedAt));

  const newProject = () => {
    useSimStore.getState().reset();
    createBlank(domain);
    showToast(`已新建${domainMeta(domain).label}空白工程`, 'ok');
    setOpen(false);
  };

  const openItem = (id: string) => {
    if (id === doc.id) {
      setOpen(false);
      return;
    }
    useSimStore.getState().reset();
    if (openProject(id)) {
      showToast('已打开工程', 'ok');
      setOpen(false);
    } else {
      showToast('工程文件缺失或已损坏', 'warn');
      refresh();
    }
  };

  const removeItem = (item: ProjectMeta) => {
    if (!window.confirm(`删除工程「${item.name}」？该操作不可撤销。`)) return;
    useSimStore.getState().reset();
    deleteProject(item.id);
    refresh();
    showToast(`已删除「${item.name}」`, 'info');
  };

  const onImportFile = async (file: File) => {
    const result = importProject(await file.text());
    if (!result.ok) {
      showToast(result.error ?? '导入失败', 'error');
      return;
    }
    useSimStore.getState().reset();
    showToast(`已导入「${result.name}」`, 'ok');
    setOpen(false);
  };

  const onExport = () => {
    const blob = new Blob([exportProject()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.name.replace(/\s+/g, '_') || '工程'}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('工程已导出为 JSON', 'ok');
  };

  return (
    <>
      <div className="ai-scrim" onClick={() => setOpen(false)} />
      <div className="project-modal" role="dialog" aria-label="工程库">
        <div className="ai-head">
          <div>
            <h2 className="ai-title">工程库</h2>
            <div className="ai-sub">本机浏览器自动保存 · 支持 JSON 导入导出</div>
          </div>
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="关闭">
            <X className="icon" />
          </button>
        </div>

        <div className="project-toolbar">
          <PopupSelect
            dense
            className="project-domain-select"
            minPanelWidth={150}
            value={domain}
            options={DOMAINS.map((d) => ({ value: d.id, label: d.label }))}
            onChange={(value) => setDomain(value as Domain)}
            ariaLabel="新建工程仿真域"
          />
          <button className="btn btn--primary btn--sm" onClick={newProject}>
            <Plus className="icon" /> 新建空白工程
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => fileRef.current?.click()}>
            <Upload className="icon" /> 导入 JSON
          </button>
          <button className="btn btn--ghost btn--sm" onClick={onExport}>
            <Download className="icon" /> 导出当前
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void onImportFile(file);
              e.target.value = '';
            }}
          />
        </div>

        <div className="project-scroll">
          <div className="inspect-label">
            <span>最近工程</span>
            <span className="gt-mono">{items.length}</span>
          </div>
          {items.length === 0 && (
            <div className="project-empty">还没有保存的工程。新建空白工程或导入 JSON 开始。</div>
          )}
          {items.map((item) => {
            const current = item.id === doc.id;
            return (
              <div className={`project-item ${current ? 'is-current' : ''}`} key={item.id}>
                <button className="project-item-main" onClick={() => openItem(item.id)} title="打开工程">
                  <span className="project-item-icon">
                    <FolderOpen className="icon" />
                  </span>
                  <span className="project-item-copy">
                    <span className="project-item-name">
                      {item.name || '未命名工程'}
                      {current && <span className="chip chip--accent project-current-chip">当前</span>}
                    </span>
                    <span className="project-item-meta">
                      {domainMeta(item.domain).label} · {formatWhen(item.updatedAt)}
                    </span>
                  </span>
                </button>
                <button
                  className="icon-btn icon-btn--sm"
                  onClick={() => removeItem(item)}
                  title="删除工程"
                  aria-label={`删除 ${item.name}`}
                >
                  <Trash2 className="icon" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
