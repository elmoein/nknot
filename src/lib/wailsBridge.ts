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

interface WailsGoBindings {
  main?: {
    App?: {
      GetPlatform: () => Promise<string>;
      ValidateConfig: (configJSON: string) => Promise<void>;
      StartEngine: (configJSON: string) => Promise<void>;
      StopEngine: () => Promise<void>;
      GetEngineStatus: () => Promise<WailsEngineStatus>;
      OpenNknotFile: () => Promise<WailsFilePayload>;
      SaveNknotFile: (suggestedName: string, content: string) => Promise<string>;
      SaveTextFile: (suggestedName: string, content: string) => Promise<string>;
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

export async function wailsGetPlatform(): Promise<string | null> {
  const app = getApp();
  if (!app) return null;
  return app.GetPlatform();
}

export async function wailsStartEngine(configJSON: string): Promise<void> {
  const app = getApp();
  if (!app) {
    throw new Error('Native Go engine requires the Wails desktop app (run: wails dev or make build-macos).');
  }
  await app.StartEngine(configJSON);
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

export async function wailsOpenNknotFile(): Promise<WailsFilePayload | null> {
  const app = getApp();
  if (!app) return null;
  return app.OpenNknotFile();
}

export async function wailsSaveNknotFile(
  suggestedName: string,
  content: string
): Promise<{ handled: boolean; filename: string; cancelled: boolean }> {
  const app = getApp();
  if (!app) return { handled: false, filename: suggestedName, cancelled: false };
  const name = await app.SaveNknotFile(suggestedName, content);
  return { handled: true, filename: name, cancelled: name === '' };
}
