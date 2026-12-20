import type { NknotDocument, ThemePreference } from '../types/nknot';
import { wailsOpenNknotFile, wailsSaveNknotFile } from './wailsBridge';
import { parseNknotJson, serializeToNknotJson } from './yaml';

const DRAFT_STORAGE_KEY = 'nknot_topology_draft_v1';
const THEME_STORAGE_KEY = 'nknot_theme';

interface FileSystemWritableFileStreamLike {
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
}

interface FileSystemFileHandleLike {
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<FileSystemWritableFileStreamLike>;
}

declare global {
  interface Window {
    showOpenFilePicker?: (opts?: {
      multiple?: boolean;
      types?: Array<{ description: string; accept: Record<string, string[]> }>;
    }) => Promise<FileSystemFileHandleLike[]>;
    showSaveFilePicker?: (opts?: {
      suggestedName?: string;
      types?: Array<{ description: string; accept: Record<string, string[]> }>;
    }) => Promise<FileSystemFileHandleLike>;
  }
}

let activeFileHandle: FileSystemFileHandleLike | null = null;

export function hasFileSystemAccess(): boolean {
  return typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';
}

export function getActiveFileName(): string | null {
  return activeFileHandle ? activeFileHandle.name : null;
}

export function clearActiveFileHandle(): void {
  activeFileHandle = null;
}

export function loadDraftFromStorage(): NknotDocument | null {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const { doc } = parseNknotJson(raw);
    return doc ?? null;
  } catch {
    return null;
  }
}

export function saveDraftToStorage(doc: NknotDocument): void {
  try {
    localStorage.setItem(DRAFT_STORAGE_KEY, serializeToNknotJson(doc));
  } catch {
    // Ignore storage quota errors in restricted contexts.
  }
}

export function loadThemePreference(): ThemePreference {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
    return 'system';
  } catch {
    return 'system';
  }
}

export function saveThemePreference(pref: ThemePreference): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch {
    // Ignore storage errors.
  }
}

export function triggerFileDownload(filename: string, content: string, mimeType = 'application/json') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function triggerBlobDownload(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function saveNknotToDisk(
  doc: NknotDocument,
  saveAs = false
): Promise<{ filename: string; method: 'wails' | 'fs-api' | 'download'; cancelled?: boolean }> {
  const payload = serializeToNknotJson(doc);
  const safeBase = doc.name.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'topology';
  const suggestedName = safeBase.endsWith('.nknot') ? safeBase : `${safeBase}.nknot`;

  const wailsRes = await wailsSaveNknotFile(suggestedName, payload);
  if (wailsRes.handled) {
    return {
      filename: wailsRes.filename || suggestedName,
      method: 'wails',
      cancelled: wailsRes.cancelled,
    };
  }

  if (typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function') {
    try {
      let handle = saveAs ? null : activeFileHandle;
      if (!handle) {
        handle = await window.showSaveFilePicker({
          suggestedName,
          types: [
            {
              description: 'Nknot Topology Config (.nknot JSON)',
              accept: { 'application/json': ['.nknot', '.json'] },
            },
          ],
        });
      }
      const writable = await handle.createWritable();
      await writable.write(payload);
      await writable.close();
      activeFileHandle = handle;
      return { filename: handle.name, method: 'fs-api' };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { filename: suggestedName, method: 'fs-api', cancelled: true };
      }
      // Fall back to standard download if File System Access is blocked inside iframe.
    }
  }

  triggerFileDownload(suggestedName, payload, 'application/json');
  return { filename: suggestedName, method: 'download' };
}

export async function openNknotFromDisk(): Promise<{
  doc?: NknotDocument;
  filename?: string;
  error?: string;
  cancelled?: boolean;
}> {
  const wailsPayload = await wailsOpenNknotFile();
  if (wailsPayload) {
    if (wailsPayload.cancelled) return { cancelled: true };
    const parsed = parseNknotJson(wailsPayload.content);
    if (parsed.error) return { error: parsed.error };
    return { doc: parsed.doc, filename: wailsPayload.filename };
  }

  if (typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function') {
    try {
      const [handle] = await window.showOpenFilePicker({
        multiple: false,
        types: [
          {
            description: 'Nknot Topology Config (.nknot JSON)',
            accept: { 'application/json': ['.nknot', '.json'] },
          },
        ],
      });
      const file = await handle.getFile();
      const text = await file.text();
      const parsed = parseNknotJson(text);
      if (parsed.error) return { error: parsed.error };
      activeFileHandle = handle;
      return { doc: parsed.doc, filename: file.name };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { cancelled: true };
      }
      // Fall through to input file picker if blocked inside iframe.
    }
  }

  return { cancelled: false, error: 'FALLBACK_INPUT' };
}
