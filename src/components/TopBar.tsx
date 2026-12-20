import { Download } from 'lucide-react';
import type { WorkspaceTab } from '../types/nknot';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  onExportBundle: () => void;
  isExporting: boolean;
  errorCount: number;
}

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'canvas', label: 'Canvas' },
  { id: 'validation', label: 'Validation' },
  { id: 'config', label: 'Config' },
  { id: 'daemon', label: 'Go Daemon' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  onExportBundle,
  isExporting,
  errorCount,
}: TopBarProps) {
  return (
    <header className="h-14 shrink-0 flex items-center justify-between gap-8 px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      {/* Zone 1: Single text element wordmark */}
      <button
        type="button"
        onClick={() => onSelectTab('canvas')}
        className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-sm cursor-pointer"
        style={{ fontFamily: 'var(--font-display)' }}
      >
        Nknot
      </button>

      {/* Zone 2: Single-line navigation links */}
      <nav aria-label="Workspace views" className="flex items-center gap-6 overflow-x-auto no-scrollbar">
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:text-blue-600 dark:focus-visible:text-blue-400 ${
                active
                  ? 'text-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <span>
                {item.label}
                {item.id === 'validation' && errorCount > 0 ? (
                  <span className="ml-1.5 text-xs font-mono tabular-nums text-red-600 dark:text-red-400">
                    ({errorCount})
                  </span>
                ) : null}
              </span>
              {active ? (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-500" />
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Single primary action */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onExportBundle}
          disabled={isExporting}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{isExporting ? 'Exporting...' : 'Export Bundle'}</span>
        </button>
      </div>
    </header>
  );
}
