import { AlertTriangle, ArrowRight, CheckCircle2, Info, XCircle } from 'lucide-react';
import { PROTOCOL_MAP } from '../lib/protocols';
import { traceFromHub } from '../lib/validator';
import type { HubNode, ValidationReport } from '../types/nknot';

interface ValidationViewProps {
  hubs: HubNode[];
  report: ValidationReport;
  onJumpToHub: (hubId: string) => void;
}

export function ValidationView({ hubs, report, onJumpToHub }: ValidationViewProps) {
  const listeners = hubs.filter((h) => h.listen.trim().length > 0);

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-slate-950">
      <div className="max-w-5xl mx-auto px-6 py-8 space-y-8">
        {/* Header & Summary */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Topology Validation
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Real-time DFS cycle checks, inbound listener port conflicts, and entry-to-exit hop resolution.
            </p>
          </div>
          <div className="flex items-center gap-2 text-sm font-medium shrink-0">
            {report.isValid ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>Ready for nknotd export</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-red-700 dark:text-red-400">
                <XCircle className="w-4 h-4" aria-hidden="true" />
                <span className="tabular-nums">
                  {report.errorCount} blocking {report.errorCount === 1 ? 'error' : 'errors'}
                </span>
              </span>
            )}
          </div>
        </div>

        {/* Clean unboxed KPI strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 pb-6 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Total Hubs</div>
            <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {hubs.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Inbound Listeners</div>
            <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {report.listenerCount}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Max Chain Depth</div>
            <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {report.cycles.length > 0 ? '∞' : report.chainDepth}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Detected Cycles</div>
            <div
              className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${
                report.cycles.length > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {report.cycles.length}
            </div>
          </div>
        </div>

        {/* Issues List */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Diagnostics ({report.issues.length})
          </h2>

          {report.issues.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-5 py-6 flex items-center gap-3 text-sm text-slate-700 dark:text-slate-300">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <span>
                No cycles, listener conflicts, or broken references found. All Hubs form a clean acyclic graph.
              </span>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
              {report.issues.map((issue) => {
                const Icon =
                  issue.severity === 'error'
                    ? XCircle
                    : issue.severity === 'warning'
                      ? AlertTriangle
                      : Info;
                const color =
                  issue.severity === 'error'
                    ? 'text-red-600 dark:text-red-400'
                    : issue.severity === 'warning'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-blue-600 dark:text-blue-400';

                return (
                  <div key={issue.id} className="px-5 py-4 flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${color}`} aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {issue.message}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                          {issue.detail}
                        </p>
                      </div>
                    </div>
                    {issue.hubIds.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => onJumpToHub(issue.hubIds[0])}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Inspect {issue.hubIds[0]}
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Inbound Listener & Chain Resolution Table */}
        <section className="space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Inbound Listeners &amp; Resolved Chains
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Every Hub with an assigned listen address acts as an independent entry point into the graph.
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4">Listener Address</th>
                  <th className="py-2.5 px-4">Entry Hub</th>
                  <th className="py-2.5 px-4">Protocol</th>
                  <th className="py-2.5 px-4">Resolved In-Memory Chain</th>
                  <th className="py-2.5 px-4 text-right">Hops</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {listeners.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-6 px-4 text-center text-slate-500 dark:text-slate-400"
                    >
                      No inbound listeners configured yet. Select any Hub on the Canvas to bind a port such as 0.0.0.0:1080.
                    </td>
                  </tr>
                ) : (
                  listeners.map((hub) => {
                    const trace = traceFromHub(hubs, hub.id);
                    return (
                      <tr
                        key={hub.id}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <td className="py-3 px-4 font-mono tabular-nums text-blue-700 dark:text-blue-400 whitespace-nowrap">
                          {hub.listen}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onJumpToHub(hub.id)}
                            className="font-mono font-medium text-slate-900 dark:text-slate-100 hover:underline cursor-pointer"
                          >
                            {hub.id}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {PROTOCOL_MAP[hub.type].name}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">
                          <span className="inline-flex flex-wrap items-center gap-1.5">
                            {trace.nodeIds.map((id, i) => (
                              <span key={`${id}-${i}`} className="inline-flex items-center gap-1.5">
                                <span>{id}</span>
                                {i < trace.nodeIds.length - 1 ? (
                                  <ArrowRight
                                    className="w-3 h-3 text-slate-400"
                                    aria-hidden="true"
                                  />
                                ) : null}
                              </span>
                            ))}
                            {trace.hasCycle ? (
                              <span className="text-red-600 dark:text-red-400 font-sans font-medium">
                                (cycle)
                              </span>
                            ) : null}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {trace.nodeIds.length}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
