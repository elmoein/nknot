import { AlertCircle, ClipboardPaste, Plus, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { PROTOCOL_MAP } from '../lib/protocols';
import { parseImportText, type ParsedHubDraft } from '../lib/shareUri';

interface ImportUriModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (items: ParsedHubDraft[]) => void;
  onNotify: (message: string, kind?: 'ok' | 'error') => void;
}

export function ImportUriModal({ open, onClose, onImport, onNotify }: ImportUriModalProps) {
  const [text, setText] = useState('');

  const result = useMemo(() => parseImportText(text), [text]);

  if (!open) return null;

  const handlePasteClipboard = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        onNotify('Clipboard is empty.', 'error');
        return;
      }
      setText(clip);
    } catch {
      onNotify('Clipboard permission denied. Paste manually into the text area.', 'error');
    }
  };

  const handleSubmit = () => {
    if (result.items.length === 0) return;
    onImport(result.items);
    setText('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-uri-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2
              id="import-uri-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Import Share URIs or WireGuard Config
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Supports vless://, vmess://, trojan://, ss://, socks://, http://, Base64 subscriptions, and WireGuard .conf text.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="import-uri-textarea"
              className="text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Paste one URI per line, a Base64 subscription, or a WireGuard .conf block
            </label>
            <button
              type="button"
              onClick={handlePasteClipboard}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Paste clipboard</span>
            </button>
          </div>

          <textarea
            id="import-uri-textarea"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={`vless://uuid@example.com:443?security=reality&type=tcp&sni=www.cloudflare.com&pbk=KEY#My-VLESS\nvmess://eyJ2IjoiMiIsInBzIjoiTm9kZSIsImFkZCI6ImV4YW1wbGUuY29tIiwicG9ydCI6IjQ0MyJ9\nss://YWVzLTI1Ni1nY206cGFzcw@1.2.3.4:8388#My-SS`}
            spellCheck={false}
            rows={7}
            className="w-full p-3 font-mono text-xs leading-5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 resize-y"
          />

          {result.decodedSubscription ? (
            <div className="text-xs text-blue-700 dark:text-blue-400">
              Decoded Base64 subscription payload automatically.
            </div>
          ) : null}

          {result.items.length > 0 ? (
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Ready to add ({result.items.length}{' '}
                {result.items.length === 1 ? 'Hub' : 'Hubs'})
              </div>
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 max-h-48 overflow-y-auto">
                {result.items.map((item, idx) => (
                  <div
                    key={`${item.type}-${idx}`}
                    className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {item.label}
                      </div>
                      <div className="font-mono text-slate-500 dark:text-slate-400 truncate">
                        {PROTOCOL_MAP[item.type].shortName} · {item.summary}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {result.errors.length > 0 ? (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-red-700 dark:text-red-400 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Could not parse {result.errors.length} line(s)</span>
              </div>
              <div className="border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 rounded-lg divide-y divide-red-100 dark:divide-red-900/50 max-h-36 overflow-y-auto">
                {result.errors.map((err, idx) => (
                  <div key={idx} className="px-3 py-2 text-xs">
                    <div className="font-mono text-red-800 dark:text-red-300 truncate">
                      {err.line}
                    </div>
                    <div className="text-red-600 dark:text-red-400 mt-0.5">{err.message}</div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={result.items.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-45 rounded-md cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              Add {result.items.length > 0 ? result.items.length : ''} Hub
              {result.items.length === 1 ? '' : 's'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
