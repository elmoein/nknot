import type { ThemePreference } from '../types/nknot';
import { wailsExportChainYaml, wailsImportChainYaml } from './wailsBridge';

const THEME_STORAGE_KEY = 'nknot_theme';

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

export function triggerFileDownload(filename: string, content: string, mimeType = 'application/x-yaml') {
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

export async function exportChainYamlToDisk(
  chainId: string,
  yamlContent: string
): Promise<{ filename: string; method: 'wails' | 'download'; cancelled?: boolean }> {
  const safeBase = chainId.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'chain';
  const suggestedName = `${safeBase}.chain.yaml`;

  const wailsRes = await wailsExportChainYaml(suggestedName, yamlContent);
  if (wailsRes.handled) {
    return {
      filename: wailsRes.filename || suggestedName,
      method: 'wails',
      cancelled: wailsRes.cancelled,
    };
  }

  triggerFileDownload(suggestedName, yamlContent, 'application/x-yaml');
  return { filename: suggestedName, method: 'download' };
}

export async function openChainYamlFromDisk(): Promise<{
  content?: string;
  filename?: string;
  cancelled?: boolean;
  fallbackInput?: boolean;
}> {
  const wailsPayload = await wailsImportChainYaml();
  if (wailsPayload) {
    if (wailsPayload.cancelled) return { cancelled: true };
    return { content: wailsPayload.content, filename: wailsPayload.filename };
  }
  return { fallbackInput: true };
}
