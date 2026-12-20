import { Lock, Plus, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { PROTOCOL_LIST, PROTOCOL_MAP } from '../lib/protocols';
import type { ChainDefinition, HubDefinition, HubType } from '../types/nknot';

interface HubPaletteProps {
  savedHubs: HubDefinition[];
  currentChain: ChainDefinition | null;
  activeChainByHub: Map<string, ChainDefinition>;
  onAddNewHub: (type: HubType) => void;
  onAddExistingHub: (hubId: string) => void;
  onDeleteSavedHub: (hubId: string) => void;
}

export function HubPalette({
  savedHubs,
  currentChain,
  activeChainByHub,
  onAddNewHub,
  onAddExistingHub,
  onDeleteSavedHub,
}: HubPaletteProps) {
  const [query, setQuery] = useState('');

  const q = query.trim().toLowerCase();

  const filteredProtos = useMemo(() => {
    if (!q) return PROTOCOL_LIST;
    return PROTOCOL_LIST.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.type.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q)
    );
  }, [q]);

  const filteredSaved = useMemo(() => {
    if (!q) return savedHubs;
    return savedHubs.filter(
      (h) =>
        h.id.toLowerCase().includes(q) ||
        h.label.toLowerCase().includes(q) ||
        h.type.toLowerCase().includes(q)
    );
  }, [q, savedHubs]);

  const inCurrentChain = useMemo(
    () => new Set((currentChain?.nodes ?? []).map((n) => n.hubId)),
    [currentChain]
  );

  const primary = filteredProtos.filter((p) => p.category === 'primary');
  const core = filteredProtos.filter((p) => p.category === 'core');

  const handleDragNew = (e: React.DragEvent, type: HubType) => {
    e.dataTransfer.setData('application/x-nknot-hub-type', type);
    e.dataTransfer.effectAllowed = 'copy';
  };

  const handleDragExisting = (e: React.DragEvent, hubId: string) => {
    e.dataTransfer.setData('application/x-nknot-hub-id', hubId);
    e.dataTransfer.effectAllowed = 'copy';
  };

  return (
    <aside
      aria-label="Hub palette"
      className="w-60 lg:w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-full overflow-hidden"
    >
      <div className="p-4 border-b border-slate-200 dark:border-slate-800">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Hubs</h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Reuse saved Hubs or drag a protocol onto this chain.
        </p>
        <div className="relative mt-3">
          <Search
            className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter hubs"
            aria-label="Filter hubs and protocols"
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/40 focus:border-blue-600"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        {/* Saved Hub Library (~/.nknot/hubs/) */}
        {filteredSaved.length > 0 ? (
          <div>
            <div className="px-2 mb-2 flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>Library</span>
              <span className="font-mono text-[11px]">{filteredSaved.length}</span>
            </div>
            <div className="space-y-1">
              {filteredSaved.map((hub) => {
                const alreadyHere = inCurrentChain.has(hub.id);
                const activeOwner = activeChainByHub.get(hub.id);
                const lockedByOther =
                  Boolean(activeOwner) &&
                  activeOwner?.id !== currentChain?.id &&
                  Boolean(currentChain?.active);
                const meta = PROTOCOL_MAP[hub.type];

                return (
                  <div
                    key={hub.id}
                    draggable={!alreadyHere}
                    onDragStart={(e) => handleDragExisting(e, hub.id)}
                    className={`group px-2.5 py-2 rounded-md border transition-colors ${
                      alreadyHere
                        ? 'border-transparent bg-slate-50/70 dark:bg-slate-800/30 opacity-65'
                        : lockedByOther
                          ? 'border-amber-200/70 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20 hover:bg-amber-50 dark:hover:bg-amber-950/35 cursor-pointer'
                          : 'border-transparent hover:border-slate-200 dark:hover:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer'
                    }`}
                    onClick={() => {
                      if (!alreadyHere) onAddExistingHub(hub.id);
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {hub.label}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {lockedByOther ? (
                          <Lock
                            className="w-3 h-3 text-amber-600 dark:text-amber-400"
                            aria-hidden="true"
                          />
                        ) : !alreadyHere ? (
                          <Plus
                            className="w-3 h-3 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity"
                            aria-hidden="true"
                          />
                        ) : null}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteSavedHub(hub.id);
                          }}
                          title={`Delete ${hub.id} from ~/.nknot/hubs/`}
                          aria-label={`Delete ${hub.id}`}
                          className="p-0.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      <span className="truncate">
                        {meta.shortName} · {hub.id}
                      </span>
                    </div>
                    {alreadyHere ? (
                      <div className="mt-0.5 text-[11px] text-blue-600 dark:text-blue-400">
                        In this chain
                      </div>
                    ) : activeOwner ? (
                      <div className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-400 truncate">
                        Active in {activeOwner.name}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {primary.length > 0 ? (
          <div className={filteredSaved.length > 0 ? 'pt-3 border-t border-slate-100 dark:border-slate-800' : ''}>
            <div className="px-2 mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              Create Protocol Hub
            </div>
            <div className="space-y-1">
              {primary.map((proto) => (
                <button
                  key={proto.type}
                  type="button"
                  draggable
                  onDragStart={(e) => handleDragNew(e, proto.type)}
                  onClick={() => onAddNewHub(proto.type)}
                  className="group w-full text-left px-2.5 py-2 rounded-md border border-transparent hover:border-slate-200 dark:hover:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {proto.name}
                    </span>
                    <Plus
                      className="w-3.5 h-3.5 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                    {proto.defaultListen ? `Default ${proto.defaultListen}` : proto.type}
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {core.length > 0 ? (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="px-2 mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              Routing &amp; Egress
            </div>
            <div className="space-y-1">
              {core.map((proto) => (
                <button
                  key={proto.type}
                  type="button"
                  draggable
                  onDragStart={(e) => handleDragNew(e, proto.type)}
                  onClick={() => onAddNewHub(proto.type)}
                  className="group w-full text-left px-2.5 py-2 rounded-md border border-transparent hover:border-slate-200 dark:hover:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {proto.name}
                    </span>
                    <Plus
                      className="w-3.5 h-3.5 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                    {proto.type === 'direct' ? 'Terminal exit' : proto.defaultListen || proto.type}
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {filteredProtos.length === 0 && filteredSaved.length === 0 ? (
          <div className="px-2 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No hubs match “{query}”.
          </div>
        ) : null}
      </div>
    </aside>
  );
}
