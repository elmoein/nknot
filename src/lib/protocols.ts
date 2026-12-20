import type { HubProtocolConfig, HubType } from '../types/nknot';

export interface ProtocolMeta {
  type: HubType;
  name: string;
  shortName: string;
  category: 'primary' | 'core';
  summary: string;
  defaultListen: string;
  canChainNext: boolean;
  accentClass: string;
  dotColor: string;
  createDefaultConfig: () => HubProtocolConfig;
}

export const PROTOCOL_LIST: ProtocolMeta[] = [
  {
    type: 'vless',
    name: 'VLESS',
    shortName: 'VLESS',
    category: 'primary',
    summary: 'Lightweight encrypted proxy with Reality, TLS, WS, gRPC, or xhttp transport.',
    defaultListen: '',
    canChainNext: true,
    accentClass: 'text-blue-700 dark:text-blue-300',
    dotColor: '#2563EB',
    createDefaultConfig: () => ({
      server: 'edge.example.net',
      port: 443,
      uuid: '8f1c9b2e-4d7a-4c3b-9e6f-1a2b3c4d5e6f',
      flow: 'xtls-rprx-vision',
      security: 'reality',
      transport: 'tcp',
      sni: 'www.cloudflare.com',
      publicKey: 'REPLACE_WITH_REALITY_PUBLIC_KEY',
      shortId: 'a1b2c3d4',
      fingerprint: 'chrome',
      path: '/vless',
      serviceName: 'vless-grpc',
    }),
  },
  {
    type: 'vmess',
    name: 'VMess',
    shortName: 'VMess',
    category: 'primary',
    summary: 'Authenticated encrypted proxy supporting AEAD ciphers over TCP, WS, or gRPC.',
    defaultListen: '',
    canChainNext: true,
    accentClass: 'text-indigo-700 dark:text-indigo-300',
    dotColor: '#4F46E5',
    createDefaultConfig: () => ({
      server: 'relay.example.net',
      port: 443,
      uuid: '550e8400-e29b-41d4-a716-446655440000',
      alterId: 0,
      cipher: 'auto',
      security: 'tls',
      transport: 'ws',
      sni: 'relay.example.net',
      path: '/vmess',
      serviceName: 'vmess-grpc',
    }),
  },
  {
    type: 'shadowsocks',
    name: 'Shadowsocks',
    shortName: 'SS',
    category: 'primary',
    summary: 'Fast AEAD and Shadowsocks 2022 encrypted stream and UDP relay hub.',
    defaultListen: '',
    canChainNext: true,
    accentClass: 'text-sky-700 dark:text-sky-300',
    dotColor: '#0284C7',
    createDefaultConfig: () => ({
      server: 'ss.example.net',
      port: 8388,
      method: '2022-blake3-aes-256-gcm',
      password: 'REPLACE_WITH_BASE64_KEY',
      udp: true,
    }),
  },
  {
    type: 'trojan',
    name: 'Trojan',
    shortName: 'Trojan',
    category: 'primary',
    summary: 'TLS-wrapped proxy protocol designed to blend cleanly with HTTPS traffic.',
    defaultListen: '',
    canChainNext: true,
    accentClass: 'text-teal-700 dark:text-teal-300',
    dotColor: '#0D9488',
    createDefaultConfig: () => ({
      server: 'trojan.example.net',
      port: 443,
      password: 'REPLACE_WITH_PASSWORD',
      sni: 'trojan.example.net',
      alpn: 'h2,http/1.1',
      transport: 'tcp',
      path: '/trojan',
      skipCertVerify: false,
    }),
  },
  {
    type: 'wireguard',
    name: 'WireGuard',
    shortName: 'WG',
    category: 'primary',
    summary: 'Userspace wireguard-go with gVisor netstack; chains UDP endpoint over next Hub.',
    defaultListen: '127.0.0.1:1081',
    canChainNext: true,
    accentClass: 'text-emerald-700 dark:text-emerald-300',
    dotColor: '#059669',
    createDefaultConfig: () => ({
      privateKey: 'REPLACE_WITH_PRIVATE_KEY',
      address: '10.0.0.2/32',
      dns: '1.1.1.1',
      mtu: 1420,
      peerPublicKey: 'REPLACE_WITH_PEER_PUBLIC_KEY',
      presharedKey: '',
      endpoint: '198.51.100.10:51820',
      allowedIps: '0.0.0.0/0,::/0',
      persistentKeepalive: 25,
    }),
  },
  {
    type: 'socks5',
    name: 'SOCKS5',
    shortName: 'SOCKS5',
    category: 'primary',
    summary: 'Inbound listener and/or upstream SOCKS5 dialer with optional auth and UDP.',
    defaultListen: '0.0.0.0:1080',
    canChainNext: true,
    accentClass: 'text-slate-700 dark:text-slate-300',
    dotColor: '#475569',
    createDefaultConfig: () => ({
      mode: 'inbound',
      upstreamServer: '',
      upstreamPort: 1080,
      username: '',
      password: '',
      allowUdp: true,
    }),
  },
  {
    type: 'http',
    name: 'HTTP Proxy',
    shortName: 'HTTP',
    category: 'primary',
    summary: 'HTTP and HTTPS CONNECT inbound listener or upstream proxy dialer.',
    defaultListen: '127.0.0.1:8080',
    canChainNext: true,
    accentClass: 'text-amber-700 dark:text-amber-300',
    dotColor: '#D97706',
    createDefaultConfig: () => ({
      mode: 'inbound',
      upstreamServer: '',
      upstreamPort: 8080,
      username: '',
      password: '',
      useTls: false,
    }),
  },
  {
    type: 'router',
    name: 'Router',
    shortName: 'Router',
    category: 'core',
    summary: 'Splits incoming traffic across downstream Hubs using domain suffix or CIDR rules.',
    defaultListen: '',
    canChainNext: false,
    accentClass: 'text-slate-700 dark:text-slate-300',
    dotColor: '#64748B',
    createDefaultConfig: () => ({
      defaultTarget: '',
      rules: [
        {
          id: 'rule-local',
          matchType: 'cidr',
          pattern: '192.168.0.0/16',
          target: '',
        },
      ],
    }),
  },
  {
    type: 'forwarder',
    name: 'Forwarder',
    shortName: 'FWD',
    category: 'core',
    summary: 'TCP/UDP port forwarder piping connections directly to a target via next Hub.',
    defaultListen: '0.0.0.0:8443',
    canChainNext: true,
    accentClass: 'text-slate-700 dark:text-slate-300',
    dotColor: '#64748B',
    createDefaultConfig: () => ({
      network: 'tcp',
      targetAddress: '10.10.0.5:443',
      timeoutSeconds: 30,
    }),
  },
  {
    type: 'ssh',
    name: 'SSH Tunnel',
    shortName: 'SSH',
    category: 'core',
    summary: 'Native Go SSH channel tunnel with key or password auth (no external ssh binary).',
    defaultListen: '',
    canChainNext: true,
    accentClass: 'text-slate-700 dark:text-slate-300',
    dotColor: '#64748B',
    createDefaultConfig: () => ({
      server: 'bastion.example.net',
      port: 22,
      username: 'nknot',
      authMethod: 'private_key',
      password: '',
      privateKeyPath: '~/.ssh/id_ed25519',
      keepaliveSeconds: 30,
    }),
  },
  {
    type: 'direct',
    name: 'Direct Exit',
    shortName: 'Direct',
    category: 'core',
    summary: 'Terminal egress Hub using standard Go net.Dialer to reach the host network.',
    defaultListen: '',
    canChainNext: false,
    accentClass: 'text-emerald-700 dark:text-emerald-300',
    dotColor: '#16A34A',
    createDefaultConfig: () => ({
      bindInterface: '',
      timeoutSeconds: 15,
      preferIpv4: false,
    }),
  },
];

export const PROTOCOL_MAP: Record<HubType, ProtocolMeta> = PROTOCOL_LIST.reduce(
  (acc, item) => {
    acc[item.type] = item;
    return acc;
  },
  {} as Record<HubType, ProtocolMeta>
);

export function getProtocolSummaryLine(type: HubType, config: HubProtocolConfig): string {
  switch (type) {
    case 'vless': {
      const c = config as { server: string; port: number; security: string; transport: string };
      return `${c.server || 'unset'}:${c.port} · ${c.security}/${c.transport}`;
    }
    case 'vmess': {
      const c = config as { server: string; port: number; cipher: string; transport: string };
      return `${c.server || 'unset'}:${c.port} · ${c.transport}`;
    }
    case 'shadowsocks': {
      const c = config as { server: string; port: number; method: string };
      const shortMethod = c.method.replace('2022-blake3-', '2022 ');
      return `${c.server || 'unset'}:${c.port} · ${shortMethod}`;
    }
    case 'trojan': {
      const c = config as { server: string; port: number; transport: string };
      return `${c.server || 'unset'}:${c.port} · tls/${c.transport}`;
    }
    case 'wireguard': {
      const c = config as { address: string; endpoint: string };
      return `${c.address || 'no addr'} · ${c.endpoint || 'no endpoint'}`;
    }
    case 'socks5': {
      const c = config as { mode: string; upstreamServer: string; upstreamPort: number };
      if (c.mode !== 'inbound' && c.upstreamServer) {
        return `upstream ${c.upstreamServer}:${c.upstreamPort}`;
      }
      return c.mode === 'inbound' ? 'local inbound server' : 'SOCKS5 client dialer';
    }
    case 'http': {
      const c = config as { mode: string; upstreamServer: string; upstreamPort: number };
      if (c.mode !== 'inbound' && c.upstreamServer) {
        return `upstream ${c.upstreamServer}:${c.upstreamPort}`;
      }
      return 'HTTP / HTTPS CONNECT';
    }
    case 'direct': {
      const c = config as { timeoutSeconds: number; preferIpv4: boolean };
      return `net.Dialer · ${c.timeoutSeconds}s timeout${c.preferIpv4 ? ' · IPv4' : ''}`;
    }
    case 'forwarder': {
      const c = config as { network: string; targetAddress: string };
      return `${c.network.toUpperCase()} -> ${c.targetAddress || 'unset'}`;
    }
    case 'ssh': {
      const c = config as { username: string; server: string; port: number };
      return `${c.username || 'user'}@${c.server || 'unset'}:${c.port}`;
    }
    case 'router': {
      const c = config as { rules: unknown[] };
      return `${c.rules.length} routing ${c.rules.length === 1 ? 'rule' : 'rules'}`;
    }
  }
}
