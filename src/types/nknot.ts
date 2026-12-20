export type HubType =
  | 'vless'
  | 'vmess'
  | 'shadowsocks'
  | 'trojan'
  | 'wireguard'
  | 'socks5'
  | 'http'
  | 'direct'
  | 'forwarder'
  | 'ssh'
  | 'router';

export type ThemePreference = 'system' | 'light' | 'dark';

export type WorkspaceTab = 'canvas' | 'validation' | 'config';

export interface RouterRule {
  id: string;
  matchType: 'domain_suffix' | 'domain_keyword' | 'cidr' | 'ip_exact';
  pattern: string;
  target: string;
}

export interface VlessConfig {
  server: string;
  port: number;
  uuid: string;
  flow: '' | 'xtls-rprx-vision' | 'xtls-rprx-vision-udp443';
  security: 'reality' | 'tls' | 'none';
  transport: 'tcp' | 'ws' | 'grpc' | 'xhttp';
  sni: string;
  publicKey: string;
  shortId: string;
  fingerprint: 'chrome' | 'firefox' | 'safari' | 'randomized';
  path: string;
  serviceName: string;
}

export interface VmessConfig {
  server: string;
  port: number;
  uuid: string;
  alterId: number;
  cipher: 'auto' | 'aes-128-gcm' | 'chacha20-poly1305' | 'zero';
  security: 'tls' | 'none';
  transport: 'tcp' | 'ws' | 'grpc';
  sni: string;
  path: string;
  serviceName: string;
}

export interface ShadowsocksConfig {
  server: string;
  port: number;
  method:
    | '2022-blake3-aes-128-gcm'
    | '2022-blake3-aes-256-gcm'
    | '2022-blake3-chacha20-poly1305'
    | 'aes-256-gcm'
    | 'aes-128-gcm'
    | 'chacha20-ietf-poly1305';
  password: string;
  udp: boolean;
}

export interface TrojanConfig {
  server: string;
  port: number;
  password: string;
  sni: string;
  alpn: string;
  transport: 'tcp' | 'ws' | 'grpc';
  path: string;
  skipCertVerify: boolean;
}

export interface WireGuardConfig {
  privateKey: string;
  address: string;
  dns: string;
  mtu: number;
  peerPublicKey: string;
  presharedKey: string;
  endpoint: string;
  allowedIps: string;
  persistentKeepalive: number;
}

export interface Socks5Config {
  mode: 'inbound' | 'outbound' | 'relay';
  upstreamServer: string;
  upstreamPort: number;
  username: string;
  password: string;
  allowUdp: boolean;
}

export interface HttpConfig {
  mode: 'inbound' | 'outbound' | 'relay';
  upstreamServer: string;
  upstreamPort: number;
  username: string;
  password: string;
  useTls: boolean;
}

export interface DirectConfig {
  bindInterface: string;
  timeoutSeconds: number;
  preferIpv4: boolean;
}

export interface ForwarderConfig {
  network: 'tcp' | 'udp' | 'tcp+udp';
  targetAddress: string;
  timeoutSeconds: number;
}

export interface SshConfig {
  server: string;
  port: number;
  username: string;
  authMethod: 'private_key' | 'password';
  password: string;
  privateKeyPath: string;
  keepaliveSeconds: number;
}

export interface RouterConfig {
  defaultTarget: string;
  rules: RouterRule[];
}

export type HubProtocolConfig =
  | VlessConfig
  | VmessConfig
  | ShadowsocksConfig
  | TrojanConfig
  | WireGuardConfig
  | Socks5Config
  | HttpConfig
  | DirectConfig
  | ForwarderConfig
  | SshConfig
  | RouterConfig;

export interface HubNode {
  id: string;
  type: HubType;
  label: string;
  /** Optional inbound listener address (e.g., "0.0.0.0:1080" or "127.0.0.1:1081"). */
  listen: string;
  /** Next layer Hub ID that connects exclusively through this Hub (provider -> consumer). */
  next: string;
  /** Canvas node position in graph coordinate space. */
  position: {
    x: number;
    y: number;
  };
  /** Protocol-specific parameters. */
  config: HubProtocolConfig;
}

export interface NknotDocument {
  schemaVersion: '1.0';
  name: string;
  description: string;
  api: {
    listen: string;
    transport: 'tcp' | 'unix';
    unixSocketPath: string;
    authToken: string;
  };
  targetPlatform: 'darwin/arm64' | 'darwin/amd64' | 'linux/amd64' | 'linux/arm64' | 'windows/amd64';
  hubs: HubNode[];
  updatedAt: string;
}

/** Stored in ~/.nknot/nknot.config — user preferences only. */
export interface UserConfig {
  schemaVersion: '1.0';
  theme: ThemePreference;
  activeChainId: string;
  targetPlatform: 'darwin/arm64' | 'darwin/amd64' | 'linux/amd64' | 'linux/arm64' | 'windows/amd64';
  updatedAt: string;
}

/** Stored in ~/.nknot/hubs/<id>.json — reusable hub definition without chain wiring. */
export interface HubDefinition {
  id: string;
  type: HubType;
  label: string;
  listen: string;
  config: HubProtocolConfig;
}

/** A hub placement and its outbound wiring inside a chain. */
export interface ChainNodeLink {
  hubId: string;
  next: string;
  position: {
    x: number;
    y: number;
  };
  routerDefaultTarget?: string;
  routerRuleTargets?: Record<string, string>;
}

/** Stored in ~/.nknot/chains/<id>.json — defines how hubs connect together. */
export interface ChainDefinition {
  id: string;
  name: string;
  description: string;
  active: boolean;
  nodes: ChainNodeLink[];
  updatedAt: string;
}

/** Complete synchronized workspace loaded from ~/.nknot/. */
export interface WorkspaceState {
  storePath: string;
  config: UserConfig;
  hubs: HubDefinition[];
  chains: ChainDefinition[];
}

export type HubHealthStatus = 'ok' | 'fail' | 'warn' | 'testing';

export interface HubProbeResult {
  hubId: string;
  status: HubHealthStatus;
  latencyMs: number;
  message: string;
  checkedAt: string;
}

export type ValidationSeverity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  id: string;
  severity: ValidationSeverity;
  code:
    | 'CYCLE_DETECTED'
    | 'DUPLICATE_ID'
    | 'DUPLICATE_LISTEN'
    | 'INVALID_LISTEN'
    | 'MISSING_TARGET'
    | 'SELF_REFERENCE'
    | 'MISSING_FIELD'
    | 'NO_EXIT_HUB'
    | 'NO_LISTENER'
    | 'UNREACHABLE_FROM_ENTRY'
    | 'ENGINE_STUB';
  message: string;
  detail: string;
  hubIds: string[];
}

export interface ValidationReport {
  isValid: boolean;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  cycles: string[][];
  cycleHubIds: Set<string>;
  cycleEdgeKeys: Set<string>;
  issues: ValidationIssue[];
  entryHubIds: string[];
  exitHubIds: string[];
  listenerCount: number;
  chainDepth: number;
}

export interface GraphEdge {
  key: string;
  from: string;
  to: string;
  label?: string;
  kind: 'next' | 'route' | 'default';
  ruleId?: string;
}
