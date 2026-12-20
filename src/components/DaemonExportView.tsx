import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { generateGoDaemonBundle } from '../lib/goGenerator';
import type { NknotDocument } from '../types/nknot';

interface DaemonExportViewProps {
  doc: NknotDocument;
  onExportBundle: () => void;
  isExporting: boolean;
  onNotify: (message: string, kind?: 'ok' | 'error') => void;
}

export function DaemonExportView({
  doc,
  onExportBundle,
  isExporting,
  onNotify,
}: DaemonExportViewProps) {
  const files = useMemo(() => generateGoDaemonBundle(doc), [doc]);
  const [selectedPath, setSelectedPath] = useState<string>('Makefile');
  const [copied, setCopied] = useState(false);

  const selectedFile = files.find((f) => f.path === selectedPath) ?? files[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopied(true);
      onNotify(`Copied ${selectedFile.path}`);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      onNotify('Clipboard access was denied by the browser.', 'error');
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-slate-50 dark:bg-slate-950">
      {/* Header Bar */}
      <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Exportable Go Daemon (nknotd)
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Cross-platform pure-Go core · {files.length} generated files · Target: {doc.targetPlatform} · Android gomobile ready
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden lg:block px-3 py-1.5 bg-slate-100 dark:bg-slate-800 rounded-md font-mono text-xs text-slate-700 dark:text-slate-300">
            make build-{doc.targetPlatform.replace('/', '-')}
          </div>
          <button
            type="button"
            onClick={onExportBundle}
            disabled={isExporting}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isExporting ? 'Building ZIP...' : 'Download .zip Bundle'}</span>
          </button>
        </div>
      </div>

      {/* Split Explorer + Code Viewer */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <aside className="w-72 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-y-auto p-3 space-y-0.5">
          {files.map((file) => {
            const active = file.path === selectedFile.path;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`w-full text-left px-3 py-2 rounded-md flex items-center gap-2 text-xs font-mono transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
                <span className="truncate">{file.path}</span>
              </button>
            );
          })}
        </aside>

        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 shrink-0">
            <div className="min-w-0">
              <div className="text-xs font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                {selectedFile.path}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {selectedFile.summary}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copied ? 'Copied' : 'Copy file'}</span>
            </button>
          </div>

          <div className="flex-1 overflow-auto bg-slate-50 dark:bg-slate-950 p-5">
            <pre className="font-mono text-xs leading-6 text-slate-800 dark:text-slate-200 whitespace-pre">
              <code>{selectedFile.content}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
