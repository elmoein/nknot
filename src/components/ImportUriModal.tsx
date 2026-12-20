import { AlertCircle, ClipboardPaste, FileUp, Plus, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { PROTOCOL_MAP } from '../lib/protocols';
import { parseImportText, type ParsedHubDraft } from '../lib/shareUri';
import { wailsOpenTextFile } from '../lib/wailsBridge';

interface ImportUriModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (items: ParsedHubDraft[]) => void;
  onNotify: (message: string, kind?: 'ok' | 'error') => void;
}

export function ImportUriModal({ open, onClose, onImport, onNotify }: ImportUriModalProps) {
  const [text, setText] = useState('');
  const [draggingFile, setDraggingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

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
      onNotify('Clipboard permission denied. Paste manually or load a .conf file.', 'error');
    }
  };

  const handleLoadFile = async () => {
    const native = await wailsOpenTextFile('Import WireGuard .conf or URI List', '*.conf;*.wg;*.txt');
    if (native) {
      if (native.cancelled) return;
      setText(native.content);
      onNotify(`Loaded ${native.filename}`);
      return;
    }
    fileInputRef.current?.click();
  };

  const handleBrowserFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const content = await file.text();
    setText(content);
    onNotify(`Loaded ${file.name}`);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      const content = await file.text();
      setText(content);
      onNotify(`Loaded ${file.name}`);
      return;
    }
    const droppedText = e.dataTransfer.getData('text/plain');
    if (droppedText) {
      setText(droppedText);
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
      <input
        ref={fileInputRef}
        type="file"
        accept=".conf,.wg,.txt,text/plain"
        className="hidden"
        onChange={(e) => {
          void handleBrowserFile(e);
        }}
      />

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
              Import Hub URIs or WireGuard .conf
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Supports vless://, vmess://, trojan://, ss://, socks://, http://, wireguard://, Base64 subscriptions, and WireGuard .conf files.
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="import-uri-textarea"
              className="text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Paste URIs / WireGuard .conf, or drop a .conf file below
            </label>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  void handleLoadFile();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md whitespace-nowrap cursor-pointer"
              >
                <FileUp className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Load .conf file</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void handlePasteClipboard();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-md whitespace-nowrap cursor-pointer"
              >
                <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Paste clipboard</span>
              </button>
            </div>
          </div>

          <textarea
            id="import-uri-textarea"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onDragOver={(e) => {
              e.preventDefault();
              setDraggingFile(true);
            }}
            onDragLeave={() => setDraggingFile(false)}
            onDrop={(e) => {
              void handleDrop(e);
            }}
            placeholder={`[Interface]\nPrivateKey = YOUR_PRIVATE_KEY\nAddress = 10.0.0.2/32\nDNS = 1.1.1.1\n\n[Peer]\nPublicKey = SERVER_PUBLIC_KEY\nEndpoint = vpn.example.com:51820\nAllowedIPs = 0.0.0.0/0, ::/0\n\n— or paste vless://, vmess://, trojan://, ss://, wireguard:// URIs —`}
            spellCheck={false}
            rows={8}
            className={`w-full p-3 font-mono text-xs leading-5 bg-slate-50 dark:bg-slate-950 border rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 resize-y transition-colors ${
              draggingFile
                ? 'border-blue-500 ring-2 ring-blue-500/30'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          />

          {result.decodedSubscription ? (
            <div className="text-xs text-blue-700 dark:text-blue-400">
              Decoded Base64 subscription payload automatically.
            </div>
          ) : null}

          {result.items.length > 0 ? (
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Ready to add to ~/.nknot/hubs/ ({result.items.length}{' '}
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
                <span>Could not parse {result.errors.length} item(s)</span>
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
