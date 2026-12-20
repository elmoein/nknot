import type {
  ChainDefinition,
  HubDefinition,
  HubProbeResult,
  UserConfig,
  WorkspaceState,
} from '../types/nknot';

export interface WailsHubStats {
  id: string;
  type: string;
  listen: string;
  next: string;
  bytesIn: number;
  bytesOut: number;
  activeConns: number;
}

export interface WailsEngineStatus {
  running: boolean;
  error: string;
  stats: WailsHubStats[];
}

export interface WailsFilePayload {
  filename: string;
  path: string;
  content: string;
  cancelled: boolean;
}

export interface WailsCoreInfo {
  installed: boolean;
  path: string;
  version: string;
  binDir: string;
  running: boolean;
  error: string;
  logs: string;
}

interface WailsGoBindings {
  main?: {
    App?: {
      GetPlatform: () => Promise<string>;
      GetStorePath: () => Promise<string>;
      LoadWorkspace: () => Promise<WorkspaceState>;
      SaveUserConfig: (configJSON: string) => Promise<void>;
      SaveHub: (hubJSON: string) => Promise<void>;
      DeleteHub: (id: string) => Promise<void>;
      SaveChain: (chainJSON: string) => Promise<void>;
      DeleteChain: (id: string) => Promise<void>;
      SetChainActive: (chainId: string, active: boolean) => Promise<void>;
      StartEngine: () => Promise<void>;
      StopEngine: () => Promise<void>;
      GetEngineStatus: () => Promise<WailsEngineStatus>;
      ProbeHub: (hubJSON: string) => Promise<HubProbeResult>;
      ProbeAllHubs: () => Promise<HubProbeResult[]>;
      ExportChainYAML: (suggestedName: string, yamlContent: string) => Promise<string>;
      ImportChainYAML: () => Promise<WailsFilePayload>;
      OpenTextFile: (title: string, pattern: string) => Promise<WailsFilePayload>;
      SaveTextFile: (suggestedName: string, content: string) => Promise<string>;
      GetCoreInfo: () => Promise<WailsCoreInfo>;
      UpdateSingBoxCore: () => Promise<WailsCoreInfo>;
      ExportSingBoxConfig: () => Promise<string>;
    };
  };
}

declare global {
  interface Window {
    go?: WailsGoBindings;
  }
}

function getApp() {
  return typeof window !== 'undefined' ? window.go?.main?.App ?? null : null;
}

export function isWailsRuntime(): boolean {
  return getApp() !== null;
}

export async function wailsLoadWorkspace(): Promise<WorkspaceState | null> {
  const app = getApp();
  if (!app) return null;
  return app.LoadWorkspace();
}

export async function wailsSaveUserConfig(cfg: UserConfig): Promise<boolean> {
  const app = getApp();
  if (!app) return false;
  await app.SaveUserConfig(JSON.stringify(cfg));
  return true;
}

export async function wailsSaveHub(hub: HubDefinition): Promise<boolean> {
  const app = getApp();
  if (!app) return false;
  await app.SaveHub(JSON.stringify(hub));
  return true;
}

export async function wailsDeleteHub(id: string): Promise<boolean> {
  const app = getApp();
  if (!app) return false;
  await app.DeleteHub(id);
  return true;
}

export async function wailsSaveChain(chain: ChainDefinition): Promise<boolean> {
  const app = getApp();
  if (!app) return false;
  await app.SaveChain(JSON.stringify(chain));
  return true;
}

export async function wailsDeleteChain(id: string): Promise<boolean> {
  const app = getApp();
  if (!app) return false;
  await app.DeleteChain(id);
  return true;
}

export async function wailsSetChainActive(chainId: string, active: boolean): Promise<boolean> {
  const app = getApp();
  if (!app) return false;
  await app.SetChainActive(chainId, active);
  return true;
}

export async function wailsStartEngine(): Promise<void> {
  const app = getApp();
  if (!app) {
    throw new Error('Native Go engine runs inside the Wails desktop app (run: wails dev or make wails-build-darwin-arm64).');
  }
  await app.StartEngine();
}

export async function wailsStopEngine(): Promise<void> {
  const app = getApp();
  if (!app) return;
  await app.StopEngine();
}

export async function wailsGetEngineStatus(): Promise<WailsEngineStatus | null> {
  const app = getApp();
  if (!app) return null;
  return app.GetEngineStatus();
}

export async function wailsExportChainYaml(
  suggestedName: string,
  yamlContent: string
): Promise<{ handled: boolean; filename: string; cancelled: boolean }> {
  const app = getApp();
  if (!app) return { handled: false, filename: suggestedName, cancelled: false };
  const name = await app.ExportChainYAML(suggestedName, yamlContent);
  return { handled: true, filename: name, cancelled: name === '' };
}

export async function wailsImportChainYaml(): Promise<WailsFilePayload | null> {
  const app = getApp();
  if (!app) return null;
  return app.ImportChainYAML();
}

export async function wailsOpenTextFile(
  title: string,
  pattern: string
): Promise<WailsFilePayload | null> {
  const app = getApp();
  if (!app) return null;
  return app.OpenTextFile(title, pattern);
}

export async function wailsProbeHub(hub: HubDefinition): Promise<HubProbeResult> {
  const app = getApp();
  if (!app) {
    throw new Error('Live Hub checks run inside the Wails desktop app (browsers cannot open raw TCP/UDP sockets).');
  }
  return app.ProbeHub(JSON.stringify(hub));
}

export async function wailsProbeAllHubs(): Promise<HubProbeResult[]> {
  const app = getApp();
  if (!app) {
    throw new Error('Live Hub checks run inside the Wails desktop app (browsers cannot open raw TCP/UDP sockets).');
  }
  return app.ProbeAllHubs();
}

export async function wailsGetCoreInfo(): Promise<WailsCoreInfo | null> {
  const app = getApp();
  if (!app) return null;
  return app.GetCoreInfo();
}

export async function wailsUpdateSingBoxCore(): Promise<WailsCoreInfo> {
  const app = getApp();
  if (!app) {
    throw new Error('Installing or updating sing-box runs inside the Wails desktop app.');
  }
  return app.UpdateSingBoxCore();
}

export async function wailsExportSingBoxConfig(): Promise<string> {
  const app = getApp();
  if (!app) {
    throw new Error('Generated sing-box config preview is available inside the Wails desktop app.');
  }
  return app.ExportSingBoxConfig();
}
