import type {
  HttpConfig,
  HubNode,
  HubType,
  ShadowsocksConfig,
  Socks5Config,
  TrojanConfig,
  VlessConfig,
  VmessConfig,
  WireGuardConfig,
} from '../types/nknot';

export const SHAREABLE_HUB_TYPES = new Set<HubType>([
  'vless',
  'vmess',
  'shadowsocks',
  'trojan',
  'wireguard',
  'socks5',
  'http',
]);

export interface ParsedHubDraft {
  type: HubType;
  label: string;
  listen: string;
  config: HubNode['config'];
  sourceLine: string;
  summary: string;
}

export interface ParseBatchResult {
  items: ParsedHubDraft[];
  errors: Array<{ line: string; message: string }>;
  decodedSubscription: boolean;
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUtf8(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!cleaned) {
    throw new Error('Empty Base64 payload.');
  }
  const padLen = (4 - (cleaned.length % 4)) % 4;
  const padded = cleaned + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function safeDecodeComponent(str: string): string {
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}

function parsePort(raw: string | number | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : fallback;
}

function sanitizeLabel(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '').trim();
  return cleaned || fallback;
}

function normalizeVlessFlow(raw: string | null): VlessConfig['flow'] {
  if (raw === 'xtls-rprx-vision' || raw === 'xtls-rprx-vision-udp443') return raw;
  return '';
}

function normalizeVlessSecurity(raw: string | null): VlessConfig['security'] {
  const lower = (raw ?? '').toLowerCase();
  if (lower === 'reality') return 'reality';
  if (lower === 'tls' || lower === 'xtls') return 'tls';
  return 'none';
}

function normalizeVlessTransport(raw: string | null): VlessConfig['transport'] {
  const lower = (raw ?? '').toLowerCase();
  if (lower === 'ws' || lower === 'websocket') return 'ws';
  if (lower === 'grpc') return 'grpc';
  if (lower === 'xhttp' || lower === 'splithttp') return 'xhttp';
  return 'tcp';
}

function normalizeFingerprint(raw: string | null): VlessConfig['fingerprint'] {
  const lower = (raw ?? '').toLowerCase();
  if (lower === 'firefox' || lower === 'safari' || lower === 'randomized') return lower;
  return 'chrome';
}

function normalizeVmessCipher(raw: string | undefined): VmessConfig['cipher'] {
  const lower = (raw ?? 'auto').toLowerCase();
  if (lower === 'aes-128-gcm' || lower === 'chacha20-poly1305' || lower === 'zero') return lower;
  return 'auto';
}

function normalizeVmessTransport(raw: string | undefined): VmessConfig['transport'] {
  const lower = (raw ?? 'tcp').toLowerCase();
  if (lower === 'ws' || lower === 'websocket') return 'ws';
  if (lower === 'grpc') return 'grpc';
  return 'tcp';
}

function normalizeSsMethod(raw: string): ShadowsocksConfig['method'] {
  const lower = raw.trim().toLowerCase();
  const allowed: ShadowsocksConfig['method'][] = [
    '2022-blake3-aes-128-gcm',
    '2022-blake3-aes-256-gcm',
    '2022-blake3-chacha20-poly1305',
    'aes-256-gcm',
    'aes-128-gcm',
    'chacha20-ietf-poly1305',
  ];
  const exact = allowed.find((m) => m === lower);
  if (exact) return exact;
  if (lower === 'chacha20-poly1305') return 'chacha20-ietf-poly1305';
  return 'aes-256-gcm';
}

function parseVlessUri(uri: string): ParsedHubDraft {
  const url = new URL(uri);
  const server = url.hostname;
  const uuid = safeDecodeComponent(url.username);
  if (!server || !uuid) {
    throw new Error('VLESS URI is missing server hostname or UUID.');
  }
  const port = parsePort(url.port, 443);
  const p = url.searchParams;
  const security = normalizeVlessSecurity(p.get('security'));
  const transport = normalizeVlessTransport(p.get('type') ?? p.get('net'));
  const remarks = safeDecodeComponent(url.hash.replace(/^#/, ''));
  const config: VlessConfig = {
    server,
    port,
    uuid,
    flow: normalizeVlessFlow(p.get('flow')),
    security,
    transport,
    sni: p.get('sni') || p.get('host') || '',
    publicKey: p.get('pbk') || p.get('publicKey') || '',
    shortId: p.get('sid') || p.get('shortId') || '',
    fingerprint: normalizeFingerprint(p.get('fp')),
    path: p.get('path') || '/',
    serviceName: p.get('serviceName') || p.get('service_name') || '',
  };

  return {
    type: 'vless',
    label: sanitizeLabel(remarks, `VLESS ${server}`),
    listen: '',
    config,
    sourceLine: uri,
    summary: `${server}:${port} · ${security}/${transport}`,
  };
}

function parseVmessUri(uri: string): ParsedHubDraft {
  const body = uri.slice('vmess://'.length).trim();
  const decoded = base64ToUtf8(body);
  const obj = JSON.parse(decoded) as Record<string, unknown>;
  const server = String(obj.add ?? '').trim();
  const uuid = String(obj.id ?? '').trim();
  if (!server || !uuid) {
    throw new Error('VMess payload is missing server address ("add") or UUID ("id").');
  }
  const port = parsePort(obj.port as string | number | undefined, 443);
  const transport = normalizeVmessTransport(obj.net ? String(obj.net) : 'tcp');
  const tlsEnabled = String(obj.tls ?? '').toLowerCase() === 'tls';
  const config: VmessConfig = {
    server,
    port,
    uuid,
    alterId: Math.max(0, Number(obj.aid) || 0),
    cipher: normalizeVmessCipher(obj.scy ? String(obj.scy) : 'auto'),
    security: tlsEnabled ? 'tls' : 'none',
    transport,
    sni: String(obj.sni || obj.host || '').trim(),
    path: String(obj.path || '/').trim() || '/',
    serviceName: String(obj.serviceName || (transport === 'grpc' ? obj.path || '' : '')).trim(),
  };

  return {
    type: 'vmess',
    label: sanitizeLabel(obj.ps ? String(obj.ps) : '', `VMess ${server}`),
    listen: '',
    config,
    sourceLine: uri,
    summary: `${server}:${port} · ${config.security}/${transport}`,
  };
}

function parseTrojanUri(uri: string): ParsedHubDraft {
  const url = new URL(uri);
  const server = url.hostname;
  const password = safeDecodeComponent(url.username);
  if (!server || !password) {
    throw new Error('Trojan URI is missing server hostname or password.');
  }
  const port = parsePort(url.port, 443);
  const p = url.searchParams;
  const rawType = (p.get('type') ?? 'tcp').toLowerCase();
  const transport: TrojanConfig['transport'] =
    rawType === 'ws' || rawType === 'websocket' ? 'ws' : rawType === 'grpc' ? 'grpc' : 'tcp';
  const allowInsecure = p.get('allowInsecure') === '1' || p.get('allowInsecure') === 'true';
  const remarks = safeDecodeComponent(url.hash.replace(/^#/, ''));
  const config: TrojanConfig = {
    server,
    port,
    password,
    sni: p.get('sni') || p.get('peer') || server,
    alpn: p.get('alpn') || 'h2,http/1.1',
    transport,
    path: p.get('path') || '/trojan',
    skipCertVerify: allowInsecure,
  };

  return {
    type: 'trojan',
    label: sanitizeLabel(remarks, `Trojan ${server}`),
    listen: '',
    config,
    sourceLine: uri,
    summary: `${server}:${port} · tls/${transport}`,
  };
}

function parseShadowsocksUri(uri: string): ParsedHubDraft {
  const withoutScheme = uri.slice('ss://'.length).trim();
  const hashIdx = withoutScheme.indexOf('#');
  const remarks = hashIdx !== -1 ? safeDecodeComponent(withoutScheme.slice(hashIdx + 1)) : '';
  const mainPart = hashIdx !== -1 ? withoutScheme.slice(0, hashIdx) : withoutScheme;
  const queryIdx = mainPart.indexOf('?');
  const corePart = queryIdx !== -1 ? mainPart.slice(0, queryIdx) : mainPart;

  let method = '';
  let password = '';
  let hostPort = '';

  const atIdx = corePart.lastIndexOf('@');
  if (atIdx !== -1) {
    // SIP002 format: ss://base64(method:password)@host:port OR ss://method:password@host:port
    const userInfoRaw = corePart.slice(0, atIdx);
    hostPort = corePart.slice(atIdx + 1).replace(/\/+$/, '');
    let userInfo = safeDecodeComponent(userInfoRaw);
    if (!userInfo.includes(':')) {
      try {
        userInfo = base64ToUtf8(userInfoRaw);
      } catch {
        // Leave userInfo as-is so error check catches it below.
      }
    }
    const colonIdx = userInfo.indexOf(':');
    if (colonIdx !== -1) {
      method = userInfo.slice(0, colonIdx);
      password = userInfo.slice(colonIdx + 1);
    }
  } else {
    // Legacy format: ss://base64(method:password@host:port)
    const decoded = base64ToUtf8(corePart);
    const decodedAt = decoded.lastIndexOf('@');
    if (decodedAt === -1) {
      throw new Error('Shadowsocks URI is missing "@" host separator.');
    }
    const userInfo = decoded.slice(0, decodedAt);
    hostPort = decoded.slice(decodedAt + 1);
    const colonIdx = userInfo.indexOf(':');
    if (colonIdx !== -1) {
      method = userInfo.slice(0, colonIdx);
      password = userInfo.slice(colonIdx + 1);
    }
  }

  // Parse host:port supporting IPv6 brackets
  let server = '';
  let port = 8388;
  const ipv6Match = /^\[([^\]]+)\]:(\d+)$/.exec(hostPort.trim());
  if (ipv6Match) {
    server = ipv6Match[1];
    port = parsePort(ipv6Match[2], 8388);
  } else {
    const lastColon = hostPort.lastIndexOf(':');
    if (lastColon === -1) {
      throw new Error('Shadowsocks URI is missing port.');
    }
    server = hostPort.slice(0, lastColon).trim();
    port = parsePort(hostPort.slice(lastColon + 1), 8388);
  }

  if (!server || !method || !password) {
    throw new Error('Shadowsocks URI is missing cipher method, password, or server.');
  }

  const normalizedMethod = normalizeSsMethod(method);
  const config: ShadowsocksConfig = {
    server,
    port,
    method: normalizedMethod,
    password,
    udp: true,
  };

  return {
    type: 'shadowsocks',
    label: sanitizeLabel(remarks, `Shadowsocks ${server}`),
    listen: '',
    config,
    sourceLine: uri,
    summary: `${server}:${port} · ${normalizedMethod}`,
  };
}

function parseSocksUri(uri: string): ParsedHubDraft {
  const normalized = uri.replace(/^socks5?:\/\//i, 'http://');
  const url = new URL(normalized);
  const server = url.hostname;
  if (!server) {
    throw new Error('SOCKS URI is missing hostname.');
  }
  const port = parsePort(url.port, 1080);
  const remarks = safeDecodeComponent(url.hash.replace(/^#/, ''));
  let username = safeDecodeComponent(url.username);
  let password = safeDecodeComponent(url.password);
  // Support v2rayN/v2rayNG format: socks://base64(user:pass)@host:port#tag
  if (username && !password) {
    try {
      const decoded = base64ToUtf8(username);
      const colonIdx = decoded.indexOf(':');
      if (colonIdx !== -1) {
        username = decoded.slice(0, colonIdx);
        password = decoded.slice(colonIdx + 1);
      }
    } catch {
      // Keep literal username if it is not Base64-encoded.
    }
  }
  const config: Socks5Config = {
    mode: 'outbound',
    upstreamServer: server,
    upstreamPort: port,
    username,
    password,
    allowUdp: true,
  };

  return {
    type: 'socks5',
    label: sanitizeLabel(remarks, `SOCKS5 ${server}`),
    listen: '',
    config,
    sourceLine: uri,
    summary: `upstream ${server}:${port}`,
  };
}

function parseHttpUri(uri: string): ParsedHubDraft {
  const url = new URL(uri);
  const isTls = url.protocol === 'https:';
  const server = url.hostname;
  if (!server) {
    throw new Error('HTTP proxy URI is missing hostname.');
  }
  const port = parsePort(url.port, isTls ? 443 : 8080);
  const remarks = safeDecodeComponent(url.hash.replace(/^#/, ''));
  const config: HttpConfig = {
    mode: 'outbound',
    upstreamServer: server,
    upstreamPort: port,
    username: safeDecodeComponent(url.username),
    password: safeDecodeComponent(url.password),
    useTls: isTls,
  };

  return {
    type: 'http',
    label: sanitizeLabel(remarks, `HTTP ${server}`),
    listen: '',
    config,
    sourceLine: uri,
    summary: `upstream ${server}:${port}${isTls ? ' · tls' : ''}`,
  };
}

function stripInlineComment(raw: string): string {
  // Remove inline # or ; comments preceded by whitespace so Base64 keys stay intact.
  return raw.replace(/\s+[#;].*$/, '').trim();
}

function extractEndpointHost(endpoint: string): string {
  const trimmed = endpoint.trim();
  const ipv6 = /^\[([^\]]+)\](?::\d+)?$/.exec(trimmed);
  if (ipv6) return ipv6[1];
  const lastColon = trimmed.lastIndexOf(':');
  if (lastColon !== -1 && trimmed.indexOf(':') === lastColon) {
    return trimmed.slice(0, lastColon);
  }
  return trimmed;
}

function parseWireGuardUri(uri: string): ParsedHubDraft {
  const normalized = uri.replace(/^(wireguard|wg):\/\//i, 'http://');
  const url = new URL(normalized);
  const p = url.searchParams;
  const privateKey = safeDecodeComponent(url.username || p.get('privateKey') || p.get('privatekey') || '');
  const host = url.hostname;
  const port = parsePort(url.port, 51820);
  const endpoint = host ? `${host.includes(':') ? `[${host}]` : host}:${port}` : '';
  const peerPublicKey = p.get('publickey') ?? p.get('publicKey') ?? p.get('pbk') ?? '';
  const presharedKey = p.get('presharedkey') ?? p.get('presharedKey') ?? p.get('psk') ?? '';
  const address = p.get('address') ?? p.get('ip') ?? '10.0.0.2/32';
  const dns = p.get('dns') ?? '1.1.1.1';
  const mtu = Number(p.get('mtu')) || 1420;
  const allowedIps = p.get('allowedips') ?? p.get('allowedIps') ?? '0.0.0.0/0,::/0';
  const persistentKeepalive = Number(p.get('keepalive') ?? p.get('persistentkeepalive') ?? 25) || 0;
  const remarks = safeDecodeComponent(url.hash.replace(/^#/, ''));

  if (!privateKey && !peerPublicKey && !endpoint) {
    throw new Error('WireGuard URI is missing private key, public key, or endpoint.');
  }

  const cfg: WireGuardConfig = {
    privateKey,
    address,
    dns,
    mtu,
    peerPublicKey,
    presharedKey,
    endpoint,
    allowedIps,
    persistentKeepalive,
  };

  return {
    type: 'wireguard',
    label: sanitizeLabel(remarks, host ? `WireGuard ${host}` : 'WireGuard Tunnel'),
    listen: '',
    config: cfg,
    sourceLine: uri,
    summary: `${cfg.address || 'no addr'} · ${cfg.endpoint || 'no endpoint'}`,
  };
}

function looksLikeWireGuardConf(text: string): boolean {
  const clean = text.replace(/^\uFEFF/, '');
  if (/\[\s*interface\s*\]/i.test(clean) || /\[\s*peer\s*\]/i.test(clean)) {
    return true;
  }
  const hasPrivateKey = /^\s*privatekey\s*=/im.test(clean);
  const hasPeerField = /^\s*(publickey|endpoint)\s*=/im.test(clean);
  return hasPrivateKey && hasPeerField;
}

export function parseWireGuardConf(text: string): ParsedHubDraft {
  let section = '';
  let peerCount = 0;
  const cfg: WireGuardConfig = {
    privateKey: '',
    address: '10.0.0.2/32',
    dns: '1.1.1.1',
    mtu: 1420,
    peerPublicKey: '',
    presharedKey: '',
    endpoint: '',
    allowedIps: '0.0.0.0/0,::/0',
    persistentKeepalive: 25,
  };
  let listenPort = '';
  let label = '';

  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.replace(/^\uFEFF/, '').trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#') || trimmed.startsWith(';')) {
      const comment = trimmed.replace(/^[#;]+\s*/, '').trim();
      if (!label && comment && !comment.includes('=')) {
        label = comment;
      }
      continue;
    }

    const line = stripInlineComment(trimmed);
    if (!line) continue;

    const secMatch = /^\[\s*([a-zA-Z]+)\s*\]$/.exec(line);
    if (secMatch) {
      section = secMatch[1].toLowerCase();
      if (section === 'peer') {
        peerCount += 1;
      }
      continue;
    }

    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim().toLowerCase();
    const val = stripInlineComment(line.slice(eqIdx + 1));

    // Accept keys under [Interface]/[Peer], or infer section when headers were omitted.
    if (section === 'interface' || (section === '' && (key === 'privatekey' || key === 'address' || key === 'dns' || key === 'mtu' || key === 'listenport'))) {
      if (key === 'privatekey') cfg.privateKey = val;
      else if (key === 'address') cfg.address = val;
      else if (key === 'dns') cfg.dns = val;
      else if (key === 'mtu') {
        const parsedMtu = parseInt(val, 10);
        if (Number.isFinite(parsedMtu) && parsedMtu > 0) cfg.mtu = parsedMtu;
      } else if (key === 'listenport') {
        const parsedPort = parseInt(val, 10);
        if (Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535) {
          listenPort = `0.0.0.0:${parsedPort}`;
        }
      }
    } else if (section === 'peer' || (section === '' && (key === 'publickey' || key === 'presharedkey' || key === 'endpoint' || key === 'allowedips' || key === 'persistentkeepalive'))) {
      // Keep the first peer's values if a file contains multiple [Peer] blocks.
      if (peerCount <= 1) {
        if (key === 'publickey') cfg.peerPublicKey = val;
        else if (key === 'presharedkey') cfg.presharedKey = val;
        else if (key === 'endpoint') cfg.endpoint = val;
        else if (key === 'allowedips') cfg.allowedIps = val;
        else if (key === 'persistentkeepalive') {
          const parsedKeepalive = parseInt(val, 10);
          cfg.persistentKeepalive = Number.isFinite(parsedKeepalive) && parsedKeepalive >= 0 ? parsedKeepalive : 0;
        }
      }
    }
  }

  if (!cfg.privateKey && !cfg.peerPublicKey && !cfg.endpoint) {
    throw new Error('WireGuard config must include PrivateKey, PublicKey, or Endpoint.');
  }

  const hostLabel = cfg.endpoint ? extractEndpointHost(cfg.endpoint) : '';
  return {
    type: 'wireguard',
    label: sanitizeLabel(label, hostLabel ? `WireGuard ${hostLabel}` : 'WireGuard Tunnel'),
    listen: listenPort,
    config: cfg,
    sourceLine: '[Interface] ...',
    summary: `${cfg.address || 'no addr'} · ${cfg.endpoint || 'no endpoint'}`,
  };
}

function isKnownUriScheme(line: string): boolean {
  return /^(vless|vmess|trojan|ss|socks5?|https?|wireguard|wg):\/\//i.test(line);
}

function looksLikeBase64Subscription(text: string): boolean {
  const compact = text.trim().replace(/\s+/g, '');
  if (compact.length < 16 || compact.includes('://') || /\[\s*interface\s*\]/i.test(compact)) {
    return false;
  }
  return /^[A-Za-z0-9+/=_-]+$/.test(compact);
}

export function parseImportText(rawInput: string): ParseBatchResult {
  const input = rawInput.replace(/^\uFEFF/, '').trim();
  if (!input) {
    return { items: [], errors: [], decodedSubscription: false };
  }

  let content = input;
  let decodedSubscription = false;

  // Decode Base64-encoded subscription blobs automatically
  if (looksLikeBase64Subscription(input)) {
    try {
      const decoded = base64ToUtf8(input).replace(/^\uFEFF/, '');
      if (decoded.includes('://') || looksLikeWireGuardConf(decoded)) {
        content = decoded;
        decodedSubscription = true;
      }
    } catch {
      // Leave original input so line parser reports a helpful message.
    }
  }

  const items: ParsedHubDraft[] = [];
  const errors: Array<{ line: string; message: string }> = [];

  // Handle WireGuard .conf blocks (single, multiple concatenated, or without [Interface] header)
  if (looksLikeWireGuardConf(content)) {
    if (/\[\s*interface\s*\]/i.test(content)) {
      const blocks = content
        .split(/(?=\[\s*interface\s*\])/i)
        .map((b) => b.trim())
        .filter(Boolean);
      let pendingComment = '';
      for (const block of blocks) {
        if (!/\[\s*interface\s*\]/i.test(block)) {
          const nonUriComments: string[] = [];
          for (const line of block.split(/\r?\n/)) {
            const t = line.trim();
            if (isKnownUriScheme(t)) {
              parseSingleUriLine(t, items, errors);
            } else if (t.startsWith('#') || t.startsWith(';')) {
              nonUriComments.push(t);
            }
          }
          if (nonUriComments.length > 0) {
            pendingComment = nonUriComments.join('\n');
          }
          continue;
        }
        try {
          const fullBlock = pendingComment ? `${pendingComment}\n${block}` : block;
          pendingComment = '';
          items.push(parseWireGuardConf(fullBlock));
        } catch (err) {
          errors.push({
            line: '[Interface] WireGuard block',
            message: err instanceof Error ? err.message : String(err),
          });
        }
      }
    } else {
      try {
        items.push(parseWireGuardConf(content));
      } catch (err) {
        errors.push({
          line: 'WireGuard configuration',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return { items, errors, decodedSubscription };
  }

  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  for (const line of lines) {
    parseSingleUriLine(line, items, errors);
  }

  return { items, errors, decodedSubscription };
}

function parseSingleUriLine(
  line: string,
  items: ParsedHubDraft[],
  errors: Array<{ line: string; message: string }>
) {
  try {
    const lower = line.toLowerCase();
    if (lower.startsWith('vless://')) {
      items.push(parseVlessUri(line));
    } else if (lower.startsWith('vmess://')) {
      items.push(parseVmessUri(line));
    } else if (lower.startsWith('trojan://')) {
      items.push(parseTrojanUri(line));
    } else if (lower.startsWith('ss://')) {
      items.push(parseShadowsocksUri(line));
    } else if (lower.startsWith('socks://') || lower.startsWith('socks5://')) {
      items.push(parseSocksUri(line));
    } else if (lower.startsWith('http://') || lower.startsWith('https://')) {
      items.push(parseHttpUri(line));
    } else if (lower.startsWith('wireguard://') || lower.startsWith('wg://')) {
      items.push(parseWireGuardUri(line));
    } else {
      errors.push({
        line: line.length > 56 ? `${line.slice(0, 56)}…` : line,
        message: 'Unsupported format. Use vless://, vmess://, trojan://, ss://, socks://, http://, wireguard://, or WireGuard .conf.',
      });
    }
  } catch (err) {
    errors.push({
      line: line.length > 56 ? `${line.slice(0, 56)}…` : line,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

export interface ExportShareResult {
  supported: boolean;
  value: string;
  formatLabel: string;
  isWireGuardConf: boolean;
  filename?: string;
  reason?: string;
}

export function exportHubShareUri(hub: HubNode): ExportShareResult {
  switch (hub.type) {
    case 'vless': {
      const c = hub.config as VlessConfig;
      const params = new URLSearchParams();
      params.set('type', c.transport);
      params.set('security', c.security);
      if (c.flow) params.set('flow', c.flow);
      if (c.security !== 'none' && c.sni) params.set('sni', c.sni);
      if (c.security === 'reality') {
        if (c.publicKey) params.set('pbk', c.publicKey);
        if (c.shortId) params.set('sid', c.shortId);
        if (c.fingerprint) params.set('fp', c.fingerprint);
      }
      if (c.transport === 'ws' || c.transport === 'xhttp') {
        if (c.path) params.set('path', c.path);
      }
      if (c.transport === 'grpc' && c.serviceName) {
        params.set('serviceName', c.serviceName);
      }
      const host = c.server.includes(':') ? `[${c.server}]` : c.server;
      const tag = encodeURIComponent(hub.label || hub.id);
      return {
        supported: true,
        formatLabel: 'VLESS URI',
        isWireGuardConf: false,
        value: `vless://${encodeURIComponent(c.uuid)}@${host}:${c.port}?${params.toString()}#${tag}`,
      };
    }

    case 'vmess': {
      const c = hub.config as VmessConfig;
      const payload = {
        v: '2',
        ps: hub.label || hub.id,
        add: c.server,
        port: String(c.port),
        id: c.uuid,
        aid: String(c.alterId),
        scy: c.cipher,
        net: c.transport,
        type: 'none',
        host: c.sni,
        path: c.transport === 'grpc' ? c.serviceName : c.path,
        tls: c.security === 'tls' ? 'tls' : '',
        sni: c.sni,
      };
      return {
        supported: true,
        formatLabel: 'VMess URI (v2rayN Base64)',
        isWireGuardConf: false,
        value: `vmess://${utf8ToBase64(JSON.stringify(payload))}`,
      };
    }

    case 'trojan': {
      const c = hub.config as TrojanConfig;
      const params = new URLSearchParams();
      params.set('security', 'tls');
      params.set('type', c.transport);
      if (c.sni) params.set('sni', c.sni);
      if (c.alpn) params.set('alpn', c.alpn);
      if (c.transport === 'ws' && c.path) params.set('path', c.path);
      if (c.skipCertVerify) params.set('allowInsecure', '1');
      const host = c.server.includes(':') ? `[${c.server}]` : c.server;
      const tag = encodeURIComponent(hub.label || hub.id);
      return {
        supported: true,
        formatLabel: 'Trojan URI',
        isWireGuardConf: false,
        value: `trojan://${encodeURIComponent(c.password)}@${host}:${c.port}?${params.toString()}#${tag}`,
      };
    }

    case 'shadowsocks': {
      const c = hub.config as ShadowsocksConfig;
      const userInfo = utf8ToBase64(`${c.method}:${c.password}`).replace(/=+$/, '');
      const host = c.server.includes(':') ? `[${c.server}]` : c.server;
      const tag = encodeURIComponent(hub.label || hub.id);
      return {
        supported: true,
        formatLabel: 'Shadowsocks SIP002 URI',
        isWireGuardConf: false,
        value: `ss://${userInfo}@${host}:${c.port}#${tag}`,
      };
    }

    case 'socks5': {
      const c = hub.config as Socks5Config;
      const fallbackListen = hub.listen.trim();
      let host = c.upstreamServer.trim();
      let port = c.upstreamPort || 1080;
      if (!host && fallbackListen) {
        const idx = fallbackListen.lastIndexOf(':');
        if (idx !== -1) {
          host = fallbackListen.slice(0, idx);
          port = parsePort(fallbackListen.slice(idx + 1), 1080);
        }
      }
      if (!host) {
        return {
          supported: false,
          formatLabel: 'SOCKS5 URI',
          isWireGuardConf: false,
          value: '',
          reason: 'Set an upstream server or inbound listener address first.',
        };
      }
      const auth =
        c.username
          ? `${encodeURIComponent(c.username)}:${encodeURIComponent(c.password)}@`
          : '';
      const tag = encodeURIComponent(hub.label || hub.id);
      return {
        supported: true,
        formatLabel: 'SOCKS5 URI',
        isWireGuardConf: false,
        value: `socks5://${auth}${host}:${port}#${tag}`,
      };
    }

    case 'http': {
      const c = hub.config as HttpConfig;
      const fallbackListen = hub.listen.trim();
      let host = c.upstreamServer.trim();
      let port = c.upstreamPort || 8080;
      if (!host && fallbackListen) {
        const idx = fallbackListen.lastIndexOf(':');
        if (idx !== -1) {
          host = fallbackListen.slice(0, idx);
          port = parsePort(fallbackListen.slice(idx + 1), 8080);
        }
      }
      if (!host) {
        return {
          supported: false,
          formatLabel: 'HTTP Proxy URI',
          isWireGuardConf: false,
          value: '',
          reason: 'Set an upstream server or inbound listener address first.',
        };
      }
      const scheme = c.useTls ? 'https' : 'http';
      const auth =
        c.username
          ? `${encodeURIComponent(c.username)}:${encodeURIComponent(c.password)}@`
          : '';
      const tag = encodeURIComponent(hub.label || hub.id);
      return {
        supported: true,
        formatLabel: `${scheme.toUpperCase()} Proxy URI`,
        isWireGuardConf: false,
        value: `${scheme}://${auth}${host}:${port}#${tag}`,
      };
    }

    case 'wireguard': {
      const c = hub.config as WireGuardConfig;
      const lines = [
        `# ${hub.label || hub.id}`,
        '[Interface]',
        `PrivateKey = ${c.privateKey}`,
        `Address = ${c.address}`,
      ];
      if (c.dns) lines.push(`DNS = ${c.dns}`);
      if (c.mtu) lines.push(`MTU = ${c.mtu}`);
      lines.push('', '[Peer]', `PublicKey = ${c.peerPublicKey}`);
      if (c.presharedKey) lines.push(`PresharedKey = ${c.presharedKey}`);
      if (c.endpoint) lines.push(`Endpoint = ${c.endpoint}`);
      lines.push(`AllowedIPs = ${c.allowedIps || '0.0.0.0/0'}`);
      if (c.persistentKeepalive > 0) {
        lines.push(`PersistentKeepalive = ${c.persistentKeepalive}`);
      }
      return {
        supported: true,
        formatLabel: 'WireGuard Configuration (.conf)',
        isWireGuardConf: true,
        filename: `${hub.id}.conf`,
        value: lines.join('\n') + '\n',
      };
    }

    default:
      return {
        supported: false,
        formatLabel: 'Share URI',
        isWireGuardConf: false,
        value: '',
        reason: `${hub.type.toUpperCase()} Hubs are internal topology nodes and do not use standard share URIs. Use Chain YAML export for the full chain.`,
      };
  }
}
