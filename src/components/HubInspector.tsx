import { Activity, Copy, Plus, QrCode, Route, Share2, Trash2, X } from 'lucide-react';
import { PROTOCOL_MAP } from '../lib/protocols';
import { SHAREABLE_HUB_TYPES } from '../lib/shareUri';
import { STUBBED_PROTOCOLS, computeHubLayers, isValidHostPort } from '../lib/validator';
import type { WailsHubStats } from '../lib/wailsBridge';
import type {
  DirectConfig,
  ForwarderConfig,
  HttpConfig,
  HubNode,
  HubProbeResult,
  HubProtocolConfig,
  RouterConfig,
  RouterRule,
  ShadowsocksConfig,
  Socks5Config,
  SshConfig,
  TrojanConfig,
  VlessConfig,
  VmessConfig,
  WireGuardConfig,
} from '../types/nknot';

interface HubInspectorProps {
  hub: HubNode | null;
  allHubs: HubNode[];
  onClose: () => void;
  onUpdateHub: (id: string, patch: Partial<HubNode>) => void;
  onRenameHub: (oldId: string, newId: string) => { error?: string };
  onUpdateConfig: (id: string, nextConfig: HubProtocolConfig) => void;
  onDuplicateHub: (id: string) => void;
  onDeleteHub: (id: string) => void;
  onTraceFrom: (id: string) => void;
  onCopyShareUri: (id: string) => void;
  onOpenShareQr: (id: string) => void;
  health?: HubProbeResult;
  stats?: WailsHubStats;
  onProbeHub: (id: string) => void;
}

const inputCls =
  'w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600';

const monoInputCls = `${inputCls} font-mono`;

const labelCls = 'block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1';

export function HubInspector({
  hub,
  allHubs,
  onClose,
  onUpdateHub,
  onRenameHub,
  onUpdateConfig,
  onDuplicateHub,
  onDeleteHub,
  onTraceFrom,
  onCopyShareUri,
  onOpenShareQr,
  health,
  stats,
  onProbeHub,
}: HubInspectorProps) {
  if (!hub) {
    return null;
  }

  const meta = PROTOCOL_MAP[hub.type];
  const otherHubs = allHubs.filter((h) => h.id !== hub.id);
  const layerInfo = computeHubLayers(allHubs).get(hub.id);
  const isStubbedEngine = STUBBED_PROTOCOLS.has(hub.type);
  const listenInvalid = hub.listen.trim().length > 0 && !isValidHostPort(hub.listen);
  const listenConflict =
    hub.listen.trim().length > 0 &&
    allHubs.some((h) => h.id !== hub.id && h.listen.trim() === hub.listen.trim());

  return (
    <aside
      aria-label="Hub inspector"
      className="w-80 shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-full overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs text-slate-500 dark:text-slate-400">{meta.name} Hub</div>
          <h2 className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            {hub.label}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {/* Live Health & Working Status */}
        <section className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  health?.status === 'ok'
                    ? 'bg-emerald-500'
                    : health?.status === 'fail'
                      ? 'bg-red-500'
                      : health?.status === 'testing'
                        ? 'bg-blue-500 animate-pulse'
                        : health?.status === 'warn'
                          ? 'bg-amber-500'
                          : 'bg-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {health?.status === 'ok'
                  ? `Working · ${health.latencyMs > 0 ? `${health.latencyMs} ms` : '<1 ms'}`
                  : health?.status === 'fail'
                    ? 'Not working'
                    : health?.status === 'testing'
                      ? 'Testing…'
                      : health?.status === 'warn'
                        ? 'Unverified / Warning'
                        : 'Not tested'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onProbeHub(hub.id)}
              disabled={health?.status === 'testing'}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 disabled:opacity-50 rounded cursor-pointer whitespace-nowrap shrink-0"
            >
              <Activity className="w-3 h-3" aria-hidden="true" />
              <span>Test Hub</span>
            </button>
          </div>
          {health?.message ? (
            <p
              className={`text-[11px] font-mono break-words ${
                health.status === 'fail'
                  ? 'text-red-600 dark:text-red-400'
                  : health.status === 'warn'
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {health.message}
            </p>
          ) : null}
          {stats ? (
            <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              <span>↓ {stats.bytesIn} B</span>
              <span>↑ {stats.bytesOut} B</span>
              <span>{stats.activeConns} conns</span>
            </div>
          ) : null}
          {isStubbedEngine ? (
            <p className="pt-1.5 border-t border-slate-200 dark:border-slate-800 text-[11px] text-amber-700 dark:text-amber-400">
              {hub.type === 'wireguard'
                ? 'Engine notice: wireguard-go netstack is not linked in this build yet, so this Hub fails closed instead of leaking plaintext traffic.'
                : `Engine notice: ${meta.shortName} Go engine (sing-box / xray-core) is not linked in this build yet, so this Hub fails closed instead of leaking plaintext traffic.`}
            </p>
          ) : null}
        </section>

        {/* Identity & Inbound Listener */}
        <section className="space-y-3">
          <div>
            <label htmlFor="hub-id-input" className={labelCls}>
              Hub ID
            </label>
            <input
              id="hub-id-input"
              type="text"
              defaultValue={hub.id}
              key={hub.id}
              onBlur={(e) => {
                const next = e.target.value.trim();
                if (next && next !== hub.id) {
                  const res = onRenameHub(hub.id, next);
                  if (res.error) e.target.value = hub.id;
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  (e.target as HTMLInputElement).blur();
                }
              }}
              className={monoInputCls}
            />
          </div>

          <div>
            <label htmlFor="hub-label-input" className={labelCls}>
              Display label
            </label>
            <input
              id="hub-label-input"
              type="text"
              value={hub.label}
              onChange={(e) => onUpdateHub(hub.id, { label: e.target.value })}
              className={inputCls}
            />
          </div>

          <div>
            <label htmlFor="hub-listen-input" className={labelCls}>
              Local access port (optional)
            </label>
            <input
              id="hub-listen-input"
              type="text"
              value={hub.listen}
              onChange={(e) => onUpdateHub(hub.id, { listen: e.target.value })}
              placeholder="e.g. 127.0.0.1:1084"
              className={`${monoInputCls} ${
                listenInvalid || listenConflict
                  ? 'border-red-500 focus:border-red-500 focus:ring-red-500/30'
                  : ''
              }`}
            />
            {listenInvalid ? (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                Use host:port format (port 1–65535).
              </p>
            ) : listenConflict ? (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                Another Hub already binds this address.
              </p>
            ) : hub.listen.trim() ? (
              <div className="mt-1.5 space-y-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Gives local apps <span className="font-medium text-slate-700 dark:text-slate-200">{hub.label}</span> (L{layerInfo?.layer ?? 1}) access via SOCKS5 or HTTP proxy.
                </p>
                <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <code className="text-[11px] font-mono text-blue-700 dark:text-blue-400 truncate">
                    socks5h://{hub.listen.trim().replace(/^0\.0\.0\.0:/, '127.0.0.1:')}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      navigator.clipboard?.writeText(
                        `socks5h://${hub.listen.trim().replace(/^0\.0\.0\.0:/, '127.0.0.1:')}`
                      )
                    }
                    className="text-[10px] font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer shrink-0"
                  >
                    Copy
                  </button>
                </div>
              </div>
            ) : (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Set a local port (e.g. <code className="font-mono">127.0.0.1:1084</code>) to expose this exact layer as a local SOCKS5 &amp; HTTP proxy.
              </p>
            )}
          </div>

          <div className="p-2.5 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Layer</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                L{layerInfo?.layer ?? 1}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Previous layer (underlay)</span>
              <span className="font-mono text-slate-800 dark:text-slate-200 truncate">
                {layerInfo && layerInfo.providers.length > 0
                  ? layerInfo.providers.join(', ')
                  : 'Host network'}
              </span>
            </div>
          </div>

          {hub.type !== 'router' ? (
            <div>
              <label htmlFor="hub-next-select" className={labelCls}>
                Provides connection to (next layer)
              </label>
              <select
                id="hub-next-select"
                value={hub.next}
                onChange={(e) => onUpdateHub(hub.id, { next: e.target.value })}
                className={inputCls}
              >
                <option value="">None (top layer)</option>
                {otherHubs.map((target) => (
                  <option key={target.id} value={target.id}>
                    {target.id} ({PROTOCOL_MAP[target.type].shortName})
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </section>

        {/* Protocol Configuration */}
        <section className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {meta.name} settings
          </h3>
          {renderProtocolForm(hub, otherHubs, (nextCfg) => onUpdateConfig(hub.id, nextCfg))}
        </section>

        {/* Share URI & QR Export */}
        {SHAREABLE_HUB_TYPES.has(hub.type) ? (
          <section className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Share &amp; Export
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {hub.type === 'wireguard'
                ? 'Copy as WireGuard .conf or show a scannable QR code.'
                : 'Compatible with v2rayN, v2rayNG, and Shadowrocket.'}
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => onCopyShareUri(hub.id)}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
              >
                <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{hub.type === 'wireguard' ? 'Copy .conf' : 'Copy URI'}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenShareQr(hub.id)}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-900 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-md cursor-pointer whitespace-nowrap"
              >
                <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                <span>QR Code</span>
              </button>
            </div>
          </section>
        ) : null}
      </div>

      {/* Footer Actions */}
      <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950/60">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onTraceFrom(hub.id)}
            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md cursor-pointer"
            title="Trace route from this Hub"
          >
            <Route className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Trace</span>
          </button>
          <button
            type="button"
            onClick={() => onDuplicateHub(hub.id)}
            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md cursor-pointer"
            title="Duplicate Hub"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clone</span>
          </button>
        </div>
        <button
          type="button"
          onClick={() => onDeleteHub(hub.id)}
          className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-md cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Delete</span>
        </button>
      </div>
    </aside>
  );
}

function renderProtocolForm(
  hub: HubNode,
  otherHubs: HubNode[],
  update: (cfg: HubProtocolConfig) => void
) {
  switch (hub.type) {
    case 'vless': {
      const c = hub.config as VlessConfig;
      return (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className={labelCls}>Server</label>
              <input
                className={monoInputCls}
                value={c.server}
                onChange={(e) => update({ ...c, server: e.target.value })}
              />
            </div>
            <div>
              <label className={labelCls}>Port</label>
              <input
                type="number"
                className={monoInputCls}
                value={c.port}
                onChange={(e) => update({ ...c, port: Number(e.target.value) || 443 })}
              />
            </div>
          </div>
          <div>
            <label className={labelCls}>UUID</label>
            <input
              className={monoInputCls}
              value={c.uuid}
              onChange={(e) => update({ ...c, uuid: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Security</label>
              <select
                className={inputCls}
                value={c.security}
                onChange={(e) =>
                  update({ ...c, security: e.target.value as VlessConfig['security'] })
                }
              >
                <option value="reality">Reality</option>
                <option value="tls">TLS</option>
                <option value="none">None</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Transport</label>
              <select
                className={inputCls}
                value={c.transport}
                onChange={(e) =>
                  update({ ...c, transport: e.target.value as VlessConfig['transport'] })
                }
              >
                <option value="tcp">TCP</option>
                <option value="ws">WebSocket</option>
                <option value="grpc">gRPC</option>
                <option value="xhttp">xHTTP</option>
              </select>
            </div>
          </div>
          <div>
            <label className={labelCls}>Flow</label>
            <select
              className={inputCls}
              value={c.flow}
              onChange={(e) => update({ ...c, flow: e.target.value as VlessConfig['flow'] })}
            >
              <option value="">None</option>
              <option value="xtls-rprx-vision">xtls-rprx-vision</option>
              <option value="xtls-rprx-vision-udp443">xtls-rprx-vision-udp443</option>
            </select>
          </div>
          {c.security !== 'none' ? (
            <div>
              <label className={labelCls}>SNI</label>
              <input
                className={monoInputCls}
                value={c.sni}
                onChange={(e) => update({ ...c, sni: e.target.value })}
              />
            </div>
          ) : null}
          {c.security === 'reality' ? (
            <>
              <div>
                <label className={labelCls}>Reality public key</label>
                <input
                  className={monoInputCls}
                  value={c.publicKey}
                  onChange={(e) => update({ ...c, publicKey: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={labelCls}>Short ID</label>
                  <input
                    className={monoInputCls}
                    value={c.shortId}
                    onChange={(e) => update({ ...c, shortId: e.target.value })}
                  />
                </div>
                <div>
                  <label className={labelCls}>Fingerprint</label>
                  <select
                    className={inputCls}
                    value={c.fingerprint}
                    onChange={(e) =>
                      update({ ...c, fingerprint: e.target.value as VlessConfig['fingerprint'] })
                    }
                  >
                    <option value="chrome">Chrome</option>
                    <option value="firefox">Firefox</option>
                    <option value="safari">Safari</option>
                    <option value="randomized">Randomized</option>
                  </select>
                </div>
              </div>
            </>
          ) : null}
          {c.transport === 'ws' || c.transport === 'xhttp' ? (
            <div>
              <label className={labelCls}>HTTP path</label>
              <input
                className={monoInputCls}
                value={c.path}
                onChange={(e) => update({ ...c, path: e.target.value })}
              />
            </div>
          ) : null}
          {c.transport === 'grpc' ? (
            <div>
              <label className={labelCls}>gRPC service name</label>
              <input
                className={monoInputCls}
                value={c.serviceName}
                onChange={(e) => update({ ...c, serviceName: e.target.value })}
              />
            </div>
          ) : null}
        </>
      );
    }

    case 'vmess': {
      const c = hub.config as VmessConfig;
      return (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className={labelCls}>Server</label>
              <input
                className={monoInputCls}
                value={c.server}
                onChange={(e) => update({ ...c, server: e.target.value })}
              />
            </div>
            <div>
              <label className={labelCls}>Port</label>
              <input
                type="number"
                className={monoInputCls}
                value={c.port}
                onChange={(e) => update({ ...c, port: Number(e.target.value) || 443 })}
              />
            </div>
          </div>
          <div>
            <label className={labelCls}>UUID</label>
            <input
              className={monoInputCls}
              value={c.uuid}
              onChange={(e) => update({ ...c, uuid: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Cipher</label>
              <select
                className={inputCls}
                value={c.cipher}
                onChange={(e) => update({ ...c, cipher: e.target.value as VmessConfig['cipher'] })}
              >
                <option value="auto">auto</option>
                <option value="aes-128-gcm">aes-128-gcm</option>
                <option value="chacha20-poly1305">chacha20-poly1305</option>
                <option value="zero">zero</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Alter ID</label>
              <input
                type="number"
                min={0}
                className={monoInputCls}
                value={c.alterId}
                onChange={(e) => update({ ...c, alterId: Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Security</label>
              <select
                className={inputCls}
                value={c.security}
                onChange={(e) =>
                  update({ ...c, security: e.target.value as VmessConfig['security'] })
                }
              >
                <option value="tls">TLS</option>
                <option value="none">None</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Transport</label>
              <select
                className={inputCls}
                value={c.transport}
                onChange={(e) =>
                  update({ ...c, transport: e.target.value as VmessConfig['transport'] })
                }
              >
                <option value="tcp">TCP</option>
                <option value="ws">WebSocket</option>
                <option value="grpc">gRPC</option>
              </select>
            </div>
          </div>
          {c.security === 'tls' ? (
            <div>
              <label className={labelCls}>SNI</label>
              <input
                className={monoInputCls}
                value={c.sni}
                onChange={(e) => update({ ...c, sni: e.target.value })}
              />
            </div>
          ) : null}
          {c.transport === 'ws' ? (
            <div>
              <label className={labelCls}>WebSocket path</label>
              <input
                className={monoInputCls}
                value={c.path}
                onChange={(e) => update({ ...c, path: e.target.value })}
              />
            </div>
          ) : null}
          {c.transport === 'grpc' ? (
            <div>
              <label className={labelCls}>Service name</label>
              <input
                className={monoInputCls}
                value={c.serviceName}
                onChange={(e) => update({ ...c, serviceName: e.target.value })}
              />
            </div>
          ) : null}
        </>
      );
    }

    case 'shadowsocks': {
      const c = hub.config as ShadowsocksConfig;
      return (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className={labelCls}>Server</label>
              <input
                className={monoInputCls}
                value={c.server}
                onChange={(e) => update({ ...c, server: e.target.value })}
              />
            </div>
            <div>
              <label className={labelCls}>Port</label>
              <input
                type="number"
                className={monoInputCls}
                value={c.port}
                onChange={(e) => update({ ...c, port: Number(e.target.value) || 8388 })}
              />
            </div>
          </div>
          <div>
            <label className={labelCls}>Method</label>
            <select
              className={monoInputCls}
              value={c.method}
              onChange={(e) =>
                update({ ...c, method: e.target.value as ShadowsocksConfig['method'] })
              }
            >
              <option value="2022-blake3-aes-128-gcm">2022-blake3-aes-128-gcm</option>
              <option value="2022-blake3-aes-256-gcm">2022-blake3-aes-256-gcm</option>
              <option value="2022-blake3-chacha20-poly1305">2022-blake3-chacha20-poly1305</option>
              <option value="aes-256-gcm">aes-256-gcm</option>
              <option value="aes-128-gcm">aes-128-gcm</option>
              <option value="chacha20-ietf-poly1305">chacha20-ietf-poly1305</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Password / Base64 key</label>
            <input
              type="text"
              className={monoInputCls}
              value={c.password}
              onChange={(e) => update({ ...c, password: e.target.value })}
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={c.udp}
              onChange={(e) => update({ ...c, udp: e.target.checked })}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span>Enable UDP relay</span>
          </label>
        </>
      );
    }

    case 'trojan': {
      const c = hub.config as TrojanConfig;
      return (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className={labelCls}>Server</label>
              <input
                className={monoInputCls}
                value={c.server}
                onChange={(e) => update({ ...c, server: e.target.value })}
              />
            </div>
            <div>
              <label className={labelCls}>Port</label>
              <input
                type="number"
                className={monoInputCls}
                value={c.port}
                onChange={(e) => update({ ...c, port: Number(e.target.value) || 443 })}
              />
            </div>
          </div>
          <div>
            <label className={labelCls}>Password</label>
            <input
              type="text"
              className={monoInputCls}
              value={c.password}
              onChange={(e) => update({ ...c, password: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>SNI</label>
              <input
                className={monoInputCls}
                value={c.sni}
                onChange={(e) => update({ ...c, sni: e.target.value })}
              />
            </div>
            <div>
              <label className={labelCls}>Transport</label>
              <select
                className={inputCls}
                value={c.transport}
                onChange={(e) =>
                  update({ ...c, transport: e.target.value as TrojanConfig['transport'] })
                }
              >
                <option value="tcp">TCP</option>
                <option value="ws">WebSocket</option>
                <option value="grpc">gRPC</option>
              </select>
            </div>
          </div>
          <div>
            <label className={labelCls}>ALPN</label>
            <input
              className={monoInputCls}
              value={c.alpn}
              onChange={(e) => update({ ...c, alpn: e.target.value })}
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={c.skipCertVerify}
              onChange={(e) => update({ ...c, skipCertVerify: e.target.checked })}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span>Skip TLS certificate verification</span>
          </label>
        </>
      );
    }

    case 'wireguard': {
      const c = hub.config as WireGuardConfig;
      return (
        <>
          <div>
            <label className={labelCls}>Interface address (CIDR)</label>
            <input
              className={monoInputCls}
              value={c.address}
              onChange={(e) => update({ ...c, address: e.target.value })}
            />
          </div>
          <div>
            <label className={labelCls}>Private key</label>
            <input
              className={monoInputCls}
              value={c.privateKey}
              onChange={(e) => update({ ...c, privateKey: e.target.value })}
            />
          </div>
          <div>
            <label className={labelCls}>Peer public key</label>
            <input
              className={monoInputCls}
              value={c.peerPublicKey}
              onChange={(e) => update({ ...c, peerPublicKey: e.target.value })}
            />
          </div>
          <div>
            <label className={labelCls}>Peer endpoint</label>
            <input
              className={monoInputCls}
              value={c.endpoint}
              onChange={(e) => update({ ...c, endpoint: e.target.value })}
            />
          </div>
          <div>
            <label className={labelCls}>Allowed IPs</label>
            <input
              className={monoInputCls}
              value={c.allowedIps}
              onChange={(e) => update({ ...c, allowedIps: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>MTU</label>
              <input
                type="number"
                className={monoInputCls}
                value={c.mtu}
                onChange={(e) => update({ ...c, mtu: Number(e.target.value) || 1420 })}
              />
            </div>
            <div>
              <label className={labelCls}>Keepalive (s)</label>
              <input
                type="number"
                className={monoInputCls}
                value={c.persistentKeepalive}
                onChange={(e) =>
                  update({ ...c, persistentKeepalive: Number(e.target.value) || 0 })
                }
              />
            </div>
          </div>
        </>
      );
    }

    case 'socks5': {
      const c = hub.config as Socks5Config;
      return (
        <>
          <div>
            <label className={labelCls}>Mode</label>
            <select
              className={inputCls}
              value={c.mode}
              onChange={(e) => update({ ...c, mode: e.target.value as Socks5Config['mode'] })}
            >
              <option value="inbound">Inbound server</option>
              <option value="outbound">Outbound client</option>
              <option value="relay">Inbound + upstream relay</option>
            </select>
          </div>
          {c.mode !== 'inbound' ? (
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className={labelCls}>Upstream host</label>
                <input
                  className={monoInputCls}
                  value={c.upstreamServer}
                  onChange={(e) => update({ ...c, upstreamServer: e.target.value })}
                />
              </div>
              <div>
                <label className={labelCls}>Port</label>
                <input
                  type="number"
                  className={monoInputCls}
                  value={c.upstreamPort}
                  onChange={(e) => update({ ...c, upstreamPort: Number(e.target.value) || 1080 })}
                />
              </div>
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Username (optional)</label>
              <input
                className={inputCls}
                value={c.username}
                onChange={(e) => update({ ...c, username: e.target.value })}
              />
            </div>
            <div>
              <label className={labelCls}>Password (optional)</label>
              <input
                type="password"
                className={inputCls}
                value={c.password}
                onChange={(e) => update({ ...c, password: e.target.value })}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={c.allowUdp}
              onChange={(e) => update({ ...c, allowUdp: e.target.checked })}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span>Allow UDP associate</span>
          </label>
        </>
      );
    }

    case 'http': {
      const c = hub.config as HttpConfig;
      return (
        <>
          <div>
            <label className={labelCls}>Mode</label>
            <select
              className={inputCls}
              value={c.mode}
              onChange={(e) => update({ ...c, mode: e.target.value as HttpConfig['mode'] })}
            >
              <option value="inbound">Inbound HTTP/CONNECT</option>
              <option value="outbound">Outbound HTTP client</option>
              <option value="relay">Inbound + upstream relay</option>
            </select>
          </div>
          {c.mode !== 'inbound' ? (
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className={labelCls}>Upstream host</label>
                <input
                  className={monoInputCls}
                  value={c.upstreamServer}
                  onChange={(e) => update({ ...c, upstreamServer: e.target.value })}
                />
              </div>
              <div>
                <label className={labelCls}>Port</label>
                <input
                  type="number"
                  className={monoInputCls}
                  value={c.upstreamPort}
                  onChange={(e) => update({ ...c, upstreamPort: Number(e.target.value) || 8080 })}
                />
              </div>
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Basic auth user</label>
              <input
                className={inputCls}
                value={c.username}
                onChange={(e) => update({ ...c, username: e.target.value })}
              />
            </div>
            <div>
              <label className={labelCls}>Password</label>
              <input
                type="password"
                className={inputCls}
                value={c.password}
                onChange={(e) => update({ ...c, password: e.target.value })}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={c.useTls}
              onChange={(e) => update({ ...c, useTls: e.target.checked })}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span>Use TLS (HTTPS proxy)</span>
          </label>
        </>
      );
    }

    case 'direct': {
      const c = hub.config as DirectConfig;
      return (
        <>
          <div>
            <label className={labelCls}>Bind interface (optional)</label>
            <input
              className={monoInputCls}
              placeholder="e.g. en0"
              value={c.bindInterface}
              onChange={(e) => update({ ...c, bindInterface: e.target.value })}
            />
          </div>
          <div>
            <label className={labelCls}>Dial timeout (seconds)</label>
            <input
              type="number"
              min={1}
              className={monoInputCls}
              value={c.timeoutSeconds}
              onChange={(e) =>
                update({ ...c, timeoutSeconds: Math.max(1, Number(e.target.value) || 15) })
              }
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={c.preferIpv4}
              onChange={(e) => update({ ...c, preferIpv4: e.target.checked })}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span>Prefer IPv4 (tcp4)</span>
          </label>
        </>
      );
    }

    case 'forwarder': {
      const c = hub.config as ForwarderConfig;
      return (
        <>
          <div>
            <label className={labelCls}>Network</label>
            <select
              className={inputCls}
              value={c.network}
              onChange={(e) =>
                update({ ...c, network: e.target.value as ForwarderConfig['network'] })
              }
            >
              <option value="tcp">TCP</option>
              <option value="udp">UDP</option>
              <option value="tcp+udp">TCP + UDP</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Target address</label>
            <input
              className={monoInputCls}
              value={c.targetAddress}
              onChange={(e) => update({ ...c, targetAddress: e.target.value })}
            />
          </div>
          <div>
            <label className={labelCls}>Timeout (seconds)</label>
            <input
              type="number"
              min={1}
              className={monoInputCls}
              value={c.timeoutSeconds}
              onChange={(e) =>
                update({ ...c, timeoutSeconds: Math.max(1, Number(e.target.value) || 30) })
              }
            />
          </div>
        </>
      );
    }

    case 'ssh': {
      const c = hub.config as SshConfig;
      return (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className={labelCls}>Server</label>
              <input
                className={monoInputCls}
                value={c.server}
                onChange={(e) => update({ ...c, server: e.target.value })}
              />
            </div>
            <div>
              <label className={labelCls}>Port</label>
              <input
                type="number"
                className={monoInputCls}
                value={c.port}
                onChange={(e) => update({ ...c, port: Number(e.target.value) || 22 })}
              />
            </div>
          </div>
          <div>
            <label className={labelCls}>Username</label>
            <input
              className={monoInputCls}
              value={c.username}
              onChange={(e) => update({ ...c, username: e.target.value })}
            />
          </div>
          <div>
            <label className={labelCls}>Auth method</label>
            <select
              className={inputCls}
              value={c.authMethod}
              onChange={(e) =>
                update({ ...c, authMethod: e.target.value as SshConfig['authMethod'] })
              }
            >
              <option value="private_key">Private key</option>
              <option value="password">Password</option>
            </select>
          </div>
          {c.authMethod === 'private_key' ? (
            <div>
              <label className={labelCls}>Private key path</label>
              <input
                className={monoInputCls}
                value={c.privateKeyPath}
                onChange={(e) => update({ ...c, privateKeyPath: e.target.value })}
              />
            </div>
          ) : (
            <div>
              <label className={labelCls}>Password</label>
              <input
                type="password"
                className={monoInputCls}
                value={c.password}
                onChange={(e) => update({ ...c, password: e.target.value })}
              />
            </div>
          )}
        </>
      );
    }

    case 'router': {
      const c = hub.config as RouterConfig;
      const updateRule = (idx: number, patch: Partial<RouterRule>) => {
        const nextRules = c.rules.map((r, i) => (i === idx ? { ...r, ...patch } : r));
        update({ ...c, rules: nextRules });
      };
      const addRule = () => {
        update({
          ...c,
          rules: [
            ...c.rules,
            {
              id: `rule-${Date.now().toString(36)}`,
              matchType: 'domain_suffix',
              pattern: '.local',
              target: otherHubs[0]?.id ?? '',
            },
          ],
        });
      };
      const removeRule = (idx: number) => {
        update({ ...c, rules: c.rules.filter((_, i) => i !== idx) });
      };

      return (
        <div className="space-y-3">
          <div>
            <label className={labelCls}>Default target Hub</label>
            <select
              className={inputCls}
              value={c.defaultTarget}
              onChange={(e) => update({ ...c, defaultTarget: e.target.value })}
            >
              <option value="">None</option>
              {otherHubs.map((target) => (
                <option key={target.id} value={target.id}>
                  {target.id} ({PROTOCOL_MAP[target.type].shortName})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Routing rules
              </span>
              <button
                type="button"
                onClick={addRule}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                <Plus className="w-3 h-3" aria-hidden="true" />
                <span>Add rule</span>
              </button>
            </div>

            {c.rules.map((rule, idx) => (
              <div
                key={rule.id}
                className="py-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <select
                    value={rule.matchType}
                    onChange={(e) =>
                      updateRule(idx, {
                        matchType: e.target.value as RouterRule['matchType'],
                      })
                    }
                    className={inputCls}
                  >
                    <option value="domain_suffix">Domain suffix</option>
                    <option value="domain_keyword">Domain keyword</option>
                    <option value="cidr">CIDR range</option>
                    <option value="ip_exact">Exact IP</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => removeRule(idx)}
                    aria-label="Remove routing rule"
                    className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
                <input
                  className={monoInputCls}
                  value={rule.pattern}
                  onChange={(e) => updateRule(idx, { pattern: e.target.value })}
                  placeholder=".example.org or 10.0.0.0/8"
                />
                <select
                  value={rule.target}
                  onChange={(e) => updateRule(idx, { target: e.target.value })}
                  className={inputCls}
                >
                  <option value="">Select target Hub</option>
                  {otherHubs.map((target) => (
                    <option key={target.id} value={target.id}>
                      {target.id} ({PROTOCOL_MAP[target.type].shortName})
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      );
    }
  }
}
