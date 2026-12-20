import JSZip from 'jszip';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfigView } from './components/ConfigView';
import { DaemonExportView } from './components/DaemonExportView';
import { HubCanvas } from './components/HubCanvas';
import { HubInspector } from './components/HubInspector';
import { HubPalette } from './components/HubPalette';
import { ImportUriModal } from './components/ImportUriModal';
import { ShareHubModal } from './components/ShareHubModal';
import { TopBar } from './components/TopBar';
import { ValidationView } from './components/ValidationView';
import { generateGoDaemonBundle } from './lib/goGenerator';
import { TOPOLOGY_PRESETS, createStarterDocument } from './lib/presets';
import { PROTOCOL_MAP } from './lib/protocols';
import { exportHubShareUri, type ParsedHubDraft } from './lib/shareUri';
import {
  clearActiveFileHandle,
  getActiveFileName,
  loadDraftFromStorage,
  loadThemePreference,
  openNknotFromDisk,
  saveDraftToStorage,
  saveNknotToDisk,
  saveThemePreference,
  triggerBlobDownload,
} from './lib/storage';
import {
  isWailsRuntime,
  wailsGetEngineStatus,
  wailsStartEngine,
  wailsStopEngine,
} from './lib/wailsBridge';
import { buildEdges, traceFromHub, validateTopology } from './lib/validator';
import { parseNknotJson, serializeToNknotJson } from './lib/yaml';
import type {
  GraphEdge,
  HubNode,
  HubProtocolConfig,
  HubType,
  NknotDocument,
  RouterConfig,
  ThemePreference,
  WorkspaceTab,
} from './types/nknot';

const MAX_HISTORY = 40;

function generateUniqueId(hubs: HubNode[], type: HubType): string {
  const existing = new Set(hubs.map((h) => h.id));
  const base = type === 'shadowsocks' ? 'ss' : type === 'wireguard' ? 'wg' : type;
  let counter = 1;
  while (existing.has(`${base}-${counter}`)) {
    counter += 1;
  }
  return `${base}-${counter}`;
}

export default function App() {
  const [doc, setDoc] = useState<NknotDocument>(() => loadDraftFromStorage() ?? createStarterDocument());
  const [history, setHistory] = useState<NknotDocument[]>([]);
  const [future, setFuture] = useState<NknotDocument[]>([]);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('canvas');
  const [selectedHubId, setSelectedHubId] = useState<string | null>(() => {
    const initial = loadDraftFromStorage() ?? createStarterDocument();
    return initial.hubs[0]?.id ?? null;
  });
  const [selectedEdgeKey, setSelectedEdgeKey] = useState<string | null>(null);
  const [traceStartId, setTraceStartId] = useState<string | null>(null);
  const [activeFileName, setActiveFileName] = useState<string | null>(() => getActiveFileName());
  const [isExporting, setIsExporting] = useState(false);
  const [engineRunning, setEngineRunning] = useState(false);
  const [engineBusy, setEngineBusy] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [shareHubId, setShareHubId] = useState<string | null>(null);

  const [themePreference, setThemePreference] = useState<ThemePreference>(() => loadThemePreference());
  const [toast, setToast] = useState<{ message: string; kind: 'ok' | 'error' } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((message: string, kind: 'ok' | 'error' = 'ok') => {
    setToast({ message, kind });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  // Sync Tailwind v4 .dark class with system preference or manual override
  useEffect(() => {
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
  }, [themePreference]);

  // Persist local draft automatically so refreshes never lose work
  useEffect(() => {
    saveDraftToStorage(doc);
  }, [doc]);

  const commitDoc = useCallback(
    (updater: (prev: NknotDocument) => NknotDocument) => {
      setDoc((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        setHistory((h) => [...h.slice(-(MAX_HISTORY - 1)), prev]);
        setFuture([]);
        return { ...next, updatedAt: new Date().toISOString() };
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setFuture((f) => [doc, ...f.slice(0, MAX_HISTORY - 1)]);
      setDoc(previous);
      return h.slice(0, -1);
    });
  }, [doc]);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setHistory((h) => [...h.slice(-(MAX_HISTORY - 1)), doc]);
      setDoc(next);
      return f.slice(1);
    });
  }, [doc]);

  const validation = useMemo(() => validateTopology(doc), [doc]);

  const traceState = useMemo(() => {
    if (!traceStartId || !doc.hubs.some((h) => h.id === traceStartId)) {
      return {
        activeStartId: null,
        nodeIds: [] as string[],
        edgeKeys: [] as string[],
        hasCycle: false,
        endedAt: null as string | null,
      };
    }
    const result = traceFromHub(doc.hubs, traceStartId);
    return {
      activeStartId: traceStartId,
      nodeIds: result.nodeIds,
      edgeKeys: result.edgeKeys,
      hasCycle: result.hasCycle,
      endedAt: result.endedAt,
    };
  }, [doc.hubs, traceStartId]);

  const handleAddHubAt = useCallback(
    (type: HubType, x: number, y: number) => {
      const meta = PROTOCOL_MAP[type];
      let createdId = '';
      commitDoc((prev) => {
        createdId = generateUniqueId(prev.hubs, type);
        // Avoid duplicate default listener ports automatically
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
        const node: HubNode = {
          id: createdId,
          type,
          label: meta.name,
          listen: defaultListen,
          next: '',
          position: { x, y },
          config: meta.createDefaultConfig(),
        };
        return { ...prev, hubs: [...prev.hubs, node] };
      });
      if (createdId) {
        setSelectedHubId(createdId);
        setSelectedEdgeKey(null);
      }
    },
    [commitDoc]
  );

  const handleAddHubFromPalette = useCallback(
    (type: HubType) => {
      const offset = (doc.hubs.length % 5) * 40;
      handleAddHubAt(type, 160 + offset, 120 + offset);
    },
    [doc.hubs.length, handleAddHubAt]
  );

  const handleMoveHub = useCallback(
    (id: string, x: number, y: number, commit: boolean) => {
      if (commit) {
        setDoc((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          hubs: prev.hubs.map((h) => (h.id === id ? { ...h, position: { x, y } } : h)),
        }));
      } else {
        setDoc((prev) => ({
          ...prev,
          hubs: prev.hubs.map((h) => (h.id === id ? { ...h, position: { x, y } } : h)),
        }));
      }
    },
    []
  );

  const handleConnect = useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      commitDoc((prev) => ({
        ...prev,
        hubs: prev.hubs.map((h) => {
          if (h.id !== fromId) return h;
          if (h.type === 'direct') return h;
          if (h.type === 'router') {
            const rc = h.config as RouterConfig;
            if (!rc.defaultTarget) {
              return { ...h, config: { ...rc, defaultTarget: toId } };
            }
            return {
              ...h,
              config: {
                ...rc,
                rules: [
                  ...rc.rules,
                  {
                    id: `rule-${Date.now().toString(36)}`,
                    matchType: 'domain_suffix',
                    pattern: '.example.org',
                    target: toId,
                  },
                ],
              },
            };
          }
          return { ...h, next: toId };
        }),
      }));
      notify(`Connected ${fromId} → ${toId}`);
    },
    [commitDoc, notify]
  );

  const handleDeleteEdge = useCallback(
    (edge: GraphEdge) => {
      commitDoc((prev) => ({
        ...prev,
        hubs: prev.hubs.map((h) => {
          if (h.id !== edge.from) return h;
          if (h.type === 'router') {
            const rc = h.config as RouterConfig;
            if (edge.kind === 'default') {
              return { ...h, config: { ...rc, defaultTarget: '' } };
            }
            return {
              ...h,
              config: {
                ...rc,
                rules: rc.rules.map((r) => (r.id === edge.ruleId ? { ...r, target: '' } : r)),
              },
            };
          }
          return h.next === edge.to ? { ...h, next: '' } : h;
        }),
      }));
      setSelectedEdgeKey(null);
      notify(`Disconnected ${edge.from} → ${edge.to}`);
    },
    [commitDoc, notify]
  );

  const handleUpdateHub = useCallback(
    (id: string, patch: Partial<HubNode>) => {
      commitDoc((prev) => ({
        ...prev,
        hubs: prev.hubs.map((h) => (h.id === id ? { ...h, ...patch } : h)),
      }));
    },
    [commitDoc]
  );

  const handleRenameHub = useCallback(
    (oldId: string, newId: string): { error?: string } => {
      const cleaned = newId.trim();
      if (!cleaned) return { error: 'Hub ID cannot be empty.' };
      if (!/^[a-zA-Z0-9_-]+$/.test(cleaned)) {
        notify('Hub ID may only contain letters, numbers, hyphens, and underscores.', 'error');
        return { error: 'Invalid characters.' };
      }
      if (doc.hubs.some((h) => h.id === cleaned && h.id !== oldId)) {
        notify(`A Hub with ID "${cleaned}" already exists.`, 'error');
        return { error: 'Duplicate ID.' };
      }
      commitDoc((prev) => ({
        ...prev,
        hubs: prev.hubs.map((h) => {
          const updatedId = h.id === oldId ? cleaned : h.id;
          const updatedNext = h.next === oldId ? cleaned : h.next;
          if (h.type === 'router') {
            const rc = h.config as RouterConfig;
            return {
              ...h,
              id: updatedId,
              next: updatedNext,
              config: {
                defaultTarget: rc.defaultTarget === oldId ? cleaned : rc.defaultTarget,
                rules: rc.rules.map((r) => (r.target === oldId ? { ...r, target: cleaned } : r)),
              },
            };
          }
          return { ...h, id: updatedId, next: updatedNext };
        }),
      }));
      setSelectedHubId(cleaned);
      if (traceStartId === oldId) setTraceStartId(cleaned);
      return {};
    },
    [doc.hubs, commitDoc, notify, traceStartId]
  );

  const handleUpdateConfig = useCallback(
    (id: string, nextConfig: HubProtocolConfig) => {
      commitDoc((prev) => ({
        ...prev,
        hubs: prev.hubs.map((h) => (h.id === id ? { ...h, config: nextConfig } : h)),
      }));
    },
    [commitDoc]
  );

  const handleDuplicateHub = useCallback(
    (id: string) => {
      const src = doc.hubs.find((h) => h.id === id);
      if (!src) return;
      const newId = generateUniqueId(doc.hubs, src.type);
      const clone: HubNode = {
        ...src,
        id: newId,
        label: `${src.label} Copy`,
        listen: '',
        position: { x: src.position.x + 32, y: src.position.y + 40 },
        config: JSON.parse(JSON.stringify(src.config)),
      };
      commitDoc((prev) => ({ ...prev, hubs: [...prev.hubs, clone] }));
      setSelectedHubId(newId);
      notify(`Cloned ${src.id} as ${newId}`);
    },
    [doc.hubs, commitDoc, notify]
  );

  const handleDeleteHub = useCallback(
    (id: string) => {
      commitDoc((prev) => ({
        ...prev,
        hubs: prev.hubs
          .filter((h) => h.id !== id)
          .map((h) => {
            if (h.type === 'router') {
              const rc = h.config as RouterConfig;
              return {
                ...h,
                config: {
                  defaultTarget: rc.defaultTarget === id ? '' : rc.defaultTarget,
                  rules: rc.rules.map((r) => (r.target === id ? { ...r, target: '' } : r)),
                },
              };
            }
            return h.next === id ? { ...h, next: '' } : h;
          }),
      }));
      if (selectedHubId === id) setSelectedHubId(null);
      if (traceStartId === id) setTraceStartId(null);
      notify(`Removed Hub ${id}`);
    },
    [commitDoc, selectedHubId, traceStartId, notify]
  );

  const handleLoadPreset = useCallback(
    (presetId: string) => {
      const preset = TOPOLOGY_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      const next = preset.build();
      clearActiveFileHandle();
      setActiveFileName(null);
      commitDoc(() => next);
      setSelectedHubId(next.hubs[0]?.id ?? null);
      setSelectedEdgeKey(null);
      setTraceStartId(null);
      notify(`Loaded template: ${preset.name}`);
    },
    [commitDoc, notify]
  );

  const handleClearCanvas = useCallback(() => {
    commitDoc((prev) => ({ ...prev, hubs: [] }));
    setSelectedHubId(null);
    setSelectedEdgeKey(null);
    setTraceStartId(null);
    notify('Canvas cleared.');
  }, [commitDoc, notify]);

  const handleSaveFile = useCallback(async () => {
    const res = await saveNknotToDisk(doc);
    if (res.cancelled) return;
    setActiveFileName(res.filename);
    if (res.method === 'wails' || res.method === 'fs-api') {
      notify(`Saved directly to ${res.filename}`);
    } else {
      notify(`Downloaded ${res.filename}`);
    }
  }, [doc, notify]);

  const handleOpenFile = useCallback(async () => {
    const res = await openNknotFromDisk();
    if (res.cancelled) return;
    if (res.error === 'FALLBACK_INPUT') {
      fileInputRef.current?.click();
      return;
    }
    if (res.error) {
      notify(res.error, 'error');
      return;
    }
    if (res.doc) {
      commitDoc(() => res.doc!);
      setActiveFileName(res.filename ?? null);
      setSelectedHubId(res.doc.hubs[0]?.id ?? null);
      setSelectedEdgeKey(null);
      setTraceStartId(null);
      notify(`Opened ${res.filename ?? '.nknot file'}`);
    }
  }, [commitDoc, notify]);

  const handleFallbackFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const res = parseNknotJson(text);
    if (res.error || !res.doc) {
      notify(res.error ?? 'Could not parse .nknot file.', 'error');
      return;
    }
    clearActiveFileHandle();
    setActiveFileName(file.name);
    commitDoc(() => res.doc!);
    setSelectedHubId(res.doc.hubs[0]?.id ?? null);
    setSelectedEdgeKey(null);
    setTraceStartId(null);
    notify(`Loaded ${file.name}`);
  };

  const handleExportBundle = useCallback(async () => {
    setIsExporting(true);
    try {
      const files = generateGoDaemonBundle(doc);
      const zip = new JSZip();
      const rootFolder = zip.folder('nknot');
      for (const f of files) {
        rootFolder?.file(f.path, f.content);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const safeName = doc.name.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'topology';
      triggerBlobDownload(`nknot-daemon-${safeName}.zip`, blob);
      if (validation.errorCount > 0) {
        notify(
          `Exported bundle with ${validation.errorCount} validation error(s). Review Validation tab before running.`,
          'error'
        );
      } else {
        notify(`Exported nknot-daemon-${safeName}.zip (${files.length} files).`);
      }
    } catch (err) {
      notify(`Export failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setIsExporting(false);
    }
  }, [doc, validation.errorCount, notify]);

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

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveFile();
        return;
      }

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
          const edge = buildEdges(doc.hubs).find((ed) => ed.key === selectedEdgeKey);
          if (edge) handleDeleteEdge(edge);
        } else if (selectedHubId) {
          handleDeleteHub(selectedHubId);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTab,
    doc.hubs,
    selectedEdgeKey,
    selectedHubId,
    handleSaveFile,
    handleUndo,
    handleRedo,
    handleDeleteEdge,
    handleDeleteHub,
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
        await wailsStartEngine(serializeToNknotJson(doc));
        setEngineRunning(true);
        notify('Started embedded Nknot Hub engine.');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setEngineBusy(false);
    }
  }, [doc, engineRunning, notify, validation.errorCount]);

  // Keep engine status synchronized inside the Wails desktop shell
  useEffect(() => {
    if (!isWailsRuntime()) return;
    let active = true;
    const sync = async () => {
      const status = await wailsGetEngineStatus();
      if (active && status) {
        setEngineRunning(status.running);
      }
    };
    void sync();
    const timer = window.setInterval(sync, 2500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const selectedHub = doc.hubs.find((h) => h.id === selectedHubId) ?? null;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <input
        ref={fileInputRef}
        type="file"
        accept=".nknot,.json,application/json"
        className="hidden"
        onChange={handleFallbackFileInput}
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
            <HubPalette onAddHub={handleAddHubFromPalette} />
            <HubCanvas
              hubs={doc.hubs}
              selectedHubId={selectedHubId}
              selectedEdgeKey={selectedEdgeKey}
              traceState={traceState}
              validation={validation}
              themePreference={themePreference}
              activeFileName={activeFileName}
              canUndo={history.length > 0}
              canRedo={future.length > 0}
              onSelectHub={setSelectedHubId}
              onSelectEdge={setSelectedEdgeKey}
              onMoveHub={handleMoveHub}
              onDropNewHub={handleAddHubAt}
              onConnect={handleConnect}
              onDeleteEdge={handleDeleteEdge}
              onTraceFrom={setTraceStartId}
              onOpenFile={handleOpenFile}
              onSaveFile={handleSaveFile}
              onOpenImportUri={() => setImportModalOpen(true)}
              onCopyShareUri={async (id) => {
                const target = doc.hubs.find((h) => h.id === id);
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
              onDeleteHub={handleDeleteHub}
              onLoadPreset={handleLoadPreset}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onClearCanvas={handleClearCanvas}
              onThemeChange={setThemePreference}
              onOpenValidation={() => setActiveTab('validation')}
            />
            <HubInspector
              hub={selectedHub}
              allHubs={doc.hubs}
              onClose={() => setSelectedHubId(null)}
              onUpdateHub={handleUpdateHub}
              onRenameHub={handleRenameHub}
              onUpdateConfig={handleUpdateConfig}
              onDuplicateHub={handleDuplicateHub}
              onDeleteHub={handleDeleteHub}
              onTraceFrom={(id) => {
                setTraceStartId(id);
                notify(`Tracing chain starting at ${id}`);
              }}
              onCopyShareUri={async (id) => {
                const target = doc.hubs.find((h) => h.id === id);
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
            />
          </>
        ) : null}

        {activeTab === 'validation' ? (
          <ValidationView
            hubs={doc.hubs}
            report={validation}
            onJumpToHub={(id) => {
              setSelectedHubId(id);
              setActiveTab('canvas');
            }}
          />
        ) : null}

        {activeTab === 'config' ? (
          <ConfigView
            doc={doc}
            onUpdateMeta={(patch) =>
              commitDoc((prev) => ({ ...prev, ...patch }))
            }
            onApplyJsonDocument={(nextDoc) => {
              commitDoc(() => nextDoc);
              setSelectedHubId(nextDoc.hubs[0]?.id ?? null);
              setSelectedEdgeKey(null);
            }}
            onNotify={notify}
          />
        ) : null}

        {activeTab === 'daemon' ? (
          <DaemonExportView
            doc={doc}
            onExportBundle={handleExportBundle}
            isExporting={isExporting}
            onNotify={notify}
          />
        ) : null}
      </main>

      {/* Import URI & WireGuard modal */}
      <ImportUriModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onNotify={notify}
        onImport={(items: ParsedHubDraft[]) => {
          let firstCreatedId = '';
          commitDoc((prev) => {
            const existing = [...prev.hubs];
            const usedIds = new Set(existing.map((h) => h.id));
            const maxY =
              existing.length > 0
                ? Math.max(...existing.map((h) => h.position.y)) + 168
                : 120;
            const added: HubNode[] = items.map((item, idx) => {
              const base =
                item.type === 'shadowsocks'
                  ? 'ss'
                  : item.type === 'wireguard'
                    ? 'wg'
                    : item.type;
              let counter = 1;
              while (usedIds.has(`${base}-${counter}`)) counter += 1;
              const id = `${base}-${counter}`;
              usedIds.add(id);
              if (idx === 0) firstCreatedId = id;
              const col = idx % 3;
              const row = Math.floor(idx / 3);
              return {
                id,
                type: item.type,
                label: item.label,
                listen: item.listen,
                next: '',
                position: {
                  x: 80 + col * 300,
                  y: maxY + row * 152,
                },
                config: item.config,
              };
            });
            return { ...prev, hubs: [...existing, ...added] };
          });
          if (firstCreatedId) {
            setSelectedHubId(firstCreatedId);
            setSelectedEdgeKey(null);
            setActiveTab('canvas');
          }
          notify(
            `Imported ${items.length} ${items.length === 1 ? 'Hub' : 'Hubs'} onto the canvas.`
          );
        }}
      />

      {/* Share URI & QR Code modal */}
      <ShareHubModal
        hub={doc.hubs.find((h) => h.id === shareHubId) ?? null}
        onClose={() => setShareHubId(null)}
        onNotify={notify}
      />

      {/* Transient toast confirmation */}
      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg text-xs font-medium shadow-lg border transition-opacity ${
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
