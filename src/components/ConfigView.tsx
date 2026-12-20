import { Check, Copy, Download, Folder, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import { exportChainToYaml } from '../lib/chainYaml';
import { PROTOCOL_MAP } from '../lib/protocols';
import type {
  ChainDefinition,
  HubDefinition,
  ThemePreference,
  UserConfig,
} from '../types/nknot';

interface ConfigViewProps {
  storePath: string;
  userConfig: UserConfig;
  chains: ChainDefinition[];
  currentChain: ChainDefinition | null;
  hubs: HubDefinition[];
  activeChainByHub: Map<string, ChainDefinition>;
  onUpdateUserConfig: (patch: Partial<Pick<UserConfig, 'theme' | 'targetPlatform'>>) => void;
  onUpdateChainMeta: (
    chainId: string,
    patch: Partial<Pick<ChainDefinition, 'name' | 'description'>>
  ) => void;
  onImportChainYaml: () => void;
  onExportChainYaml: () => void;
  onNotify: (message: string, kind?: 'ok' | 'error') => void;
}

export function ConfigView({
  storePath,
  userConfig,
  chains,
  currentChain,
  hubs,
  activeChainByHub,
  onUpdateUserConfig,
  onUpdateChainMeta,
  onImportChainYaml,
  onExportChainYaml,
  onNotify,
}: ConfigViewProps) {
  const [section, setSection] = useState<'user' | 'chain' | 'hubs'>('user');
  const [copied, setCopied] = useState(false);

  const userConfigJson = useMemo(
    () => JSON.stringify(userConfig, null, 2) + '\n',
    [userConfig]
  );

  const chainYaml = useMemo(
    () => (currentChain ? exportChainToYaml(currentChain, hubs) : '# Select a chain first.\n'),
    [currentChain, hubs]
  );

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      onNotify(`Copied ${label} to clipboard.`);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      onNotify('Clipboard access was denied.', 'error');
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-slate-950">
      <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Configuration &amp; Storage
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              All settings auto-sync directly with{' '}
              <code className="font-mono text-xs">{storePath}/</code> (no manual save needed).
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg shrink-0">
            {(
              [
                { id: 'user', label: 'nknot.config' },
                { id: 'chain', label: 'Chain YAML' },
                { id: 'hubs', label: `Hubs (${hubs.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  section === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Directory structure overview */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
          <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs font-mono font-semibold text-slate-900 dark:text-slate-100">
              <Folder className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>{storePath}/nknot.config</span>
            </div>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              User preferences only (theme, active chain selection, target platform).
            </p>
          </div>
          <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs font-mono font-semibold text-slate-900 dark:text-slate-100">
              <Folder className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>{storePath}/chains/</span>
            </div>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {chains.length} saved {chains.length === 1 ? 'chain' : 'chains'} storing hub-to-hub connections and active state.
            </p>
          </div>
          <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs font-mono font-semibold text-slate-900 dark:text-slate-100">
              <Folder className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <span>{storePath}/hubs/</span>
            </div>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {hubs.length} reusable {hubs.length === 1 ? 'hub' : 'hubs'}. Each hub can be active in only one chain at a time.
            </p>
          </div>
        </div>

        {section === 'user' ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="user-theme"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Appearance theme
                </label>
                <select
                  id="user-theme"
                  value={userConfig.theme}
                  onChange={(e) =>
                    onUpdateUserConfig({ theme: e.target.value as ThemePreference })
                  }
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                >
                  <option value="system">system (match OS)</option>
                  <option value="light">light</option>
                  <option value="dark">dark</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="user-target"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Default target platform
                </label>
                <select
                  id="user-target"
                  value={userConfig.targetPlatform}
                  onChange={(e) =>
                    onUpdateUserConfig({
                      targetPlatform: e.target.value as UserConfig['targetPlatform'],
                    })
                  }
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                >
                  <option value="darwin/arm64">darwin/arm64 (macOS Apple Silicon)</option>
                  <option value="darwin/amd64">darwin/amd64 (macOS Intel)</option>
                  <option value="linux/amd64">linux/amd64</option>
                  <option value="linux/arm64">linux/arm64</option>
                  <option value="windows/amd64">windows/amd64</option>
                </select>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                <div className="text-xs font-mono text-slate-600 dark:text-slate-400 truncate">
                  {storePath}/nknot.config
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void handleCopy(userConfigJson, 'nknot.config');
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="p-4 font-mono text-xs leading-6 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-auto">
                <code>{userConfigJson}</code>
              </pre>
            </div>
          </div>
        ) : null}

        {section === 'chain' ? (
          <div className="space-y-4">
            {currentChain ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="chain-name"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Active chain name
                  </label>
                  <input
                    id="chain-name"
                    type="text"
                    value={currentChain.name}
                    onChange={(e) => onUpdateChainMeta(currentChain.id, { name: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="chain-desc"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Description
                  </label>
                  <input
                    id="chain-desc"
                    type="text"
                    value={currentChain.description}
                    onChange={(e) =>
                      onUpdateChainMeta(currentChain.id, { description: e.target.value })
                    }
                    className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                  />
                </div>
              </div>
            ) : null}

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                <div className="text-xs font-mono text-slate-600 dark:text-slate-400 truncate">
                  {currentChain ? `${currentChain.id}.chain.yaml` : 'chain.yaml'} · bundles chain links + all hub configs
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={onImportChainYaml}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Import YAML</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void handleCopy(chainYaml, 'Chain YAML');
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onExportChainYaml}
                    disabled={!currentChain}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-45 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Export Chain YAML</span>
                  </button>
                </div>
              </div>
              <pre className="w-full h-[460px] p-4 font-mono text-xs leading-6 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-auto">
                <code>{chainYaml}</code>
              </pre>
            </div>
          </div>
        ) : null}

        {section === 'hubs' ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-600 dark:text-slate-400">
              {storePath}/hubs/*.json
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {hubs.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-400 text-center">
                  No hubs created yet.
                </div>
              ) : (
                hubs.map((hub) => {
                  const activeOwner = activeChainByHub.get(hub.id);
                  return (
                    <div
                      key={hub.id}
                      className="px-4 py-3 flex items-center justify-between gap-4 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {hub.label}
                        </div>
                        <div className="font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {hub.id}.json · {PROTOCOL_MAP[hub.type].shortName}
                          {hub.listen ? ` · listen ${hub.listen}` : ''}
                        </div>
                      </div>
                      <div className="shrink-0 font-mono text-[11px]">
                        {activeOwner ? (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            Active in {activeOwner.name}
                          </span>
                        ) : (
                          <span className="text-slate-400">Inactive</span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
