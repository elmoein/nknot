import { Check, Copy, Download, QrCode, X } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useMemo, useState } from 'react';
import { exportHubShareUri } from '../lib/shareUri';
import { triggerFileDownload } from '../lib/storage';
import type { HubNode } from '../types/nknot';

interface ShareHubModalProps {
  hub: HubNode | null;
  onClose: () => void;
  onNotify: (message: string, kind?: 'ok' | 'error') => void;
}

export function ShareHubModal({ hub, onClose, onNotify }: ShareHubModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrError, setQrError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const share = useMemo(() => (hub ? exportHubShareUri(hub) : null), [hub]);

  useEffect(() => {
    let active = true;
    setQrDataUrl('');
    setQrError(null);
    setCopied(false);

    if (!share || !share.supported || !share.value) {
      return;
    }

    QRCode.toDataURL(share.value, {
      width: 260,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) {
          setQrError('Payload is too large to encode in a single QR code. Copy the text directly.');
        }
      });

    return () => {
      active = false;
    };
  }, [share]);

  if (!hub || !share) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(share.value);
      setCopied(true);
      onNotify(`Copied ${share.formatLabel} for ${hub.id}.`);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      onNotify('Clipboard access was denied by the browser.', 'error');
    }
  };

  const handleDownloadConf = () => {
    if (!share.filename) return;
    triggerFileDownload(share.filename, share.value, 'text/plain;charset=utf-8');
    onNotify(`Downloaded ${share.filename}`);
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `${hub.id}-qr.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onNotify(`Downloaded ${hub.id}-qr.png`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-hub-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs text-slate-500 dark:text-slate-400">{share.formatLabel}</div>
            <h2
              id="share-hub-title"
              className="mt-0.5 text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
            >
              Share {hub.label}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {!share.supported ? (
            <p className="text-sm text-slate-600 dark:text-slate-400">{share.reason}</p>
          ) : (
            <>
              <div className="flex flex-col items-center justify-center py-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`QR code for ${hub.label}`}
                    className="w-56 h-56 rounded-md bg-white p-1"
                  />
                ) : qrError ? (
                  <div className="px-6 py-8 text-center text-xs text-amber-700 dark:text-amber-400 max-w-xs">
                    {qrError}
                  </div>
                ) : (
                  <div className="w-56 h-56 flex items-center justify-center text-xs text-slate-400 gap-2">
                    <QrCode className="w-4 h-4" aria-hidden="true" />
                    <span>Generating QR code...</span>
                  </div>
                )}
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                  Scan with v2rayN, v2rayNG, Shadowrocket, or WireGuard.
                </p>
              </div>

              <div>
                <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  {share.isWireGuardConf ? 'WireGuard configuration' : 'Share URI'}
                </div>
                <textarea
                  readOnly
                  value={share.value}
                  rows={share.isWireGuardConf ? 7 : 3}
                  aria-label="Share configuration text"
                  onFocus={(e) => e.currentTarget.select()}
                  className="w-full p-2.5 font-mono text-xs leading-5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-800 dark:text-slate-200 resize-none focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                />
              </div>
            </>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {share.supported && qrDataUrl ? (
              <button
                type="button"
                onClick={handleDownloadQr}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>QR PNG</span>
              </button>
            ) : null}
            {share.supported && share.isWireGuardConf ? (
              <button
                type="button"
                onClick={handleDownloadConf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>.conf</span>
              </button>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md cursor-pointer"
            >
              Close
            </button>
            {share.supported ? (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md cursor-pointer whitespace-nowrap"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copied ? 'Copied' : share.isWireGuardConf ? 'Copy .conf' : 'Copy URI'}</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
