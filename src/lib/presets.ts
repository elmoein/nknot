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
    name: 'Multi-Hop WireGuard + VLESS',
    description:
      'Entry SOCKS5 (0.0.0.0:1080) chains into a userspace WireGuard hub with an intermediate listener (127.0.0.1:1081), tunneled through VLESS Reality to Direct exit.',
    build: () => ({
      schemaVersion: '1.0',
      name: 'macos-multi-hop',
      description: 'SOCKS5 -> WireGuard (intermediate 127.0.0.1:1081) -> VLESS Reality -> Direct',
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
          id: 'entry-socks',
          type: 'socks5',
          label: 'LAN Entry SOCKS5',
          listen: '0.0.0.0:1080',
          next: 'wg-tunnel',
          position: { x: 64, y: 180 },
          config: PROTOCOL_MAP.socks5.createDefaultConfig(),
        },
        {
          id: 'entry-http',
          type: 'http',
          label: 'Browser HTTP Proxy',
          listen: '127.0.0.1:8080',
          next: 'wg-tunnel',
          position: { x: 64, y: 370 },
          config: PROTOCOL_MAP.http.createDefaultConfig(),
        },
        {
          id: 'wg-tunnel',
          type: 'wireguard',
          label: 'WireGuard Netstack',
          listen: '127.0.0.1:1081',
          next: 'vless-relay',
          position: { x: 374, y: 248 },
          config: {
            privateKey: 'REPLACE_WITH_PRIVATE_KEY',
            address: '10.0.0.2/32',
            dns: '1.1.1.1',
            mtu: 1420,
            peerPublicKey: 'REPLACE_WITH_PEER_PUBLIC_KEY',
            presharedKey: '',
            endpoint: '198.51.100.10:51820',
            allowedIps: '0.0.0.0/0',
            persistentKeepalive: 25,
          },
        },
        {
          id: 'vless-relay',
          type: 'vless',
          label: 'VLESS Reality Hop',
          listen: '127.0.0.1:1082',
          next: 'exit-direct',
          position: { x: 684, y: 248 },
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
          id: 'exit-direct',
          type: 'direct',
          label: 'Host Direct Exit',
          listen: '',
          next: '',
          position: { x: 994, y: 248 },
          config: PROTOCOL_MAP.direct.createDefaultConfig(),
        },
      ],
    }),
  },
  {
    id: 'split-router-protocols',
    name: 'Split Router (Trojan / Shadowsocks)',
    description:
      'Dual-entry proxy routed by CIDR and domain suffix across Direct, Shadowsocks 2022, and Trojan TLS hubs.',
    build: () => ({
      schemaVersion: '1.0',
      name: 'split-routing-hub',
      description: 'Rule-based split across Shadowsocks, Trojan, and Direct egress.',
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
          id: 'entry-socks',
          type: 'socks5',
          label: 'Local SOCKS5',
          listen: '127.0.0.1:1080',
          next: 'smart-router',
          position: { x: 64, y: 250 },
          config: PROTOCOL_MAP.socks5.createDefaultConfig(),
        },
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
          listen: '127.0.0.1:1083',
          next: 'exit-direct',
          position: { x: 684, y: 110 },
          config: PROTOCOL_MAP.shadowsocks.createDefaultConfig(),
        },
        {
          id: 'trojan-edge',
          type: 'trojan',
          label: 'Trojan TLS Relay',
          listen: '',
          next: 'exit-direct',
          position: { x: 684, y: 280 },
          config: PROTOCOL_MAP.trojan.createDefaultConfig(),
        },
        {
          id: 'exit-direct',
          type: 'direct',
          label: 'Direct Exit',
          listen: '',
          next: '',
          position: { x: 994, y: 250 },
          config: PROTOCOL_MAP.direct.createDefaultConfig(),
        },
      ],
    }),
  },
  {
    id: 'mvp-chain',
    name: 'SOCKS5 -> Forwarder -> Direct',
    description:
      'Minimal verification chain matching the daemon integration test suite, with independent listener ports.',
    build: () => ({
      schemaVersion: '1.0',
      name: 'minimal-forward-chain',
      description: 'SOCKS5 -> Forwarder -> Direct verification topology.',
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
          id: 'entry-socks',
          type: 'socks5',
          label: 'SOCKS5 Inbound',
          listen: '0.0.0.0:1080',
          next: 'port-fwd',
          position: { x: 100, y: 230 },
          config: PROTOCOL_MAP.socks5.createDefaultConfig(),
        },
        {
          id: 'port-fwd',
          type: 'forwarder',
          label: 'TCP Forwarder',
          listen: '127.0.0.1:8443',
          next: 'exit-direct',
          position: { x: 430, y: 230 },
          config: {
            network: 'tcp',
            targetAddress: '10.10.0.5:443',
            timeoutSeconds: 30,
          },
        },
        {
          id: 'exit-direct',
          type: 'direct',
          label: 'Direct Exit',
          listen: '',
          next: '',
          position: { x: 760, y: 230 },
          config: PROTOCOL_MAP.direct.createDefaultConfig(),
        },
      ],
    }),
  },
  {
    id: 'vmess-ssh-chain',
    name: 'HTTP -> VMess -> SSH -> Direct',
    description:
      'Chains an HTTP CONNECT listener through VMess WebSocket TLS and a native Go SSH channel tunnel.',
    build: () => ({
      schemaVersion: '1.0',
      name: 'vmess-ssh-double-hop',
      description: 'HTTP -> VMess WS -> SSH Tunnel -> Direct',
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
          id: 'http-in',
          type: 'http',
          label: 'HTTP CONNECT',
          listen: '127.0.0.1:8080',
          next: 'vmess-hop',
          position: { x: 64, y: 230 },
          config: PROTOCOL_MAP.http.createDefaultConfig(),
        },
        {
          id: 'vmess-hop',
          type: 'vmess',
          label: 'VMess WS TLS',
          listen: '127.0.0.1:1084',
          next: 'ssh-bastion',
          position: { x: 374, y: 230 },
          config: PROTOCOL_MAP.vmess.createDefaultConfig(),
        },
        {
          id: 'ssh-bastion',
          type: 'ssh',
          label: 'SSH Bastion',
          listen: '',
          next: 'exit-direct',
          position: { x: 684, y: 230 },
          config: PROTOCOL_MAP.ssh.createDefaultConfig(),
        },
        {
          id: 'exit-direct',
          type: 'direct',
          label: 'Direct Exit',
          listen: '',
          next: '',
          position: { x: 994, y: 230 },
          config: PROTOCOL_MAP.direct.createDefaultConfig(),
        },
      ],
    }),
  },
];

export function createStarterDocument(): NknotDocument {
  return TOPOLOGY_PRESETS[0].build();
}
