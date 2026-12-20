import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Download,
  Maximize2,
  Monitor,
  Moon,
  Plus,
  QrCode,
  Redo2,
  Route,
  Share2,
  Sun,
  Trash2,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TOPOLOGY_PRESETS } from '../lib/presets';
import { PROTOCOL_MAP, getProtocolSummaryLine } from '../lib/protocols';
import { SHAREABLE_HUB_TYPES } from '../lib/shareUri';
import { buildEdges, computeHubLayers } from '../lib/validator';
import type {
  ChainDefinition,
  GraphEdge,
  HubNode,
  HubProbeResult,
  HubType,
  ThemePreference,
  ValidationReport,
} from '../types/nknot';

const NODE_WIDTH = 248;
const NODE_HEIGHT = 112;
const PORT_Y_OFFSET = 56;

interface HubCanvasProps {
  chains: ChainDefinition[];
  currentChain: ChainDefinition | null;
  hubs: HubNode[];
  selectedHubId: string | null;
  selectedEdgeKey: string | null;
  traceState: {
    activeStartId: string | null;
    nodeIds: string[];
    edgeKeys: string[];
    hasCycle: boolean;
    endedAt: string | null;
  };
  validation: ValidationReport;
  themePreference: ThemePreference;
  canUndo: boolean;
  canRedo: boolean;
  onSelectChain: (chainId: string) => void;
  onCreateChain: () => void;
  onDeleteChain: (chainId: string) => void;
  onToggleChainActive: (chainId: string) => void;
  onSelectHub: (id: string | null) => void;
  onSelectEdge: (key: string | null) => void;
  onMoveHub: (id: string, x: number, y: number, commit: boolean) => void;
  onDropNewHub: (type: HubType, x: number, y: number) => void;
  onDropExistingHub: (hubId: string, x: number, y: number) => void;
  onConnect: (fromId: string, toId: string) => void;
  onDeleteEdge: (edge: GraphEdge) => void;
  onTraceFrom: (hubId: string | null) => void;
  onImportChainYaml: () => void;
  onExportChainYaml: () => void;
  onOpenImportUri: () => void;
  onCopyShareUri: (hubId: string) => void;
  onOpenShareQr: (hubId: string) => void;
  onDuplicateHub: (hubId: string) => void;
  onDeleteHub: (hubId: string) => void;
  onLoadPreset: (presetId: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClearCanvas: () => void;
  onThemeChange: (pref: ThemePreference) => void;
  onOpenValidation: () => void;
  hubHealth: Record<string, HubProbeResult>;
  checkingAll: boolean;
  onProbeHub: (hubId: string) => void;
  onProbeAllHubs: () => void;
}

interface ViewState {
  x: number;
  y: number;
  scale: number;
}

function makeBezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(64, Math.abs(x2 - x1) * 0.5);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function HubCanvas({
  chains,
  currentChain,
  hubs,
  selectedHubId,
  selectedEdgeKey,
  traceState,
  validation,
  themePreference,
  canUndo,
  canRedo,
  onSelectChain,
  onCreateChain,
  onDeleteChain,
  onToggleChainActive,
  onSelectHub,
  onSelectEdge,
  onMoveHub,
  onDropNewHub,
  onDropExistingHub,
  onConnect,
  onDeleteEdge,
  onTraceFrom,
  onImportChainYaml,
  onExportChainYaml,
  onOpenImportUri,
  onCopyShareUri,
  onOpenShareQr,
  onDuplicateHub,
  onDeleteHub,
  onLoadPreset,
  onUndo,
  onRedo,
  onClearCanvas,
  onThemeChange,
  onOpenValidation,
  hubHealth,
  checkingAll,
  onProbeHub,
  onProbeAllHubs,
}: HubCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<ViewState>({ x: 40, y: 20, scale: 1 });
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [chainsOpen, setChainsOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    hubId: string;
    x: number;
    y: number;
  } | null>(null);

  const [dragNode, setDragNode] = useState<{
    id: string;
    startMouseX: number;
    startMouseY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const [panState, setPanState] = useState<{
    startMouseX: number;
    startMouseY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [connecting, setConnecting] = useState<{
    fromId: string;
    mouseX: number;
    mouseY: number;
  } | null>(null);

  const edges = useMemo(() => buildEdges(hubs), [hubs]);
  const layerMap = useMemo(() => computeHubLayers(hubs), [hubs]);
  const hubMap = useMemo(() => new Map(hubs.map((h) => [h.id, h])), [hubs]);
  const traceNodeSet = useMemo(() => new Set(traceState.nodeIds), [traceState.nodeIds]);
  const traceEdgeSet = useMemo(() => new Set(traceState.edgeKeys), [traceState.edgeKeys]);

  const toCanvasCoords = useCallback(
    (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - view.x) / view.scale,
        y: (clientY - rect.top - view.y) / view.scale,
      };
    },
    [view]
  );

  const handleFitView = useCallback(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || hubs.length === 0) {
      setView({ x: 40, y: 20, scale: 1 });
      return;
    }
    const minX = Math.min(...hubs.map((h) => h.position.x));
    const minY = Math.min(...hubs.map((h) => h.position.y));
    const maxX = Math.max(...hubs.map((h) => h.position.x + NODE_WIDTH));
    const maxY = Math.max(...hubs.map((h) => h.position.y + NODE_HEIGHT));
    const contentW = Math.max(200, maxX - minX);
    const contentH = Math.max(150, maxY - minY);
    const pad = 64;
    const scaleX = (rect.width - pad * 2) / contentW;
    const scaleY = (rect.height - pad * 2) / contentH;
    const nextScale = Math.max(0.45, Math.min(1.2, Math.min(scaleX, scaleY)));
    const nextX = (rect.width - contentW * nextScale) / 2 - minX * nextScale;
    const nextY = (rect.height - contentH * nextScale) / 2 - minY * nextScale;
    setView({ x: nextX, y: nextY, scale: nextScale });
  }, [hubs]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (dragNode) {
        const dx = (e.clientX - dragNode.startMouseX) / view.scale;
        const dy = (e.clientY - dragNode.startMouseY) / view.scale;
        const nx = Math.round((dragNode.origX + dx) / 8) * 8;
        const ny = Math.round((dragNode.origY + dy) / 8) * 8;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
          dragNode.moved = true;
        }
        onMoveHub(dragNode.id, nx, ny, false);
      } else if (panState) {
        setView((prev) => ({
          ...prev,
          x: panState.origX + (e.clientX - panState.startMouseX),
          y: panState.origY + (e.clientY - panState.startMouseY),
        }));
      } else if (connecting) {
        const pt = toCanvasCoords(e.clientX, e.clientY);
        setConnecting((prev) => (prev ? { ...prev, mouseX: pt.x, mouseY: pt.y } : null));
      }
    };

    const onUp = () => {
      if (dragNode) {
        if (dragNode.moved) {
          const current = hubMap.get(dragNode.id);
          if (current) {
            onMoveHub(current.id, current.position.x, current.position.y, true);
          }
        }
        setDragNode(null);
      }
      if (panState) setPanState(null);
      if (connecting) setConnecting(null);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragNode, panState, connecting, view.scale, hubMap, onMoveHub, toCanvasCoords]);

  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.08 : 0.08;
      setView((prev) => ({
        ...prev,
        scale: Math.max(0.4, Math.min(1.8, Number((prev.scale + delta).toFixed(2)))),
      }));
    } else {
      setView((prev) => ({
        ...prev,
        x: prev.x - e.deltaX,
        y: prev.y - e.deltaY,
      }));
    }
  };

  const handleCanvasDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const pt = toCanvasCoords(e.clientX, e.clientY);
    const x = Math.round((pt.x - NODE_WIDTH / 2) / 8) * 8;
    const y = Math.round((pt.y - NODE_HEIGHT / 2) / 8) * 8;
    const existingHubId = e.dataTransfer.getData('application/x-nknot-hub-id');
    if (existingHubId) {
      onDropExistingHub(existingHubId, x, y);
      return;
    }
    const type = e.dataTransfer.getData('application/x-nknot-hub-type') as HubType;
    if (!type || !PROTOCOL_MAP[type]) return;
    onDropNewHub(type, x, y);
  };

  const selectedEdgeObj = edges.find((e) => e.key === selectedEdgeKey) ?? null;

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
      {/* Workspace Toolbar */}
      <div className="h-11 shrink-0 px-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto">
          {/* Chain switcher */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setChainsOpen((v) => !v)}
              className="inline-flex items-center gap-2 px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              title="Switch or manage chains in ~/.nknot/chains/"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  currentChain?.active ? 'bg-emerald-500' : 'bg-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="max-w-[140px] truncate">{currentChain?.name ?? 'No Chain'}</span>
            </button>

            {chainsOpen ? (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setChainsOpen(false)}
                  aria-hidden="true"
                />
                <div className="absolute left-0 top-full mt-1.5 w-72 z-30 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg p-1.5 space-y-1">
                  <div className="px-2.5 py-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center justify-between">
                    <span>Chains (~/.nknot/chains/)</span>
                    <button
                      type="button"
                      onClick={() => {
                        onCreateChain();
                        setChainsOpen(false);
                      }}
                      className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      + New chain
                    </button>
                  </div>
                  {chains.map((c) => {
                    const selected = c.id === currentChain?.id;
                    return (
                      <div
                        key={c.id}
                        className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-xs ${
                          selected
                            ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-100'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectChain(c.id);
                            setChainsOpen(false);
                          }}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              c.active ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate font-medium">{c.name}</span>
                        </button>
                        <span className="text-[10px] font-mono text-slate-500 shrink-0">
                          {c.nodes.length}
                        </span>
                        {chains.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteChain(c.id);
                              setChainsOpen(false);
                            }}
                            title={`Delete chain ${c.name}`}
                            aria-label={`Delete chain ${c.name}`}
                            className="p-0.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </>
            ) : null}
          </div>

          {currentChain ? (
            <button
              type="button"
              onClick={() => onToggleChainActive(currentChain.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                currentChain.active
                  ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/60'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Toggle whether this chain is active (each Hub can be active in only one chain)"
            >
              <span>{currentChain.active ? 'Active' : 'Activate'}</span>
            </button>
          ) : null}

          <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 mx-1 shrink-0" />

          <button
            type="button"
            onClick={onImportChainYaml}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            title="Import a single-file Chain YAML (chain + all hub configs)"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Import Chain</span>
          </button>

          <button
            type="button"
            onClick={onExportChainYaml}
            disabled={!currentChain}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            title="Export this chain and all its hubs into a single YAML file"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export YAML</span>
          </button>

          <button
            type="button"
            onClick={onOpenImportUri}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            title="Import v2rayN share URIs, Base64 subscription, or WireGuard .conf"
          >
            <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Import URI / .conf</span>
          </button>

          <button
            type="button"
            onClick={onProbeAllHubs}
            disabled={checkingAll || hubs.length === 0}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 disabled:opacity-45 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            title="Test whether each Hub is reachable and working"
          >
            <Activity className={`w-3.5 h-3.5 ${checkingAll ? 'animate-pulse' : ''}`} aria-hidden="true" />
            <span>{checkingAll ? 'Checking…' : 'Check Hubs'}</span>
          </button>

          <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 mx-1 shrink-0" />

          <div className="relative">
            <button
              type="button"
              onClick={() => setPresetsOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Templates</span>
            </button>
            {presetsOpen ? (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setPresetsOpen(false)}
                  aria-hidden="true"
                />
                <div className="absolute left-0 top-full mt-1.5 w-80 z-30 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg p-1.5">
                  {TOPOLOGY_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        onLoadPreset(preset.id);
                        setPresetsOpen(false);
                        setTimeout(handleFitView, 30);
                      }}
                      className="w-full text-left px-3 py-2 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {preset.name}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {preset.description}
                      </div>
                    </button>
                  ))}
                  <div className="mt-1 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        onClearCanvas();
                        setPresetsOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 rounded-md text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                    >
                      Clear canvas
                    </button>
                  </div>
                </div>
              </>
            ) : null}
          </div>

          <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 mx-1 shrink-0" />

          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo"
            title="Undo (Ctrl/Cmd+Z)"
            className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 rounded-md cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo"
            title="Redo (Ctrl/Cmd+Shift+Z)"
            className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 rounded-md cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          {selectedEdgeObj ? (
            <>
              <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 mx-1 shrink-0" />
              <button
                type="button"
                onClick={() => onDeleteEdge(selectedEdgeObj)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Remove link</span>
              </button>
            </>
          ) : null}

          {traceState.activeStartId ? (
            <>
              <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 mx-1 shrink-0" />
              <button
                type="button"
                onClick={() => onTraceFrom(null)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Route className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  Trace: {traceState.nodeIds.length} hops
                  {traceState.endedAt ? ` (${traceState.endedAt})` : ''} · Clear
                </span>
              </button>
            </>
          ) : null}
        </div>

        {/* Right Toolbar Controls: Validation summary + Zoom + Theme switch */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenValidation}
            className={`hidden xl:inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              validation.errorCount > 0
                ? 'text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
                : 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
            }`}
          >
            {validation.errorCount > 0 ? (
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span className="tabular-nums">
              {validation.errorCount > 0
                ? `${validation.errorCount} ${validation.errorCount === 1 ? 'error' : 'errors'}`
                : 'Graph valid'}
            </span>
          </button>

          <div className="hidden sm:flex items-center gap-0.5 border border-slate-200 dark:border-slate-800 rounded-md p-0.5 bg-slate-50 dark:bg-slate-950">
            <button
              type="button"
              onClick={() =>
                setView((v) => ({ ...v, scale: Math.max(0.4, Number((v.scale - 0.1).toFixed(2))) }))
              }
              aria-label="Zoom out"
              className="p-1 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 rounded cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <span className="px-1.5 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 min-w-[3.2rem] text-center">
              {Math.round(view.scale * 100)}%
            </span>
            <button
              type="button"
              onClick={() =>
                setView((v) => ({ ...v, scale: Math.min(1.8, Number((v.scale + 0.1).toFixed(2))) }))
              }
              aria-label="Zoom in"
              className="p-1 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 rounded cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleFitView}
              aria-label="Fit canvas"
              title="Fit all hubs in view"
              className="p-1 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 rounded cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* System / Light / Dark segmented switch */}
          <div
            role="group"
            aria-label="Color theme"
            className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md"
          >
            {(
              [
                { id: 'system', label: 'System', Icon: Monitor },
                { id: 'light', label: 'Light', Icon: Sun },
                { id: 'dark', label: 'Dark', Icon: Moon },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = themePreference === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onThemeChange(id)}
                  title={`${label} theme`}
                  aria-label={`${label} theme`}
                  aria-pressed={active}
                  className={`p-1.5 rounded transition-colors cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Interactive Dot-Grid Graph Canvas */}
      <div
        ref={containerRef}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={handleCanvasDrop}
        onWheel={handleWheel}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.canvasBg === 'true') {
            onSelectHub(null);
            onSelectEdge(null);
            setPanState({
              startMouseX: e.clientX,
              startMouseY: e.clientY,
              origX: view.x,
              origY: view.y,
            });
          }
        }}
        className="relative flex-1 bg-slate-50 dark:bg-slate-950 nknot-canvas-grid overflow-hidden select-none cursor-grab active:cursor-grabbing"
      >
        {hubs.length === 0 ? (
          <div className="absolute inset-0 flex items-center justify-center p-8 pointer-events-none">
            <div className="max-w-sm text-center pointer-events-auto">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Your topology canvas is empty
              </h3>
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                Drag a Hub from the palette on the left, or load a starter chain to begin wiring inbound listeners and outbound tunnels.
              </p>
              <div className="mt-5 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => onDropNewHub('socks5', 140, 200)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add SOCKS5 Hub</span>
                </button>
                <button
                  type="button"
                  onClick={() => onLoadPreset(TOPOLOGY_PRESETS[0].id)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-900 rounded-lg cursor-pointer"
                >
                  Load Starter Chain
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Transformed Graph Layer */}
        <div
          data-canvas-bg="true"
          style={{
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
            transformOrigin: '0 0',
          }}
          className="absolute inset-0"
        >
          {/* SVG Connectors */}
          <svg
            width="4000"
            height="3000"
            className="absolute top-0 left-0 overflow-visible pointer-events-none"
            aria-hidden="true"
          >
            <defs>
              <marker
                id="arrow-default"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" className="fill-slate-400 dark:fill-slate-500" />
              </marker>
              <marker
                id="arrow-active"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" className="fill-blue-600 dark:fill-blue-400" />
              </marker>
              <marker
                id="arrow-cycle"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" className="fill-red-600 dark:fill-red-400" />
              </marker>
            </defs>

            {edges.map((edge) => {
              const fromHub = hubMap.get(edge.from);
              const toHub = hubMap.get(edge.to);
              if (!fromHub || !toHub) return null;

              const x1 = fromHub.position.x + NODE_WIDTH;
              const y1 = fromHub.position.y + PORT_Y_OFFSET;
              const x2 = toHub.position.x;
              const y2 = toHub.position.y + PORT_Y_OFFSET;
              const d = makeBezierPath(x1, y1, x2, y2);

              const isCycle = validation.cycleEdgeKeys.has(edge.key);
              const isSelected = selectedEdgeKey === edge.key;
              const isTraced = traceEdgeSet.has(edge.key);

              const strokeClass = isCycle
                ? 'stroke-red-600 dark:stroke-red-400'
                : isSelected || isTraced
                  ? 'stroke-blue-600 dark:stroke-blue-400'
                  : 'stroke-slate-400 dark:stroke-slate-600';

              const markerEnd = isCycle
                ? 'url(#arrow-cycle)'
                : isSelected || isTraced
                  ? 'url(#arrow-active)'
                  : 'url(#arrow-default)';

              const midX = (x1 + x2) / 2;
              const midY = (y1 + y2) / 2;

              return (
                <g key={edge.key}>
                  {/* Wide invisible hit path */}
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth="16"
                    className="pointer-events-auto cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectEdge(edge.key);
                      onSelectHub(null);
                    }}
                  />
                  <path
                    d={d}
                    fill="none"
                    strokeWidth={isCycle || isSelected || isTraced ? 2.5 : 1.75}
                    strokeDasharray={edge.kind === 'route' ? '5 4' : undefined}
                    markerEnd={markerEnd}
                    className={`${strokeClass} transition-colors`}
                  />
                  {edge.label ? (
                    <g transform={`translate(${midX}, ${midY - 10})`}>
                      <rect
                        x={-Math.max(24, edge.label.length * 3.4 + 8)}
                        y={-9}
                        width={Math.max(48, edge.label.length * 6.8 + 16)}
                        height={18}
                        rx={4}
                        className="fill-white dark:fill-slate-900 stroke-slate-200 dark:stroke-slate-700"
                        strokeWidth={1}
                      />
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        className="text-[10px] font-mono fill-slate-600 dark:fill-slate-300"
                      >
                        {edge.label.length > 18 ? `${edge.label.slice(0, 17)}…` : edge.label}
                      </text>
                    </g>
                  ) : null}
                </g>
              );
            })}

            {/* Live draft connection curve */}
            {connecting && hubMap.has(connecting.fromId) ? (() => {
              const fromHub = hubMap.get(connecting.fromId)!;
              const x1 = fromHub.position.x + NODE_WIDTH;
              const y1 = fromHub.position.y + PORT_Y_OFFSET;
              return (
                <path
                  d={makeBezierPath(x1, y1, connecting.mouseX, connecting.mouseY)}
                  fill="none"
                  strokeWidth={2}
                  strokeDasharray="6 4"
                  className="stroke-blue-600 dark:stroke-blue-400"
                />
              );
            })() : null}
          </svg>

          {/* Hub Nodes */}
          {hubs.map((hub) => {
            const meta = PROTOCOL_MAP[hub.type];
            const isSelected = selectedHubId === hub.id;
            const isCycle = validation.cycleHubIds.has(hub.id);
            const isTraced = traceNodeSet.has(hub.id);
            const hasListener = hub.listen.trim().length > 0;
            const summary = getProtocolSummaryLine(hub.type, hub.config);

            let borderClass = 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700';
            if (isCycle) {
              borderClass = 'border-red-500 dark:border-red-500 ring-2 ring-red-500/20';
            } else if (isSelected) {
              borderClass = 'border-blue-600 dark:border-blue-500 ring-2 ring-blue-600/20';
            } else if (isTraced) {
              borderClass = 'border-blue-500 dark:border-blue-400';
            }

            return (
              <div
                key={hub.id}
                style={{
                  transform: `translate(${hub.position.x}px, ${hub.position.y}px)`,
                  width: NODE_WIDTH,
                }}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  onSelectHub(hub.id);
                  onSelectEdge(null);
                  setDragNode({
                    id: hub.id,
                    startMouseX: e.clientX,
                    startMouseY: e.clientY,
                    origX: hub.position.x,
                    origY: hub.position.y,
                    moved: false,
                  });
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelectHub(hub.id);
                  onSelectEdge(null);
                  setContextMenu({
                    hubId: hub.id,
                    x: Math.min(e.clientX, window.innerWidth - 210),
                    y: Math.min(e.clientY, window.innerHeight - 220),
                  });
                }}
                onMouseUp={(e) => {
                  if (connecting && connecting.fromId !== hub.id) {
                    e.stopPropagation();
                    onConnect(connecting.fromId, hub.id);
                    setConnecting(null);
                  }
                }}
                className={`absolute top-0 left-0 bg-white dark:bg-slate-900 border rounded-lg transition-[border-color,box-shadow] cursor-move ${borderClass}`}
              >
                {/* Underlay Port Handle (connection from previous layer) */}
                <button
                  type="button"
                  aria-label={`Underlay input for ${hub.id}`}
                  title="Underlay input (receives connection from previous layer)"
                  onMouseUp={(e) => {
                    if (connecting && connecting.fromId !== hub.id) {
                      e.stopPropagation();
                      onConnect(connecting.fromId, hub.id);
                      setConnecting(null);
                    }
                  }}
                  style={{ top: PORT_Y_OFFSET - 7 }}
                  className="absolute -left-[7px] w-3.5 h-3.5 rounded-full bg-white dark:bg-slate-900 border-2 border-slate-400 dark:border-slate-500 hover:border-blue-600 dark:hover:border-blue-400 hover:scale-125 transition-transform cursor-crosshair"
                />

                {/* Card Content */}
                <div className="px-4 py-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300 truncate">
                      {meta.shortName}
                    </span>
                    {(() => {
                      const probe = hubHealth[hub.id];
                      if (!probe) {
                        return (
                          <span className="font-mono text-[11px] truncate text-slate-400">
                            {hub.id}
                          </span>
                        );
                      }
                      const dotCls =
                        probe.status === 'ok'
                          ? 'bg-emerald-500'
                          : probe.status === 'fail'
                            ? 'bg-red-500'
                            : probe.status === 'testing'
                              ? 'bg-blue-500 animate-pulse'
                              : 'bg-amber-500';
                      const textCls =
                        probe.status === 'ok'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : probe.status === 'fail'
                            ? 'text-red-600 dark:text-red-400'
                            : probe.status === 'testing'
                              ? 'text-blue-600 dark:text-blue-400'
                              : 'text-amber-700 dark:text-amber-400';
                      const labelText =
                        probe.status === 'ok'
                          ? probe.latencyMs > 0
                            ? `${probe.latencyMs} ms`
                            : '<1 ms'
                          : probe.status === 'fail'
                            ? 'Failed'
                            : probe.status === 'testing'
                              ? 'Testing'
                              : 'Unverified';
                      return (
                        <span
                          title={probe.message}
                          className={`inline-flex items-center gap-1.5 text-[11px] font-mono font-medium shrink-0 ${textCls}`}
                        >
                          <span className={`w-2 h-2 rounded-full ${dotCls}`} aria-hidden="true" />
                          <span>{labelText}</span>
                        </span>
                      );
                    })()}
                  </div>

                  <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {hub.label}
                  </div>

                  <div className="mt-1.5 text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                    {summary}
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                    {(() => {
                      const info = layerMap.get(hub.id);
                      const layerTag = info ? `L${info.layer}` : 'L1';
                      const prevLabel =
                        info && info.providers.length > 0
                          ? `via ${info.providers[0]}`
                          : 'Base';
                      if (hasListener) {
                        return (
                          <span
                            title={`${layerTag} (${prevLabel}) · Local listener ${hub.listen}`}
                            className="font-mono tabular-nums text-blue-700 dark:text-blue-400 truncate"
                          >
                            {layerTag} · {hub.listen}
                          </span>
                        );
                      }
                      return (
                        <span
                          title={
                            info && info.providers.length > 0
                              ? `Connects only through ${info.providers.join(', ')}`
                              : 'Base layer (connects via host network)'
                          }
                          className="font-mono text-slate-500 dark:text-slate-400 truncate"
                        >
                          {layerTag} · {prevLabel}
                        </span>
                      );
                    })()}
                    {isCycle ? (
                      <span className="inline-flex items-center gap-1 font-medium text-red-600 dark:text-red-400 shrink-0">
                        <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                        <span>Cycle</span>
                      </span>
                    ) : hasListener ? (
                      <button
                        type="button"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          onTraceFrom(traceState.activeStartId === hub.id ? null : hub.id);
                        }}
                        className={`text-xs font-medium shrink-0 cursor-pointer hover:underline ${
                          traceState.activeStartId === hub.id
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {traceState.activeStartId === hub.id ? 'Tracing' : 'Trace'}
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Provider Output Port Handle (connects to the next layer above) */}
                <button
                  type="button"
                  aria-label={`Provide connection from ${hub.id} to next layer`}
                  title="Drag to provide connection to the next layer"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    const pt = toCanvasCoords(e.clientX, e.clientY);
                    setConnecting({ fromId: hub.id, mouseX: pt.x, mouseY: pt.y });
                  }}
                  style={{ top: PORT_Y_OFFSET - 7 }}
                  className="absolute -right-[7px] w-3.5 h-3.5 rounded-full bg-white dark:bg-slate-900 border-2 border-blue-600 dark:border-blue-400 hover:bg-blue-600 dark:hover:bg-blue-400 hover:scale-125 transition-transform cursor-crosshair"
                />
              </div>
            );
          })}
        </div>

        {/* Right-click Hub Context Menu */}
        {contextMenu ? (() => {
          const ctxHub = hubMap.get(contextMenu.hubId);
          if (!ctxHub) return null;
          const canShare = SHAREABLE_HUB_TYPES.has(ctxHub.type);
          return (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setContextMenu(null)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenu(null);
                }}
                aria-hidden="true"
              />
              <div
                role="menu"
                aria-label={`Actions for ${ctxHub.label}`}
                style={{ top: contextMenu.y, left: contextMenu.x }}
                className="fixed z-50 w-48 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg p-1 text-xs"
              >
                <div className="px-2.5 py-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 truncate">
                  {ctxHub.id}
                </div>
                {canShare ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onCopyShareUri(ctxHub.id);
                        setContextMenu(null);
                      }}
                      className="w-full mt-1 px-2.5 py-1.5 rounded-md flex items-center gap-2 text-left text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                      <span>{ctxHub.type === 'wireguard' ? 'Copy .conf' : 'Copy share URI'}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onOpenShareQr(ctxHub.id);
                        setContextMenu(null);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-md flex items-center gap-2 text-left text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Show QR code</span>
                    </button>
                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                  </>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onProbeHub(ctxHub.id);
                    setContextMenu(null);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-md flex items-center gap-2 text-left text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                >
                  <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Test Hub</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onTraceFrom(ctxHub.id);
                    setContextMenu(null);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-md flex items-center gap-2 text-left text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Route className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  <span>Trace route</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onDuplicateHub(ctxHub.id);
                    setContextMenu(null);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-md flex items-center gap-2 text-left text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  <span>Clone Hub</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onDeleteHub(ctxHub.id);
                    setContextMenu(null);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-md flex items-center gap-2 text-left text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Remove from chain</span>
                </button>
              </div>
            </>
          );
        })() : null}
      </div>
    </div>
  );
}
