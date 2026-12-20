import { Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { PROTOCOL_LIST } from '../lib/protocols';
import type { HubType } from '../types/nknot';

interface HubPaletteProps {
  onAddHub: (type: HubType) => void;
}

export function HubPalette({ onAddHub }: HubPaletteProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return PROTOCOL_LIST;
    return PROTOCOL_LIST.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.type.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q)
    );
  }, [query]);

  const primary = filtered.filter((p) => p.category === 'primary');
  const core = filtered.filter((p) => p.category === 'core');

  const handleDragStart = (e: React.DragEvent, type: HubType) => {
    e.dataTransfer.setData('application/x-nknot-hub-type', type);
    e.dataTransfer.effectAllowed = 'copy';
  };

  return (
    <aside
      aria-label="Hub palette"
      className="w-60 lg:w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-full overflow-hidden"
    >
      <div className="p-4 border-b border-slate-200 dark:border-slate-800">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Hub Palette</h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Drag onto the canvas or click to add a node.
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
            placeholder="Filter protocols"
            aria-label="Filter protocol hubs"
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/40 focus:border-blue-600"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        {primary.length > 0 ? (
          <div>
            <div className="px-2 mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              Protocols
            </div>
            <div className="space-y-1">
              {primary.map((proto) => (
                <button
                  key={proto.type}
                  type="button"
                  draggable
                  onDragStart={(e) => handleDragStart(e, proto.type)}
                  onClick={() => onAddHub(proto.type)}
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
                  onDragStart={(e) => handleDragStart(e, proto.type)}
                  onClick={() => onAddHub(proto.type)}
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

        {filtered.length === 0 ? (
          <div className="px-2 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No hubs match “{query}”.
          </div>
        ) : null}
      </div>
    </aside>
  );
}
