import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { blankDoc } from '../src/examples';
import {
  deleteDoc,
  loadDocById,
  loadIndex,
  loadLastDoc,
  markLastDoc,
  normalizeImportedDoc,
  saveDocNow,
} from '../src/lib/storage';
import { useCircuitStore } from '../src/store/useCircuitStore';

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.has(key) ? (this.data.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  clear(): void {
    this.data.clear();
  }
}

describe('工程管理 · 存储与导入导出', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { localStorage: new MemoryStorage() });
  });

  it('saveDocNow 写入索引、文档与上次工程指针', () => {
    const doc = blankDoc('digital');
    saveDocNow(doc);

    expect(loadIndex().some((p) => p.id === doc.id)).toBe(true);
    expect(loadDocById(doc.id)?.name).toBe(doc.name);
    expect(loadLastDoc('digital')?.id).toBe(doc.id);

    const other = blankDoc('digital');
    saveDocNow(other);
    expect(loadLastDoc('digital')?.id).toBe(other.id);
    markLastDoc(doc);
    expect(loadLastDoc('digital')?.id).toBe(doc.id);

    deleteDoc(doc.id);
    expect(loadDocById(doc.id)).toBeNull();
    expect(loadIndex().some((p) => p.id === doc.id)).toBe(false);
  });

  it('normalizeImportedDoc 生成新 ID 并拒绝无效 JSON 结构', () => {
    const doc = blankDoc('analog');
    const normalized = normalizeImportedDoc({ ...doc, id: 'original', name: '  导入电路  ' });
    expect(normalized).not.toBeNull();
    expect(normalized?.id).not.toBe('original');
    expect(normalized?.name).toBe('导入电路');
    expect(normalized?.viewport).toEqual(doc.viewport);

    expect(normalizeImportedDoc({ ...doc, domain: 'unknown' })).toBeNull();
    expect(normalizeImportedDoc({ name: '缺少数组' })).toBeNull();
    expect(normalizeImportedDoc(null)).toBeNull();
  });

  it('store 导入、打开与删除工程形成闭环', () => {
    const source = blankDoc('analog');
    const result = useCircuitStore.getState().importProject(JSON.stringify(source));

    expect(result.ok).toBe(true);
    expect(result.id).toBeTruthy();
    expect(result.id).not.toBe(source.id);
    expect(useCircuitStore.getState().doc.id).toBe(result.id);
    expect(useCircuitStore.getState().doc.domain).toBe('analog');
    expect(loadDocById(result.id as string)?.id).toBe(result.id);

    expect(useCircuitStore.getState().openProject(result.id as string)).toBe(true);
    expect(useCircuitStore.getState().doc.id).toBe(result.id);
    expect(useCircuitStore.getState().openProject('missing_doc')).toBe(false);

    const exported = JSON.parse(useCircuitStore.getState().exportProject());
    expect(exported.schemaVersion).toBe(2);
    expect(exported.id).toBe(result.id);

    useCircuitStore.getState().deleteProject(result.id as string);
    expect(loadDocById(result.id as string)).toBeNull();
    expect(useCircuitStore.getState().doc.id).not.toBe(result.id);
  });

  it('导入失败时返回中文错误且不改变当前工程', () => {
    const before = useCircuitStore.getState().doc.id;
    const result = useCircuitStore.getState().importProject('{"components":[]}');
    expect(result.ok).toBe(false);
    expect(result.error).toContain('JSON');
    expect(useCircuitStore.getState().doc.id).toBe(before);
  });

  it('hub 最近工程读取本机索引并支持导入跳转', () => {
    const html = readFileSync(new URL('../public/hub.html', import.meta.url), 'utf8');
    expect(html).toContain('ecs.projects.v2');
    expect(html).toContain('ecs.v2.doc.');
    expect(html).toContain('id="import-project"');
    expect(html).toContain('&project=');
  });
});
