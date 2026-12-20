import apiServerGo from '../../internal/api/server.go?raw';
import appGo from '../../app.go?raw';
import ciYml from '../../.github/workflows/ci.yml?raw';
import configGo from '../../internal/config/config.go?raw';
import directGo from '../../internal/hubs/direct/direct.go?raw';
import forwarderGo from '../../internal/hubs/forwarder/forwarder.go?raw';
import goMod from '../../go.mod?raw';
import httpHubGo from '../../internal/hubs/http/http.go?raw';
import hubGo from '../../internal/hub/hub.go?raw';
import hubTestGo from '../../internal/hub/hub_test.go?raw';
import mainGo from '../../cmd/nknotd/main.go?raw';
import makefile from '../../Makefile?raw';
import mobileGo from '../../mobile/nknot.go?raw';
import proxycoreGo from '../../internal/hubs/proxycore/proxycore.go?raw';
import readmeMd from '../../README.md?raw';
import registryGo from '../../internal/hubs/registry/registry.go?raw';
import releaseYml from '../../.github/workflows/release.yml?raw';
import routerGo from '../../internal/hubs/router/router.go?raw';
import socks5Go from '../../internal/hubs/socks5/socks5.go?raw';
import sshGo from '../../internal/hubs/ssh/ssh.go?raw';
import wailsJson from '../../wails.json?raw';
import wailsMainGo from '../../main.go?raw';
import wireguardGo from '../../internal/hubs/wireguard/wireguard.go?raw';
import type { NknotDocument } from '../types/nknot';
import { serializeToNknotJson, serializeToYaml } from './yaml';

export interface GeneratedFile {
  path: string;
  language: 'go' | 'json' | 'yaml' | 'makefile' | 'markdown' | 'gomod';
  summary: string;
  content: string;
}

/**
 * Bundles the real Go daemon source files from the repository root together
 * with the live .nknot JSON and YAML configs reflecting the active canvas.
 */
export function generateGoDaemonBundle(doc: NknotDocument): GeneratedFile[] {
  return [
    {
      path: 'wails.json',
      language: 'json',
      summary: 'Wails v2 desktop configuration bundling the embedded React frontend.',
      content: wailsJson,
    },
    {
      path: 'main.go',
      language: 'go',
      summary: 'Wails v2 native entry point embedding dist/ via embed.FS.',
      content: wailsMainGo,
    },
    {
      path: 'app.go',
      language: 'go',
      summary: 'Native Wails Go-to-JS bindings for the embedded Hub engine and OS file dialogs.',
      content: appGo,
    },
    {
      path: 'go.mod',
      language: 'gomod',
      summary: 'Go 1.22 module definition (Wails v2 + decoupled pure-Go core).',
      content: goMod,
    },
    {
      path: 'Makefile',
      language: 'makefile',
      summary: 'Wails desktop builds (macOS first, Windows, Linux), headless CLI, and Android gomobile.',
      content: makefile,
    },
    {
      path: 'README.md',
      language: 'markdown',
      summary: 'Unified Nknot README covering the Go daemon, Hub Studio, and CI/Release workflows.',
      content: readmeMd,
    },
    {
      path: 'cmd/nknotd/main.go',
      language: 'go',
      summary: 'Standalone daemon entry point with graceful signal handling and control API.',
      content: mainGo,
    },
    {
      path: 'mobile/nknot.go',
      language: 'go',
      summary: 'gomobile-compatible facade for embedding Nknot core inside Android/iOS apps.',
      content: mobileGo,
    },
    {
      path: 'internal/hub/hub.go',
      language: 'go',
      summary: 'Core Hub interface, HubManager orchestration, atomic byte counters, and Pipe helper.',
      content: hubGo,
    },
    {
      path: 'internal/hub/hub_test.go',
      language: 'go',
      summary: 'Unit and integration tests for DFS cycle rejection, port conflicts, and chaining.',
      content: hubTestGo,
    },
    {
      path: 'internal/config/config.go',
      language: 'go',
      summary: 'Declarative .nknot JSON loader with DFS cycle detection and listener checks.',
      content: configGo,
    },
    {
      path: 'internal/api/server.go',
      language: 'go',
      summary: 'Cross-platform REST control API (/health, /topology, /stats, /reload).',
      content: apiServerGo,
    },
    {
      path: 'internal/hubs/registry/registry.go',
      language: 'go',
      summary: 'Central Hub factory mapping all 11 protocol types to independent implementations.',
      content: registryGo,
    },
    {
      path: 'internal/hubs/direct/direct.go',
      language: 'go',
      summary: 'Default OS network egress Hub using net.Dialer.',
      content: directGo,
    },
    {
      path: 'internal/hubs/socks5/socks5.go',
      language: 'go',
      summary: 'Pure-Go SOCKS5 inbound server and outbound client chained via nextHub.Dial.',
      content: socks5Go,
    },
    {
      path: 'internal/hubs/http/http.go',
      language: 'go',
      summary: 'HTTP/HTTPS CONNECT proxy listener and outbound proxy client.',
      content: httpHubGo,
    },
    {
      path: 'internal/hubs/forwarder/forwarder.go',
      language: 'go',
      summary: 'TCP port forwarder Hub piping inbound connections through nextHub.Dial.',
      content: forwarderGo,
    },
    {
      path: 'internal/hubs/router/router.go',
      language: 'go',
      summary: 'Rule-based splitting Hub (domain suffix, keyword, CIDR, exact IP).',
      content: routerGo,
    },
    {
      path: 'internal/hubs/ssh/ssh.go',
      language: 'go',
      summary: 'Pure-Go SSH channel tunnel adapter chained over nextHub.Dial.',
      content: sshGo,
    },
    {
      path: 'internal/hubs/wireguard/wireguard.go',
      language: 'go',
      summary: 'Userspace WireGuard + gVisor netstack adapter chained over nextHub.Dial.',
      content: wireguardGo,
    },
    {
      path: 'internal/hubs/proxycore/proxycore.go',
      language: 'go',
      summary: 'Independent adapter Hubs for VLESS, VMess, Shadowsocks, and Trojan.',
      content: proxycoreGo,
    },
    {
      path: 'configs/topology.nknot',
      language: 'json',
      summary: 'Live .nknot JSON topology generated from the active canvas.',
      content: serializeToNknotJson(doc),
    },
    {
      path: 'configs/example.yaml',
      language: 'yaml',
      summary: 'Live declarative YAML projection of the active canvas.',
      content: serializeToYaml(doc),
    },
    {
      path: '.github/workflows/ci.yml',
      language: 'yaml',
      summary: 'Unified GitHub Actions CI workflow (Go vet/test/cross-compile + Studio build).',
      content: ciYml,
    },
    {
      path: '.github/workflows/release.yml',
      language: 'yaml',
      summary: 'Unified GitHub Actions Release workflow (nknotd binaries + Studio archive).',
      content: releaseYml,
    },
  ];
}
