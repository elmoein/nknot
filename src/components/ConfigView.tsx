import { Check, Copy, Download, Upload } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { parseNknotJson, serializeToNknotJson, serializeToYaml } from '../lib/yaml';
import { triggerFileDownload } from '../lib/storage';
import type { NknotDocument } from '../types/nknot';

interface ConfigViewProps {
  doc: NknotDocument;
  onUpdateMeta: (patch: Partial<Pick<NknotDocument, 'name' | 'description' | 'targetPlatform' | 'api'>>) => void;
  onApplyJsonDocument: (doc: NknotDocument) => void;
  onNotify: (message: string, kind?: 'ok' | 'error') => void;
}

export function ConfigView({
  doc,
  onUpdateMeta,
  onApplyJsonDocument,
  onNotify,
}: ConfigViewProps) {
  const [format, setFormat] = useState<'nknot' | 'yaml'>('nknot');
  const [draftJson, setDraftJson] = useState(() => serializeToNknotJson(doc));
  const [dirty, setDirty] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const liveJson = useMemo(() => serializeToNknotJson(doc), [doc]);
  const liveYaml = useMemo(() => serializeToYaml(doc), [doc]);

  useEffect(() => {
    if (!dirty) {
      setDraftJson(liveJson);
      setParseError(null);
    }
  }, [liveJson, dirty]);

  const activeText = format === 'nknot' ? draftJson : liveYaml;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeText);
      setCopied(true);
      onNotify(`Copied ${format === 'nknot' ? '.nknot JSON' : 'YAML'} to clipboard.`);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      onNotify('Clipboard access was denied by the browser.', 'error');
    }
  };

  const handleApply = () => {
    const res = parseNknotJson(draftJson);
    if (res.error || !res.doc) {
      setParseError(res.error ?? 'Failed to parse .nknot JSON.');
      return;
    }
    setParseError(null);
    setDirty(false);
    onApplyJsonDocument(res.doc);
    onNotify('Applied .nknot JSON changes to the canvas.');
  };

  const handleDownload = () => {
    const safeBase = doc.name.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'topology';
    if (format === 'nknot') {
      triggerFileDownload(`${safeBase}.nknot`, liveJson, 'application/json');
      onNotify(`Downloaded ${safeBase}.nknot`);
    } else {
      triggerFileDownload(`${safeBase}.yaml`, liveYaml, 'application/x-yaml');
      onNotify(`Downloaded ${safeBase}.yaml`);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-slate-950">
      <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
        {/* Heading & Project Settings */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Configuration Files
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Edit and persist your local <code className="text-xs">.nknot</code> JSON config, or export a declarative YAML projection.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setFormat('nknot')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                format === 'nknot'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              .nknot JSON
            </button>
            <button
              type="button"
              onClick={() => setFormat('yaml')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                format === 'yaml'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              YAML
            </button>
          </div>
        </div>

        {/* Topology metadata grid */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
          <div>
            <label
              htmlFor="cfg-name"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              Topology name
            </label>
            <input
              id="cfg-name"
              type="text"
              value={doc.name}
              onChange={(e) => onUpdateMeta({ name: e.target.value })}
              className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
          </div>
          <div>
            <label
              htmlFor="cfg-target"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              Primary build target
            </label>
            <select
              id="cfg-target"
              value={doc.targetPlatform}
              onChange={(e) =>
                onUpdateMeta({
                  targetPlatform: e.target.value as NknotDocument['targetPlatform'],
                })
              }
              className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            >
              <option value="darwin/arm64">darwin/arm64 (macOS Apple Silicon)</option>
              <option value="darwin/amd64">darwin/amd64 (macOS Intel)</option>
              <option value="linux/amd64">linux/amd64</option>
              <option value="linux/arm64">linux/arm64</option>
              <option value="windows/amd64">windows/amd64</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="cfg-api-listen"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              Control API listen
            </label>
            <input
              id="cfg-api-listen"
              type="text"
              value={doc.api.listen}
              onChange={(e) =>
                onUpdateMeta({
                  api: { ...doc.api, listen: e.target.value },
                })
              }
              className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
          </div>
          <div>
            <label
              htmlFor="cfg-api-transport"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              Control transport
            </label>
            <select
              id="cfg-api-transport"
              value={doc.api.transport}
              onChange={(e) =>
                onUpdateMeta({
                  api: { ...doc.api, transport: e.target.value as 'tcp' | 'unix' },
                })
              }
              className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            >
              <option value="tcp">tcp (cross-platform)</option>
              <option value="unix">unix domain socket</option>
            </select>
          </div>
        </div>

        {/* Editor / Viewer Toolbar */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div className="text-xs font-mono text-slate-600 dark:text-slate-400 truncate">
              {doc.name || 'topology'}.{format === 'nknot' ? 'nknot' : 'yaml'}
              {format === 'nknot' && dirty ? ' · unsaved edits' : ''}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {format === 'nknot' && dirty ? (
                <button
                  type="button"
                  onClick={handleApply}
                  className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Apply to Canvas</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download</span>
              </button>
            </div>
          </div>

          {parseError ? (
            <div className="px-4 py-2 text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900">
              {parseError}
            </div>
          ) : null}

          {format === 'nknot' ? (
            <textarea
              value={draftJson}
              onChange={(e) => {
                setDraftJson(e.target.value);
                setDirty(true);
                setParseError(null);
              }}
              spellCheck={false}
              aria-label="Editable .nknot JSON configuration"
              className="w-full h-[460px] p-4 font-mono text-xs leading-6 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none resize-none"
            />
          ) : (
            <pre className="w-full h-[460px] p-4 font-mono text-xs leading-6 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-auto">
              <code>{liveYaml}</code>
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
