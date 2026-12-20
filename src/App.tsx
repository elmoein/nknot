import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfigView } from './components/ConfigView';
import { HubCanvas } from './components/HubCanvas';
import { HubInspector } from './components/HubInspector';
import { HubPalette } from './components/HubPalette';
import { ImportUriModal } from './components/ImportUriModal';
import { ShareHubModal } from './components/ShareHubModal';
import { TopBar } from './components/TopBar';
import { ValidationView } from './components/ValidationView';
import { exportChainToYaml, importChainFromYaml } from './lib/chainYaml';
import { TOPOLOGY_PRESETS } from './lib/presets';
import { PROTOCOL_MAP } from './lib/protocols';
import { exportHubShareUri, type ParsedHubDraft } from './lib/shareUri';
import {
  exportChainYamlToDisk,
  openChainYamlFromDisk,
  saveThemePreference,
} from './lib/storage';
import { buildEdges, traceFromHub, validateTopology } from './lib/validator';
import {
  isWailsRuntime,
  wailsDeleteChain,
  wailsDeleteHub,
  wailsGetEngineStatus,
  wailsLoadWorkspace,
  wailsProbeAllHubs,
  wailsProbeHub,
  wailsSaveChain,
  wailsSaveHub,
  wailsSaveUserConfig,
  wailsStartEngine,
  wailsStopEngine,
  type WailsHubStats,
} from './lib/wailsBridge';
import {
  buildChainValidationDoc,
  createStarterWorkspace,
  findActiveHubConflicts,
  getHubActiveChainMap,
  loadWorkspaceFromLocalStorage,
  materializeChainHubs,
  saveWorkspaceToLocalStorage,
  slugifyId,
} from './lib/workspace';
import type {
  ChainDefinition,
  ChainNodeLink,
  GraphEdge,
  HubDefinition,
  HubNode,
  HubProbeResult,
  HubProtocolConfig,
  HubType,
  RouterConfig,
  ThemePreference,
  UserConfig,
  WorkspaceState,
  WorkspaceTab,
} from './types/nknot';

const MAX_HISTORY = 40;

function generateUniqueHubId(hubs: HubDefinition[], type: HubType): string {
  const existing = new Set(hubs.map((h) => h.id));
  const base = type === 'shadowsocks' ? 'ss' : type === 'wireguard' ? 'wg' : type;
  let counter = 1;
  while (existing.has(`${base}-${counter}`)) {
    counter += 1;
  }
  return `${base}-${counter}`;
}

function generateUniqueChainId(chains: ChainDefinition[], baseName: string): string {
  const existing = new Set(chains.map((c) => c.id));
  const base = slugifyId(baseName, 'chain');
  if (!existing.has(base)) return base;
  let counter = 2;
  while (existing.has(`${base}-${counter}`)) {
    counter += 1;
  }
  return `${base}-${counter}`;
}

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceState>(
    () => loadWorkspaceFromLocalStorage() ?? createStarterWorkspace()
  );
  const [hydrated, setHydrated] = useState(false);
  const [history, setHistory] = useState<WorkspaceState[]>([]);
  const [future, setFuture] = useState<WorkspaceState[]>([]);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('canvas');
  const [selectedHubId, setSelectedHubId] = useState<string | null>(null);
  const [selectedEdgeKey, setSelectedEdgeKey] = useState<string | null>(null);
  const [traceStartId, setTraceStartId] = useState<string | null>(null);
  const [engineRunning, setEngineRunning] = useState(false);
  const [engineBusy, setEngineBusy] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [shareHubId, setShareHubId] = useState<string | null>(null);
  const [hubHealth, setHubHealth] = useState<Record<string, HubProbeResult>>({});
  const [engineStats, setEngineStats] = useState<Record<string, WailsHubStats>>({});
  const [checkingAll, setCheckingAll] = useState(false);
  const [toast, setToast] = useState<{ message: string; kind: 'ok' | 'error' } | null>(null);

  const chainImportInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const prevSnapshotRef = useRef<{
    configJson: string;
    hubs: Map<string, string>;
    chains: Map<string, string>;
  } | null>(null);

  const notify = useCallback((message: string, kind: 'ok' | 'error' = 'ok') => {
    setToast({ message, kind });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  // Load workspace from native ~/.nknot/ store on startup (inside Wails)
  useEffect(() => {
    let active = true;
    const boot = async () => {
      if (isWailsRuntime()) {
        try {
          const snap = await wailsLoadWorkspace();
          if (!active) return;
          if (snap && (snap.chains.length > 0 || snap.hubs.length > 0)) {
            const activeId =
              snap.config.activeChainId &&
              snap.chains.some((c) => c.id === snap.config.activeChainId)
                ? snap.config.activeChainId
                : snap.chains[0]?.id ?? '';
            setWorkspace({
              storePath: snap.storePath || '~/.nknot',
              config: { ...snap.config, activeChainId: activeId },
              hubs: snap.hubs,
              chains: snap.chains,
            });
            setSelectedHubId(snap.chains[0]?.nodes[0]?.hubId ?? null);
          } else {
            // Seed starter workspace directly into ~/.nknot/
            const starter = createStarterWorkspace();
            starter.storePath = snap?.storePath || '~/.nknot';
            await wailsSaveUserConfig(starter.config);
            for (const h of starter.hubs) {
              await wailsSaveHub(h);
            }
            for (const c of starter.chains) {
              await wailsSaveChain(c);
            }
            if (!active) return;
            setWorkspace(starter);
            setSelectedHubId(starter.chains[0]?.nodes[0]?.hubId ?? null);
          }
        } catch (err) {
          if (active) {
            notify(
              `Failed to load ~/.nknot/: ${err instanceof Error ? err.message : String(err)}`,
              'error'
            );
          }
        }
      } else {
        const local = loadWorkspaceFromLocalStorage() ?? createStarterWorkspace();
        setSelectedHubId(
          local.chains.find((c) => c.id === local.config.activeChainId)?.nodes[0]?.hubId ??
            local.chains[0]?.nodes[0]?.hubId ??
            null
        );
      }
      if (active) setHydrated(true);
    };
    void boot();
    return () => {
      active = false;
    };
  }, [notify]);

  // Auto-sync every change to ~/.nknot/ (native Wails) AND localStorage (browser preview)
  useEffect(() => {
    if (!hydrated) return;
    saveWorkspaceToLocalStorage(workspace);

    if (!isWailsRuntime()) return;

    const nextConfigJson = JSON.stringify(workspace.config);
    const nextHubs = new Map(workspace.hubs.map((h) => [h.id, JSON.stringify(h)]));
    const nextChains = new Map(workspace.chains.map((c) => [c.id, JSON.stringify(c)]));

    const prev = prevSnapshotRef.current;
    prevSnapshotRef.current = {
      configJson: nextConfigJson,
      hubs: nextHubs,
      chains: nextChains,
    };
    if (!prev) return;

    const syncDisk = async () => {
      try {
        if (prev.configJson !== nextConfigJson) {
          await wailsSaveUserConfig(workspace.config);
        }
        for (const [id] of prev.hubs) {
          if (!nextHubs.has(id)) {
            await wailsDeleteHub(id);
          }
        }
        for (const h of workspace.hubs) {
          if (prev.hubs.get(h.id) !== nextHubs.get(h.id)) {
            await wailsSaveHub(h);
          }
        }
        for (const [id] of prev.chains) {
          if (!nextChains.has(id)) {
            await wailsDeleteChain(id);
          }
        }
        for (const c of workspace.chains) {
          if (prev.chains.get(c.id) !== nextChains.get(c.id)) {
            await wailsSaveChain(c);
          }
        }
      } catch (err) {
        notify(
          `Sync error: ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
      }
    };

    const timer = window.setTimeout(() => {
      void syncDisk();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [workspace, hydrated, notify]);

  // Sync Tailwind v4 .dark class with nknot.config theme preference
  useEffect(() => {
    const themePreference = workspace.config.theme;
    saveThemePreference(themePreference);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');

    const apply = () => {
      const shouldDark =
        themePreference === 'dark' || (themePreference === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', shouldDark);
    };

    apply();
    if (themePreference === 'system') {
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
  }, [workspace.config.theme]);

  const currentChain = useMemo(() => {
    return (
      workspace.chains.find((c) => c.id === workspace.config.activeChainId) ??
      workspace.chains[0] ??
      null
    );
  }, [workspace.chains, workspace.config.activeChainId]);

  const activeChainByHub = useMemo(
    () => getHubActiveChainMap(workspace.chains),
    [workspace.chains]
  );

  const canvasHubs = useMemo(
    () => materializeChainHubs(currentChain, workspace.hubs),
    [currentChain, workspace.hubs]
  );

  const validationDoc = useMemo(
    () => buildChainValidationDoc(currentChain, workspace.hubs, workspace.config),
    [currentChain, workspace.hubs, workspace.config]
  );

  const validation = useMemo(() => validateTopology(validationDoc), [validationDoc]);

  const traceState = useMemo(() => {
    if (!traceStartId || !canvasHubs.some((h) => h.id === traceStartId)) {
      return {
        activeStartId: null,
        nodeIds: [] as string[],
        edgeKeys: [] as string[],
        hasCycle: false,
        endedAt: null as string | null,
      };
    }
    const result = traceFromHub(canvasHubs, traceStartId);
    return {
      activeStartId: traceStartId,
      nodeIds: result.nodeIds,
      edgeKeys: result.edgeKeys,
      hasCycle: result.hasCycle,
      endedAt: result.endedAt,
    };
  }, [canvasHubs, traceStartId]);

  const commitWorkspace = useCallback(
    (updater: (prev: WorkspaceState) => WorkspaceState, recordHistory = true) => {
      setWorkspace((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        if (recordHistory) {
          setHistory((h) => [...h.slice(-(MAX_HISTORY - 1)), prev]);
          setFuture([]);
        }
        return next;
      });
    },
    []
  );

  const updateCurrentChain = useCallback(
    (updater: (chain: ChainDefinition) => ChainDefinition, recordHistory = true) => {
      commitWorkspace((prev) => {
        const targetId = prev.config.activeChainId || prev.chains[0]?.id;
        if (!targetId) return prev;
        return {
          ...prev,
          chains: prev.chains.map((c) =>
            c.id === targetId
              ? { ...updater(c), updatedAt: new Date().toISOString() }
              : c
          ),
        };
      }, recordHistory);
    },
    [commitWorkspace]
  );

  const handleUndo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setFuture((f) => [workspace, ...f.slice(0, MAX_HISTORY - 1)]);
      setWorkspace(previous);
      return h.slice(0, -1);
    });
  }, [workspace]);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setHistory((h) => [...h.slice(-(MAX_HISTORY - 1)), workspace]);
      setWorkspace(next);
      return f.slice(1);
    });
  }, [workspace]);

  const handleUpdateUserConfig = useCallback(
    (patch: Partial<Pick<UserConfig, 'theme' | 'targetPlatform'>>) => {
      commitWorkspace(
        (prev) => ({
          ...prev,
          config: {
            ...prev.config,
            ...patch,
            updatedAt: new Date().toISOString(),
          },
        }),
        false
      );
    },
    [commitWorkspace]
  );

  const handleSelectChain = useCallback(
    (chainId: string) => {
      commitWorkspace(
        (prev) => ({
          ...prev,
          config: {
            ...prev.config,
            activeChainId: chainId,
            updatedAt: new Date().toISOString(),
          },
        }),
        false
      );
      const nextChain = workspace.chains.find((c) => c.id === chainId);
      setSelectedHubId(nextChain?.nodes[0]?.hubId ?? null);
      setSelectedEdgeKey(null);
      setTraceStartId(null);
    },
    [commitWorkspace, workspace.chains]
  );

  const handleCreateChain = useCallback(() => {
    const id = generateUniqueChainId(workspace.chains, `chain-${workspace.chains.length + 1}`);
    const newChain: ChainDefinition = {
      id,
      name: `Chain ${workspace.chains.length + 1}`,
      description: '',
      active: false,
      nodes: [],
      updatedAt: new Date().toISOString(),
    };
    commitWorkspace((prev) => ({
      ...prev,
      chains: [...prev.chains, newChain],
      config: {
        ...prev.config,
        activeChainId: id,
        updatedAt: new Date().toISOString(),
      },
    }));
    setSelectedHubId(null);
    setSelectedEdgeKey(null);
    setTraceStartId(null);
    notify(`Created chain "${newChain.name}" in ~/.nknot/chains/${id}.json`);
  }, [workspace.chains, commitWorkspace, notify]);

  const handleDeleteChain = useCallback(
    (chainId: string) => {
      if (workspace.chains.length <= 1) {
        notify('Keep at least one chain in ~/.nknot/chains/.', 'error');
        return;
      }
      const target = workspace.chains.find((c) => c.id === chainId);
      commitWorkspace((prev) => {
        const remaining = prev.chains.filter((c) => c.id !== chainId);
        const nextActiveId =
          prev.config.activeChainId === chainId
            ? remaining[0]?.id ?? ''
            : prev.config.activeChainId;
        return {
          ...prev,
          chains: remaining,
          config: {
            ...prev.config,
            activeChainId: nextActiveId,
            updatedAt: new Date().toISOString(),
          },
        };
      });
      setSelectedHubId(null);
      setSelectedEdgeKey(null);
      notify(`Deleted chain "${target?.name ?? chainId}".`);
    },
    [workspace.chains, commitWorkspace, notify]
  );

  const handleToggleChainActive = useCallback(
    (chainId: string) => {
      const target = workspace.chains.find((c) => c.id === chainId);
      if (!target) return;

      if (target.active) {
        commitWorkspace((prev) => ({
          ...prev,
          chains: prev.chains.map((c) =>
            c.id === chainId ? { ...c, active: false, updatedAt: new Date().toISOString() } : c
          ),
        }));
        notify(`Deactivated chain "${target.name}".`);
        return;
      }

      const conflicts = findActiveHubConflicts(
        { ...target, active: true },
        workspace.chains
      );
      if (conflicts.length > 0) {
        const first = conflicts[0];
        notify(
          `Cannot activate "${target.name}": Hub "${first.hubId}" is already active in "${first.chainName}". Each Hub can be active in only one chain.`,
          'error'
        );
        return;
      }

      commitWorkspace((prev) => ({
        ...prev,
        chains: prev.chains.map((c) =>
          c.id === chainId ? { ...c, active: true, updatedAt: new Date().toISOString() } : c
        ),
      }));
      notify(`Activated chain "${target.name}".`);
    },
    [workspace.chains, commitWorkspace, notify]
  );

  const handleAddNewHubAt = useCallback(
    (type: HubType, x: number, y: number) => {
      if (!currentChain) return;
      const meta = PROTOCOL_MAP[type];
      let createdId = '';
      commitWorkspace((prev) => {
        createdId = generateUniqueHubId(prev.hubs, type);
        let defaultListen = meta.defaultListen;
        if (defaultListen) {
          const used = new Set(prev.hubs.map((h) => h.listen.trim()));
          if (used.has(defaultListen)) {
            const [host, portStr] = defaultListen.split(':');
            let port = Number(portStr) || 1080;
            while (used.has(`${host}:${port}`)) port += 1;
            defaultListen = `${host}:${port}`;
          }
        }
        const hubDef: HubDefinition = {
          id: createdId,
          type,
          label: meta.name,
          listen: defaultListen,
          config: meta.createDefaultConfig(),
        };
        const nodeLink: ChainNodeLink = {
          hubId: createdId,
          next: '',
          position: { x, y },
        };
        return {
          ...prev,
          hubs: [...prev.hubs, hubDef],
          chains: prev.chains.map((c) =>
            c.id === currentChain.id
              ? { ...c, nodes: [...c.nodes, nodeLink], updatedAt: new Date().toISOString() }
              : c
          ),
        };
      });
      if (createdId) {
        setSelectedHubId(createdId);
        setSelectedEdgeKey(null);
      }
    },
    [currentChain, commitWorkspace]
  );

  const handleAddExistingHubAt = useCallback(
    (hubId: string, x: number, y: number) => {
      if (!currentChain) return;
      if (currentChain.nodes.some((n) => n.hubId === hubId)) {
        setSelectedHubId(hubId);
        return;
      }
      const activeOwner = activeChainByHub.get(hubId);
      if (currentChain.active && activeOwner && activeOwner.id !== currentChain.id) {
        notify(
          `Hub "${hubId}" is already active in "${activeOwner.name}". Deactivate one chain first (each Hub can be active in only one chain).`,
          'error'
        );
        return;
      }
      updateCurrentChain((c) => ({
        ...c,
        nodes: [...c.nodes, { hubId, next: '', position: { x, y } }],
      }));
      setSelectedHubId(hubId);
      setSelectedEdgeKey(null);
      notify(`Added "${hubId}" to chain "${currentChain.name}".`);
    },
    [currentChain, activeChainByHub, updateCurrentChain, notify]
  );

  const handleMoveHub = useCallback(
    (id: string, x: number, y: number, commit: boolean) => {
      updateCurrentChain(
        (c) => ({
          ...c,
          nodes: c.nodes.map((n) => (n.hubId === id ? { ...n, position: { x, y } } : n)),
        }),
        commit
      );
    },
    [updateCurrentChain]
  );

  const handleConnect = useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      const fromDef = workspace.hubs.find((h) => h.id === fromId);
      if (!fromDef || fromDef.type === 'direct') return;

      if (fromDef.type === 'router') {
        const rc = fromDef.config as RouterConfig;
        if (!rc.defaultTarget) {
          commitWorkspace((prev) => ({
            ...prev,
            hubs: prev.hubs.map((h) =>
              h.id === fromId ? { ...h, config: { ...rc, defaultTarget: toId } } : h
            ),
            chains: prev.chains.map((c) =>
              c.id === currentChain?.id
                ? {
                    ...c,
                    nodes: c.nodes.map((n) =>
                      n.hubId === fromId ? { ...n, routerDefaultTarget: toId } : n
                    ),
                    updatedAt: new Date().toISOString(),
                  }
                : c
            ),
          }));
        } else {
          const ruleId = `rule-${Date.now().toString(36)}`;
          commitWorkspace((prev) => ({
            ...prev,
            hubs: prev.hubs.map((h) =>
              h.id === fromId
                ? {
                    ...h,
                    config: {
                      ...rc,
                      rules: [
                        ...rc.rules,
                        { id: ruleId, matchType: 'domain_suffix', pattern: '.example.org', target: toId },
                      ],
                    },
                  }
                : h
            ),
            chains: prev.chains.map((c) =>
              c.id === currentChain?.id
                ? {
                    ...c,
                    nodes: c.nodes.map((n) =>
                      n.hubId === fromId
                        ? {
                            ...n,
                            routerRuleTargets: { ...(n.routerRuleTargets ?? {}), [ruleId]: toId },
                          }
                        : n
                    ),
                    updatedAt: new Date().toISOString(),
                  }
                : c
            ),
          }));
        }
      } else {
        updateCurrentChain((c) => ({
          ...c,
          nodes: c.nodes.map((n) => (n.hubId === fromId ? { ...n, next: toId } : n)),
        }));
      }
      notify(`Connected ${fromId} → ${toId}`);
    },
    [workspace.hubs, currentChain?.id, commitWorkspace, updateCurrentChain, notify]
  );

  const handleDeleteEdge = useCallback(
    (edge: GraphEdge) => {
      const fromDef = workspace.hubs.find((h) => h.id === edge.from);
      if (fromDef?.type === 'router') {
        const rc = fromDef.config as RouterConfig;
        if (edge.kind === 'default') {
          updateCurrentChain((c) => ({
            ...c,
            nodes: c.nodes.map((n) =>
              n.hubId === edge.from ? { ...n, routerDefaultTarget: '' } : n
            ),
          }));
        } else if (edge.ruleId) {
          const rId = edge.ruleId;
          commitWorkspace((prev) => ({
            ...prev,
            hubs: prev.hubs.map((h) =>
              h.id === edge.from
                ? {
                    ...h,
                    config: {
                      ...rc,
                      rules: rc.rules.map((r) => (r.id === rId ? { ...r, target: '' } : r)),
                    },
                  }
                : h
            ),
            chains: prev.chains.map((c) =>
              c.id === currentChain?.id
                ? {
                    ...c,
                    nodes: c.nodes.map((n) =>
                      n.hubId === edge.from
                        ? {
                            ...n,
                            routerRuleTargets: { ...(n.routerRuleTargets ?? {}), [rId]: '' },
                          }
                        : n
                    ),
                    updatedAt: new Date().toISOString(),
                  }
                : c
            ),
          }));
        }
      } else {
        updateCurrentChain((c) => ({
          ...c,
          nodes: c.nodes.map((n) =>
            n.hubId === edge.from && n.next === edge.to ? { ...n, next: '' } : n
          ),
        }));
      }
      setSelectedEdgeKey(null);
      notify(`Disconnected ${edge.from} → ${edge.to}`);
    },
    [workspace.hubs, currentChain?.id, commitWorkspace, updateCurrentChain, notify]
  );

  const handleUpdateHub = useCallback(
    (id: string, patch: Partial<HubNode>) => {
      commitWorkspace((prev) => {
        const nextHubs = prev.hubs.map((h) => {
          if (h.id !== id) return h;
          return {
            ...h,
            ...(patch.label !== undefined ? { label: patch.label } : {}),
            ...(patch.listen !== undefined ? { listen: patch.listen } : {}),
            ...(patch.config !== undefined ? { config: patch.config } : {}),
          };
        });
        const nextChains =
          patch.next !== undefined
            ? prev.chains.map((c) =>
                c.id === prev.config.activeChainId
                  ? {
                      ...c,
                      nodes: c.nodes.map((n) =>
                        n.hubId === id ? { ...n, next: patch.next! } : n
                      ),
                      updatedAt: new Date().toISOString(),
                    }
                  : c
              )
            : prev.chains;
        return { ...prev, hubs: nextHubs, chains: nextChains };
      });
    },
    [commitWorkspace]
  );

  const handleRenameHub = useCallback(
    (oldId: string, newId: string): { error?: string } => {
      const cleaned = newId.trim();
      if (!cleaned) return { error: 'Hub ID cannot be empty.' };
      if (!/^[a-zA-Z0-9_-]+$/.test(cleaned)) {
        notify('Hub ID may only contain letters, numbers, hyphens, and underscores.', 'error');
        return { error: 'Invalid characters.' };
      }
      if (workspace.hubs.some((h) => h.id === cleaned && h.id !== oldId)) {
        notify(`A Hub with ID "${cleaned}" already exists in ~/.nknot/hubs/.`, 'error');
        return { error: 'Duplicate ID.' };
      }
      commitWorkspace((prev) => ({
        ...prev,
        hubs: prev.hubs.map((h) => {
          const updatedId = h.id === oldId ? cleaned : h.id;
          if (h.type === 'router') {
            const rc = h.config as RouterConfig;
            return {
              ...h,
              id: updatedId,
              config: {
                defaultTarget: rc.defaultTarget === oldId ? cleaned : rc.defaultTarget,
                rules: rc.rules.map((r) => (r.target === oldId ? { ...r, target: cleaned } : r)),
              },
            };
          }
          return { ...h, id: updatedId };
        }),
        chains: prev.chains.map((c) => ({
          ...c,
          nodes: c.nodes.map((n) => ({
            ...n,
            hubId: n.hubId === oldId ? cleaned : n.hubId,
            next: n.next === oldId ? cleaned : n.next,
            routerDefaultTarget:
              n.routerDefaultTarget === oldId ? cleaned : n.routerDefaultTarget,
            ...(n.routerRuleTargets
              ? {
                  routerRuleTargets: Object.fromEntries(
                    Object.entries(n.routerRuleTargets).map(([rk, tv]) => [
                      rk,
                      tv === oldId ? cleaned : tv,
                    ])
                  ),
                }
              : {}),
          })),
          updatedAt: new Date().toISOString(),
        })),
      }));
      setSelectedHubId(cleaned);
      if (traceStartId === oldId) setTraceStartId(cleaned);
      return {};
    },
    [workspace.hubs, commitWorkspace, notify, traceStartId]
  );

  const handleUpdateConfig = useCallback(
    (id: string, nextConfig: HubProtocolConfig) => {
      commitWorkspace((prev) => {
        const nextHubs = prev.hubs.map((h) => (h.id === id ? { ...h, config: nextConfig } : h));
        const target = prev.hubs.find((h) => h.id === id);
        if (target?.type !== 'router') {
          return { ...prev, hubs: nextHubs };
        }
        const rc = nextConfig as RouterConfig;
        const ruleTargets: Record<string, string> = {};
        for (const r of rc.rules) {
          ruleTargets[r.id] = r.target;
        }
        return {
          ...prev,
          hubs: nextHubs,
          chains: prev.chains.map((c) =>
            c.id === prev.config.activeChainId
              ? {
                  ...c,
                  nodes: c.nodes.map((n) =>
                    n.hubId === id
                      ? {
                          ...n,
                          routerDefaultTarget: rc.defaultTarget,
                          routerRuleTargets: ruleTargets,
                        }
                      : n
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : c
          ),
        };
      });
    },
    [commitWorkspace]
  );

  const handleDuplicateHub = useCallback(
    (id: string) => {
      const srcDef = workspace.hubs.find((h) => h.id === id);
      const srcNode = currentChain?.nodes.find((n) => n.hubId === id);
      if (!srcDef || !srcNode || !currentChain) return;
      const newId = generateUniqueHubId(workspace.hubs, srcDef.type);
      const cloneDef: HubDefinition = {
        ...srcDef,
        id: newId,
        label: `${srcDef.label} Copy`,
        listen: '',
        config: JSON.parse(JSON.stringify(srcDef.config)) as HubProtocolConfig,
      };
      const cloneLink: ChainNodeLink = {
        hubId: newId,
        next: '',
        position: { x: srcNode.position.x + 32, y: srcNode.position.y + 40 },
      };
      commitWorkspace((prev) => ({
        ...prev,
        hubs: [...prev.hubs, cloneDef],
        chains: prev.chains.map((c) =>
          c.id === currentChain.id
            ? { ...c, nodes: [...c.nodes, cloneLink], updatedAt: new Date().toISOString() }
            : c
        ),
      }));
      setSelectedHubId(newId);
      notify(`Cloned ${id} as ${newId}`);
    },
    [workspace.hubs, currentChain, commitWorkspace, notify]
  );

  const handleRemoveHubFromChain = useCallback(
    (id: string) => {
      updateCurrentChain((c) => ({
        ...c,
        nodes: c.nodes
          .filter((n) => n.hubId !== id)
          .map((n) => ({
            ...n,
            next: n.next === id ? '' : n.next,
            routerDefaultTarget: n.routerDefaultTarget === id ? '' : n.routerDefaultTarget,
          })),
      }));
      if (selectedHubId === id) setSelectedHubId(null);
      if (traceStartId === id) setTraceStartId(null);
      notify(`Removed "${id}" from chain (kept in ~/.nknot/hubs/).`);
    },
    [updateCurrentChain, selectedHubId, traceStartId, notify]
  );

  const handleLoadPreset = useCallback(
    (presetId: string) => {
      const preset = TOPOLOGY_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      const doc = preset.build();
      const chainId = generateUniqueChainId(workspace.chains, doc.name);
      const addedHubs: HubDefinition[] = [];
      const hubIdMap = new Map<string, string>();
      const workingHubs = [...workspace.hubs];

      for (const h of doc.hubs) {
        const finalId = workingHubs.some((x) => x.id === h.id)
          ? generateUniqueHubId(workingHubs, h.type)
          : h.id;
        hubIdMap.set(h.id, finalId);
        const def: HubDefinition = {
          id: finalId,
          type: h.type,
          label: h.label,
          listen: h.listen,
          config: h.config,
        };
        workingHubs.push(def);
        addedHubs.push(def);
      }

      const nodes: ChainNodeLink[] = doc.hubs.map((h) => ({
        hubId: hubIdMap.get(h.id)!,
        next: h.next ? hubIdMap.get(h.next) ?? '' : '',
        position: { ...h.position },
      }));

      const newChain: ChainDefinition = {
        id: chainId,
        name: preset.name,
        description: preset.description,
        active: false,
        nodes,
        updatedAt: new Date().toISOString(),
      };

      commitWorkspace((prev) => ({
        ...prev,
        hubs: [...prev.hubs, ...addedHubs],
        chains: [...prev.chains, newChain],
        config: {
          ...prev.config,
          activeChainId: chainId,
          updatedAt: new Date().toISOString(),
        },
      }));
      setSelectedHubId(nodes[0]?.hubId ?? null);
      setSelectedEdgeKey(null);
      setTraceStartId(null);
      notify(`Created chain from template: ${preset.name}`);
    },
    [workspace.chains, workspace.hubs, commitWorkspace, notify]
  );

  const handleClearCanvas = useCallback(() => {
    updateCurrentChain((c) => ({ ...c, nodes: [] }));
    setSelectedHubId(null);
    setSelectedEdgeKey(null);
    setTraceStartId(null);
    notify('Cleared links from current chain (hubs remain in ~/.nknot/hubs/).');
  }, [updateCurrentChain, notify]);

  const handleExportChainYaml = useCallback(async () => {
    if (!currentChain) return;
    const yamlContent = exportChainToYaml(currentChain, workspace.hubs);
    const res = await exportChainYamlToDisk(currentChain.id, yamlContent);
    if (res.cancelled) return;
    notify(`Exported single-file chain YAML: ${res.filename}`);
  }, [currentChain, workspace.hubs, notify]);

  const applyImportedChainYaml = useCallback(
    (yamlText: string, sourceLabel: string) => {
      const parsed = importChainFromYaml(yamlText);
      if (parsed.error || !parsed.chain || !parsed.hubs) {
        notify(parsed.error ?? 'Could not parse chain YAML.', 'error');
        return;
      }

      const incomingHubs = parsed.hubs;
      const incomingChain = parsed.chain;

      // Ensure unique chain ID if one with the same ID already exists.
      const finalChainId = generateUniqueChainId(workspace.chains, incomingChain.id);
      const nextChain: ChainDefinition = {
        ...incomingChain,
        id: finalChainId,
        active: false,
      };

      // Upsert all embedded hubs into ~/.nknot/hubs/
      const mergedMap = new Map(workspace.hubs.map((h) => [h.id, h]));
      for (const h of incomingHubs) {
        mergedMap.set(h.id, h);
      }

      const conflicts = findActiveHubConflicts(
        { ...nextChain, active: true },
        workspace.chains
      );

      commitWorkspace((prev) => ({
        ...prev,
        hubs: Array.from(mergedMap.values()),
        chains: [...prev.chains, nextChain],
        config: {
          ...prev.config,
          activeChainId: finalChainId,
          updatedAt: new Date().toISOString(),
        },
      }));

      setSelectedHubId(nextChain.nodes[0]?.hubId ?? null);
      setSelectedEdgeKey(null);
      setTraceStartId(null);
      setActiveTab('canvas');
      notify(
        conflicts.length > 0
          ? `Imported "${nextChain.name}" (${incomingHubs.length} hubs) from ${sourceLabel} as inactive (hub already active elsewhere).`
          : `Imported chain "${nextChain.name}" (${incomingHubs.length} hubs) from ${sourceLabel}.`
      );
    },
    [workspace.chains, workspace.hubs, commitWorkspace, notify]
  );

  const handleImportChainYaml = useCallback(async () => {
    const res = await openChainYamlFromDisk();
    if (res.cancelled) return;
    if (res.fallbackInput) {
      chainImportInputRef.current?.click();
      return;
    }
    if (res.content) {
      applyImportedChainYaml(res.content, res.filename ?? 'YAML');
    }
  }, [applyImportedChainYaml]);

  const handleBrowserChainYamlInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    applyImportedChainYaml(text, file.name);
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (inInput) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if (activeTab === 'canvas' && (e.key === 'Delete' || e.key === 'Backspace')) {
        if (selectedEdgeKey) {
          const edge = buildEdges(canvasHubs).find((ed) => ed.key === selectedEdgeKey);
          if (edge) handleDeleteEdge(edge);
        } else if (selectedHubId) {
          handleRemoveHubFromChain(selectedHubId);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTab,
    canvasHubs,
    selectedEdgeKey,
    selectedHubId,
    handleUndo,
    handleRedo,
    handleDeleteEdge,
    handleRemoveHubFromChain,
  ]);

  const handleToggleEngine = useCallback(async () => {
    if (!isWailsRuntime()) {
      notify(
        'Native Go engine runs inside the Wails desktop app (build with: make wails-build-darwin-arm64 or wails dev).',
        'error'
      );
      return;
    }
    setEngineBusy(true);
    try {
      if (engineRunning) {
        await wailsStopEngine();
        setEngineRunning(false);
        notify('Stopped embedded Nknot Hub engine.');
      } else {
        if (validation.errorCount > 0) {
          setActiveTab('validation');
          notify(
            `Fix ${validation.errorCount} validation error(s) before starting the engine.`,
            'error'
          );
          return;
        }
        await wailsStartEngine();
        setEngineRunning(true);
        notify('Started embedded Nknot Hub engine from active chains.');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setEngineBusy(false);
    }
  }, [engineRunning, notify, validation.errorCount]);

  const handleProbeHub = useCallback(
    async (hubId: string) => {
      const def = workspace.hubs.find((h) => h.id === hubId);
      if (!def) return;
      if (!isWailsRuntime()) {
        notify(
          'Live Hub checks run inside the Wails desktop app (browsers cannot open raw TCP/UDP sockets).',
          'error'
        );
        return;
      }
      setHubHealth((prev) => ({
        ...prev,
        [hubId]: {
          hubId,
          status: 'testing',
          latencyMs: 0,
          message: 'Checking connectivity…',
          checkedAt: new Date().toISOString(),
        },
      }));
      try {
        const result = await wailsProbeHub(def);
        setHubHealth((prev) => ({ ...prev, [hubId]: result }));
        notify(
          `${hubId}: ${result.status === 'ok' ? 'Working' : result.status === 'fail' ? 'Failed' : 'Issue'} — ${result.message}`,
          result.status === 'fail' ? 'error' : 'ok'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setHubHealth((prev) => ({
          ...prev,
          [hubId]: {
            hubId,
            status: 'fail',
            latencyMs: 0,
            message: msg,
            checkedAt: new Date().toISOString(),
          },
        }));
        notify(msg, 'error');
      }
    },
    [workspace.hubs, notify]
  );

  const handleProbeAllHubs = useCallback(async () => {
    if (!isWailsRuntime()) {
      notify(
        'Live Hub checks run inside the Wails desktop app (browsers cannot open raw TCP/UDP sockets).',
        'error'
      );
      return;
    }
    setCheckingAll(true);
    setHubHealth((prev) => {
      const next = { ...prev };
      for (const h of canvasHubs) {
        next[h.id] = {
          hubId: h.id,
          status: 'testing',
          latencyMs: 0,
          message: 'Checking…',
          checkedAt: new Date().toISOString(),
        };
      }
      return next;
    });
    try {
      const results = await wailsProbeAllHubs();
      const map: Record<string, HubProbeResult> = {};
      let okCount = 0;
      let failCount = 0;
      for (const r of results) {
        map[r.hubId] = r;
        if (r.status === 'ok') okCount += 1;
        if (r.status === 'fail') failCount += 1;
      }
      setHubHealth(map);
      notify(
        `Checked ${results.length} hubs: ${okCount} working, ${failCount} failed.`,
        failCount > 0 ? 'error' : 'ok'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setCheckingAll(false);
    }
  }, [canvasHubs, notify]);

  useEffect(() => {
    if (!isWailsRuntime()) return;
    let active = true;
    const sync = async () => {
      const status = await wailsGetEngineStatus();
      if (active && status) {
        setEngineRunning(status.running);
        const statsMap: Record<string, WailsHubStats> = {};
        for (const s of status.stats ?? []) {
          statsMap[s.id] = s;
        }
        setEngineStats(statsMap);
      }
    };
    void sync();
    const timer = window.setInterval(sync, 2500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const selectedHub = canvasHubs.find((h) => h.id === selectedHubId) ?? null;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <input
        ref={chainImportInputRef}
        type="file"
        accept=".yaml,.yml,application/x-yaml,text/yaml"
        className="hidden"
        onChange={(e) => {
          void handleBrowserChainYamlInput(e);
        }}
      />

      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        engineRunning={engineRunning}
        engineBusy={engineBusy}
        onToggleEngine={() => {
          void handleToggleEngine();
        }}
        errorCount={validation.errorCount}
      />

      <main className="flex-1 flex min-h-0 overflow-hidden">
        {activeTab === 'canvas' ? (
          <>
            <HubPalette
              onAddNewHub={(type) => {
                const offset = (canvasHubs.length % 5) * 40;
                handleAddNewHubAt(type, 160 + offset, 120 + offset);
              }}
              onOpenImportUri={() => setImportModalOpen(true)}
            />
            <HubCanvas
              chains={workspace.chains}
              currentChain={currentChain}
              hubs={canvasHubs}
              selectedHubId={selectedHubId}
              selectedEdgeKey={selectedEdgeKey}
              traceState={traceState}
              validation={validation}
              themePreference={workspace.config.theme}
              canUndo={history.length > 0}
              canRedo={future.length > 0}
              onSelectChain={handleSelectChain}
              onCreateChain={handleCreateChain}
              onDeleteChain={handleDeleteChain}
              onToggleChainActive={handleToggleChainActive}
              onSelectHub={setSelectedHubId}
              onSelectEdge={setSelectedEdgeKey}
              onMoveHub={handleMoveHub}
              onDropNewHub={handleAddNewHubAt}
              onDropExistingHub={handleAddExistingHubAt}
              onConnect={handleConnect}
              onDeleteEdge={handleDeleteEdge}
              onTraceFrom={setTraceStartId}
              onImportChainYaml={() => {
                void handleImportChainYaml();
              }}
              onExportChainYaml={() => {
                void handleExportChainYaml();
              }}
              onOpenImportUri={() => setImportModalOpen(true)}
              onCopyShareUri={async (id) => {
                const target = canvasHubs.find((h) => h.id === id);
                if (!target) return;
                const res = exportHubShareUri(target);
                if (!res.supported) {
                  notify(res.reason ?? 'This Hub cannot be exported as a share URI.', 'error');
                  return;
                }
                try {
                  await navigator.clipboard.writeText(res.value);
                  notify(`Copied ${res.formatLabel} for ${target.id}.`);
                } catch {
                  setShareHubId(id);
                  notify('Clipboard blocked — copy directly from the share dialog.', 'error');
                }
              }}
              onOpenShareQr={(id) => setShareHubId(id)}
              onDuplicateHub={handleDuplicateHub}
              onDeleteHub={handleRemoveHubFromChain}
              onLoadPreset={handleLoadPreset}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onClearCanvas={handleClearCanvas}
              onThemeChange={(theme: ThemePreference) => handleUpdateUserConfig({ theme })}
              onOpenValidation={() => setActiveTab('validation')}
              hubHealth={hubHealth}
              checkingAll={checkingAll}
              onProbeHub={(id) => {
                void handleProbeHub(id);
              }}
              onProbeAllHubs={() => {
                void handleProbeAllHubs();
              }}
            />
            <HubInspector
              hub={selectedHub}
              allHubs={canvasHubs}
              onClose={() => setSelectedHubId(null)}
              onUpdateHub={handleUpdateHub}
              onRenameHub={handleRenameHub}
              onUpdateConfig={handleUpdateConfig}
              onDuplicateHub={handleDuplicateHub}
              onDeleteHub={handleRemoveHubFromChain}
              onTraceFrom={(id) => {
                setTraceStartId(id);
                notify(`Tracing chain starting at ${id}`);
              }}
              onCopyShareUri={async (id) => {
                const target = canvasHubs.find((h) => h.id === id);
                if (!target) return;
                const res = exportHubShareUri(target);
                if (!res.supported) {
                  notify(res.reason ?? 'This Hub cannot be exported as a share URI.', 'error');
                  return;
                }
                try {
                  await navigator.clipboard.writeText(res.value);
                  notify(`Copied ${res.formatLabel} for ${target.id}.`);
                } catch {
                  setShareHubId(id);
                  notify('Clipboard blocked — copy directly from the share dialog.', 'error');
                }
              }}
              onOpenShareQr={(id) => setShareHubId(id)}
              health={selectedHub ? hubHealth[selectedHub.id] : undefined}
              stats={selectedHub ? engineStats[selectedHub.id] : undefined}
              onProbeHub={(id) => {
                void handleProbeHub(id);
              }}
            />
          </>
        ) : null}

        {activeTab === 'validation' ? (
          <ValidationView
            hubs={canvasHubs}
            report={validation}
            onJumpToHub={(id) => {
              setSelectedHubId(id);
              setActiveTab('canvas');
            }}
          />
        ) : null}

        {activeTab === 'config' ? (
          <ConfigView
            storePath={workspace.storePath}
            userConfig={workspace.config}
            chains={workspace.chains}
            currentChain={currentChain}
            hubs={workspace.hubs}
            activeChainByHub={activeChainByHub}
            onUpdateUserConfig={handleUpdateUserConfig}
            onUpdateChainMeta={(chainId, patch) => {
              commitWorkspace((prev) => ({
                ...prev,
                chains: prev.chains.map((c) =>
                  c.id === chainId
                    ? { ...c, ...patch, updatedAt: new Date().toISOString() }
                    : c
                ),
              }));
            }}
            onImportChainYaml={() => {
              void handleImportChainYaml();
            }}
            onExportChainYaml={() => {
              void handleExportChainYaml();
            }}
            onNotify={notify}
          />
        ) : null}
      </main>

      <ImportUriModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onNotify={notify}
        onImport={(items: ParsedHubDraft[]) => {
          let firstCreatedId = '';
          commitWorkspace((prev) => {
            const workingHubs = [...prev.hubs];
            const chainId = prev.config.activeChainId || prev.chains[0]?.id;
            const targetChain = prev.chains.find((c) => c.id === chainId);
            const maxY =
              targetChain && targetChain.nodes.length > 0
                ? Math.max(...targetChain.nodes.map((n) => n.position.y)) + 168
                : 120;

            const addedLinks: ChainNodeLink[] = items.map((item, idx) => {
              const id = generateUniqueHubId(workingHubs, item.type);
              const def: HubDefinition = {
                id,
                type: item.type,
                label: item.label,
                listen: item.listen,
                config: item.config,
              };
              workingHubs.push(def);
              if (idx === 0) firstCreatedId = id;
              const col = idx % 3;
              const row = Math.floor(idx / 3);
              return {
                hubId: id,
                next: '',
                position: {
                  x: 80 + col * 300,
                  y: maxY + row * 152,
                },
              };
            });

            return {
              ...prev,
              hubs: workingHubs,
              chains: prev.chains.map((c) =>
                c.id === chainId
                  ? {
                      ...c,
                      nodes: [...c.nodes, ...addedLinks],
                      updatedAt: new Date().toISOString(),
                    }
                  : c
              ),
            };
          });
          if (firstCreatedId) {
            setSelectedHubId(firstCreatedId);
            setSelectedEdgeKey(null);
            setActiveTab('canvas');
          }
          notify(
            `Imported ${items.length} ${items.length === 1 ? 'Hub' : 'Hubs'} into ~/.nknot/hubs/ and added to the current chain.`
          );
        }}
      />

      <ShareHubModal
        hub={canvasHubs.find((h) => h.id === shareHubId) ?? null}
        onClose={() => setShareHubId(null)}
        onNotify={notify}
      />

      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg text-xs font-medium shadow-lg border transition-opacity max-w-lg text-center ${
            toast.kind === 'error'
              ? 'bg-red-600 text-white border-red-700'
              : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-800 dark:border-slate-200'
          }`}
        >
          {toast.message}
        </div>
      ) : null}
    </div>
  );
}
