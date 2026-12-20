import type { NknotDocument } from '../types/nknot';
import { PROTOCOL_MAP } from './protocols';

export interface TopologyPreset {
  id: string;
  name: string;
  description: string;
  build: () => NknotDocument;
}

function nowIso() {
  return new Date().toISOString();
}

export const TOPOLOGY_PRESETS: TopologyPreset[] = [
  {
    id: 'multi-hop-wg-vless',
    name: 'Layered: Forward → WireGuard → VLESS → SOCKS5',
    description:
      'L1 Port Forward (Server A) provides transport for L2 WireGuard (Server B), which carries L3 VLESS (Server C), exposed locally on L4 SOCKS5 (127.0.0.1:1080).',
    build: () => ({
      schemaVersion: '1.0',
      name: 'layered-server-a-b-c',
      description: 'L1 Forward (A) -> L2 WireGuard (B) -> L3 VLESS (C) -> L4 SOCKS5 (127.0.0.1:1080)',
      api: {
        listen: '127.0.0.1:9090',
        transport: 'tcp',
        unixSocketPath: '/tmp/nknotd.sock',
        authToken: '',
      },
      targetPlatform: 'darwin/arm64',
      updatedAt: nowIso(),
      hubs: [
        {
          id: 'fwd-server-a',
          type: 'forwarder',
          label: 'Server A (Port Forward)',
          listen: '',
          next: 'wg-server-b',
          position: { x: 48, y: 220 },
          config: {
            network: 'tcp+udp',
            targetAddress: '198.51.100.10:51820',
            timeoutSeconds: 30,
          },
        },
        {
          id: 'wg-server-b',
          type: 'wireguard',
          label: 'Server B (WireGuard)',
          listen: '',
          next: 'vless-server-c',
          position: { x: 348, y: 220 },
          config: {
            privateKey: 'REPLACE_WITH_PRIVATE_KEY',
            address: '10.0.0.2/32',
            dns: '1.1.1.1',
            mtu: 1420,
            peerPublicKey: 'REPLACE_WITH_PEER_PUBLIC_KEY',
            presharedKey: '',
            endpoint: '198.51.100.20:51820',
            allowedIps: '0.0.0.0/0',
            persistentKeepalive: 25,
          },
        },
        {
          id: 'vless-server-c',
          type: 'vless',
          label: 'Server C (VLESS)',
          listen: '',
          next: 'local-socks',
          position: { x: 648, y: 220 },
          config: {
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
          },
        },
        {
          id: 'local-socks',
          type: 'socks5',
          label: 'Local App SOCKS5',
          listen: '127.0.0.1:1080',
          next: '',
          position: { x: 948, y: 220 },
          config: PROTOCOL_MAP.socks5.createDefaultConfig(),
        },
      ],
    }),
  },
  {
    id: 'mvp-chain',
    name: 'Layered: Direct → Forwarder → SOCKS5',
    description:
      'Working pure-Go layered chain: L1 Direct connects to the internet, L2 Forwarder tunnels via L1, and L3 SOCKS5 exposes a local port for apps.',
    build: () => ({
      schemaVersion: '1.0',
      name: 'minimal-layered-chain',
      description: 'L1 Direct -> L2 TCP Forwarder -> L3 Local SOCKS5',
      api: {
        listen: '127.0.0.1:9090',
        transport: 'tcp',
        unixSocketPath: '/tmp/nknotd.sock',
        authToken: '',
      },
      targetPlatform: 'darwin/arm64',
      updatedAt: nowIso(),
      hubs: [
        {
          id: 'base-direct',
          type: 'direct',
          label: 'Host Network (Direct)',
          listen: '',
          next: 'port-fwd',
          position: { x: 80, y: 230 },
          config: PROTOCOL_MAP.direct.createDefaultConfig(),
        },
        {
          id: 'port-fwd',
          type: 'forwarder',
          label: 'TCP Forwarder',
          listen: '',
          next: 'entry-socks',
          position: { x: 410, y: 230 },
          config: {
            network: 'tcp',
            targetAddress: '10.10.0.5:443',
            timeoutSeconds: 30,
          },
        },
        {
          id: 'entry-socks',
          type: 'socks5',
          label: 'Local SOCKS5 Entry',
          listen: '127.0.0.1:1080',
          next: '',
          position: { x: 740, y: 230 },
          config: PROTOCOL_MAP.socks5.createDefaultConfig(),
        },
      ],
    }),
  },
  {
    id: 'ssh-socks-chain',
    name: 'Layered: Forward → SSH → SOCKS5',
    description:
      'Working pure-Go encrypted bastion chain: L1 Forward reaches your relay, L2 SSH authenticates strictly inside L1, and L3 SOCKS5 gives apps access.',
    build: () => ({
      schemaVersion: '1.0',
      name: 'ssh-layered-hop',
      description: 'L1 Direct -> L2 SSH Bastion -> L3 Local SOCKS5',
      api: {
        listen: '127.0.0.1:9090',
        transport: 'tcp',
        unixSocketPath: '/tmp/nknotd.sock',
        authToken: '',
      },
      targetPlatform: 'darwin/arm64',
      updatedAt: nowIso(),
      hubs: [
        {
          id: 'base-direct',
          type: 'direct',
          label: 'Host Network (Direct)',
          listen: '',
          next: 'ssh-bastion',
          position: { x: 80, y: 230 },
          config: PROTOCOL_MAP.direct.createDefaultConfig(),
        },
        {
          id: 'ssh-bastion',
          type: 'ssh',
          label: 'SSH Bastion',
          listen: '',
          next: 'local-socks',
          position: { x: 410, y: 230 },
          config: PROTOCOL_MAP.ssh.createDefaultConfig(),
        },
        {
          id: 'local-socks',
          type: 'socks5',
          label: 'Local SOCKS5 Entry',
          listen: '127.0.0.1:1080',
          next: '',
          position: { x: 740, y: 230 },
          config: PROTOCOL_MAP.socks5.createDefaultConfig(),
        },
      ],
    }),
  },
  {
    id: 'split-router-protocols',
    name: 'Split Router (Direct / Shadowsocks / Trojan)',
    description:
      'Routes destinations from a local SOCKS5 entry across Direct, Shadowsocks 2022, and Trojan TLS hubs.',
    build: () => ({
      schemaVersion: '1.0',
      name: 'split-routing-hub',
      description: 'Rule-based split across Shadowsocks, Trojan, and Direct.',
      api: {
        listen: '127.0.0.1:9090',
        transport: 'tcp',
        unixSocketPath: '/tmp/nknotd.sock',
        authToken: '',
      },
      targetPlatform: 'darwin/arm64',
      updatedAt: nowIso(),
      hubs: [
        {
          id: 'smart-router',
          type: 'router',
          label: 'Domain & CIDR Router',
          listen: '',
          next: '',
          position: { x: 374, y: 242 },
          config: {
            defaultTarget: 'trojan-edge',
            rules: [
              {
                id: 'rule-lan',
                matchType: 'cidr',
                pattern: '192.168.0.0/16',
                target: 'exit-direct',
              },
              {
                id: 'rule-media',
                matchType: 'domain_suffix',
                pattern: '.example.org',
                target: 'ss-2022',
              },
            ],
          },
        },
        {
          id: 'ss-2022',
          type: 'shadowsocks',
          label: 'Shadowsocks 2022',
          listen: '',
          next: '',
          position: { x: 684, y: 110 },
          config: PROTOCOL_MAP.shadowsocks.createDefaultConfig(),
        },
        {
          id: 'trojan-edge',
          type: 'trojan',
          label: 'Trojan TLS Relay',
          listen: '',
          next: '',
          position: { x: 684, y: 280 },
          config: PROTOCOL_MAP.trojan.createDefaultConfig(),
        },
        {
          id: 'exit-direct',
          type: 'direct',
          label: 'Direct Exit',
          listen: '',
          next: '',
          position: { x: 684, y: 440 },
          config: PROTOCOL_MAP.direct.createDefaultConfig(),
        },
      ],
    }),
  },
];

export function createStarterDocument(): NknotDocument {
  return TOPOLOGY_PRESETS[0].build();
}
