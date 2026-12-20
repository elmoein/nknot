import type {
  GraphEdge,
  HubNode,
  NknotDocument,
  RouterConfig,
  ValidationIssue,
  ValidationReport,
} from '../types/nknot';

const LISTEN_REGEX = /^(\[[\da-fA-F:]+\]|[\w.-]+|\*):(\d{1,5})$/;

export const STUBBED_PROTOCOLS = new Set(['wireguard', 'vless', 'vmess', 'shadowsocks', 'trojan']);

export interface HubLayerInfo {
  layer: number;
  providers: string[];
}

/**
 * Computes each Hub's layer depth from provider -> consumer edges (A -> B means B runs over A).
 * Layer 1 hubs have no previous layer and dial the host network directly.
 */
export function computeHubLayers(hubs: HubNode[]): Map<string, HubLayerInfo> {
  const providersByHub = new Map<string, string[]>();
  const hubIds = new Set(hubs.map((h) => h.id));
  for (const h of hubs) {
    providersByHub.set(h.id, []);
  }
  for (const h of hubs) {
    if (h.type !== 'router' && h.next && hubIds.has(h.next) && h.next !== h.id) {
      const target = hubs.find((x) => x.id === h.next);
      if (target && target.type !== 'router') {
        providersByHub.get(h.next)?.push(h.id);
      }
    }
  }

  const memo = new Map<string, number>();
  const visiting = new Set<string>();
  const getDepth = (id: string): number => {
    if (memo.has(id)) return memo.get(id)!;
    if (visiting.has(id)) return 1;
    visiting.add(id);
    const providers = providersByHub.get(id) ?? [];
    const d = providers.length === 0 ? 1 : 1 + Math.max(...providers.map(getDepth));
    visiting.delete(id);
    memo.set(id, d);
    return d;
  };

  const out = new Map<string, HubLayerInfo>();
  for (const h of hubs) {
    out.set(h.id, {
      layer: getDepth(h.id),
      providers: providersByHub.get(h.id) ?? [],
    });
  }
  return out;
}

export function buildEdges(hubs: HubNode[]): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const hubIds = new Set(hubs.map((h) => h.id));

  for (const hub of hubs) {
    if (hub.type === 'router') {
      const cfg = hub.config as RouterConfig;
      for (const rule of cfg.rules) {
        if (rule.target && hubIds.has(rule.target)) {
          edges.push({
            key: `${hub.id}->${rule.target}:${rule.id}`,
            from: hub.id,
            to: rule.target,
            label: rule.pattern || rule.matchType,
            kind: 'route',
            ruleId: rule.id,
          });
        }
      }
      if (cfg.defaultTarget && hubIds.has(cfg.defaultTarget)) {
        edges.push({
          key: `${hub.id}->${cfg.defaultTarget}:default`,
          from: hub.id,
          to: cfg.defaultTarget,
          label: 'default',
          kind: 'default',
        });
      }
    } else if (hub.next && hubIds.has(hub.next)) {
      edges.push({
        key: `${hub.id}->${hub.next}:next`,
        from: hub.id,
        to: hub.next,
        kind: 'next',
      });
    }
  }

  return edges;
}

export function getOutgoingTargets(hub: HubNode): string[] {
  if (hub.type === 'router') {
    const cfg = hub.config as RouterConfig;
    const targets: string[] = [];
    for (const r of cfg.rules) {
      if (r.target) targets.push(r.target);
    }
    if (cfg.defaultTarget) targets.push(cfg.defaultTarget);
    return targets;
  }
  return hub.next ? [hub.next] : [];
}

export function isValidHostPort(addr: string): boolean {
  const match = LISTEN_REGEX.exec(addr.trim());
  if (!match) return false;
  const port = Number(match[2]);
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

export function traceFromHub(hubs: HubNode[], startId: string): {
  nodeIds: string[];
  edgeKeys: string[];
  hasCycle: boolean;
  endedAt: 'direct' | 'remote' | 'dead-end' | 'cycle' | 'missing';
} {
  const map = new Map(hubs.map((h) => [h.id, h]));
  const providersByHub = new Map<string, string[]>();
  for (const h of hubs) {
    providersByHub.set(h.id, []);
  }
  for (const h of hubs) {
    if (h.type !== 'router' && h.next && map.has(h.next) && h.next !== h.id) {
      providersByHub.get(h.next)?.push(h.id);
    }
  }

  const nodeIds: string[] = [];
  const edgeKeys: string[] = [];
  const visited = new Set<string>();

  let currentId = startId;
  while (currentId) {
    if (visited.has(currentId)) {
      return { nodeIds, edgeKeys, hasCycle: true, endedAt: 'cycle' };
    }
    const node = map.get(currentId);
    if (!node) {
      return { nodeIds, edgeKeys, hasCycle: false, endedAt: 'missing' };
    }
    visited.add(currentId);
    nodeIds.push(currentId);

    const providers = providersByHub.get(currentId) ?? [];
    if (providers.length > 0) {
      const prevId = providers[0];
      edgeKeys.push(`${prevId}->${currentId}:next`);
      currentId = prevId;
      continue;
    }

    if (node.type === 'router') {
      const cfg = node.config as RouterConfig;
      const nextId = cfg.defaultTarget || cfg.rules.find((r) => r.target)?.target || '';
      if (!nextId) {
        return { nodeIds, edgeKeys, hasCycle: false, endedAt: 'dead-end' };
      }
      const isDefault = nextId === cfg.defaultTarget;
      const matchedRule = cfg.rules.find((r) => r.target === nextId);
      edgeKeys.push(
        isDefault ? `${node.id}->${nextId}:default` : `${node.id}->${nextId}:${matchedRule?.id ?? ''}`
      );
      currentId = nextId;
      continue;
    }

    if (node.type === 'direct') {
      return { nodeIds, edgeKeys, hasCycle: false, endedAt: 'direct' };
    }
    const isRemote = ['vless', 'vmess', 'shadowsocks', 'trojan', 'wireguard', 'ssh', 'forwarder'].includes(
      node.type
    );
    return { nodeIds, edgeKeys, hasCycle: false, endedAt: isRemote ? 'remote' : 'direct' };
  }

  return { nodeIds, edgeKeys, hasCycle: false, endedAt: 'dead-end' };
}

export function validateTopology(doc: NknotDocument): ValidationReport {
  const issues: ValidationIssue[] = [];
  const hubMap = new Map<string, HubNode>();
  const idCounts = new Map<string, number>();
  const listenMap = new Map<string, string[]>();

  for (const hub of doc.hubs) {
    idCounts.set(hub.id, (idCounts.get(hub.id) ?? 0) + 1);
    hubMap.set(hub.id, hub);

    if (hub.listen.trim()) {
      const normalized = hub.listen.trim();
      if (!isValidHostPort(normalized)) {
        issues.push({
          id: `invalid-listen-${hub.id}`,
          severity: 'error',
          code: 'INVALID_LISTEN',
          message: `Invalid listen address on "${hub.id}"`,
          detail: `"${normalized}" must use host:port format with a port between 1 and 65535 (e.g., 0.0.0.0:1080).`,
          hubIds: [hub.id],
        });
      }
      const list = listenMap.get(normalized) ?? [];
      list.push(hub.id);
      listenMap.set(normalized, list);
    }
  }

  for (const [id, count] of idCounts.entries()) {
    if (count > 1) {
      issues.push({
        id: `dup-id-${id}`,
        severity: 'error',
        code: 'DUPLICATE_ID',
        message: `Duplicate Hub ID "${id}"`,
        detail: `Found ${count} Hubs sharing the ID "${id}". Every Hub must have a unique identifier.`,
        hubIds: [id],
      });
    }
  }

  for (const [addr, ids] of listenMap.entries()) {
    if (ids.length > 1) {
      issues.push({
        id: `dup-listen-${addr}`,
        severity: 'error',
        code: 'DUPLICATE_LISTEN',
        message: `Port conflict on ${addr}`,
        detail: `Hubs ${ids.join(', ')} are configured to bind the same address. Assign a unique listener port to each Hub.`,
        hubIds: ids,
      });
    }
  }

  // Validate outgoing target references and self-references
  for (const hub of doc.hubs) {
    if (hub.type === 'router') {
      const cfg = hub.config as RouterConfig;
      if (cfg.defaultTarget) {
        if (cfg.defaultTarget === hub.id) {
          issues.push({
            id: `self-ref-${hub.id}-default`,
            severity: 'error',
            code: 'SELF_REFERENCE',
            message: `Self-loop on "${hub.id}"`,
            detail: `Router "${hub.id}" cannot route default traffic back to itself.`,
            hubIds: [hub.id],
          });
        } else if (!hubMap.has(cfg.defaultTarget)) {
          issues.push({
            id: `missing-target-${hub.id}-default`,
            severity: 'error',
            code: 'MISSING_TARGET',
            message: `Missing default target "${cfg.defaultTarget}"`,
            detail: `Router "${hub.id}" points to a Hub ID that does not exist.`,
            hubIds: [hub.id],
          });
        }
      } else if (cfg.rules.length === 0) {
        issues.push({
          id: `router-empty-${hub.id}`,
          severity: 'warning',
          code: 'MISSING_FIELD',
          message: `Router "${hub.id}" has no routes`,
          detail: 'Add at least one rule or set a default target Hub so incoming traffic can exit.',
          hubIds: [hub.id],
        });
      }
      for (const rule of cfg.rules) {
        if (rule.target === hub.id) {
          issues.push({
            id: `self-ref-${hub.id}-${rule.id}`,
            severity: 'error',
            code: 'SELF_REFERENCE',
            message: `Self-loop in rule "${rule.pattern || rule.id}"`,
            detail: `Router "${hub.id}" cannot forward a rule back to itself.`,
            hubIds: [hub.id],
          });
        } else if (rule.target && !hubMap.has(rule.target)) {
          issues.push({
            id: `missing-target-${hub.id}-${rule.id}`,
            severity: 'error',
            code: 'MISSING_TARGET',
            message: `Missing rule target "${rule.target}"`,
            detail: `Rule "${rule.pattern || rule.id}" on "${hub.id}" references a Hub that does not exist.`,
            hubIds: [hub.id],
          });
        }
      }
    } else if (hub.next) {
      if (hub.next === hub.id) {
        issues.push({
          id: `self-ref-${hub.id}`,
          severity: 'error',
          code: 'SELF_REFERENCE',
          message: `Self-loop on "${hub.id}"`,
          detail: `Hub "${hub.id}" cannot chain its outbound directly to itself.`,
          hubIds: [hub.id],
        });
      } else if (!hubMap.has(hub.next)) {
        issues.push({
          id: `missing-target-${hub.id}`,
          severity: 'error',
          code: 'MISSING_TARGET',
          message: `Missing next Hub "${hub.next}"`,
          detail: `Hub "${hub.id}" chains to "${hub.next}", which does not exist in this topology.`,
          hubIds: [hub.id],
        });
      }
    }

    // Protocol-specific quick config checks
    if (hub.type === 'vless' || hub.type === 'vmess') {
      const cfg = hub.config as { server: string; uuid: string };
      if (!cfg.server.trim() || !cfg.uuid.trim()) {
        issues.push({
          id: `missing-fields-${hub.id}`,
          severity: 'warning',
          code: 'MISSING_FIELD',
          message: `Incomplete ${hub.type.toUpperCase()} settings on "${hub.id}"`,
          detail: 'Server address and UUID should be populated before starting the engine.',
          hubIds: [hub.id],
        });
      }
    }
    if (hub.type === 'wireguard') {
      const cfg = hub.config as { privateKey: string; peerPublicKey: string; endpoint: string };
      if (!cfg.privateKey.trim() || !cfg.peerPublicKey.trim() || !cfg.endpoint.trim()) {
        issues.push({
          id: `missing-wg-${hub.id}`,
          severity: 'warning',
          code: 'MISSING_FIELD',
          message: `Incomplete WireGuard keys or endpoint on "${hub.id}"`,
          detail: 'Set private key, peer public key, and endpoint before starting the tunnel.',
          hubIds: [hub.id],
        });
      }
    }
    if (hub.type === 'forwarder') {
      const cfg = hub.config as { targetAddress: string };
      if (!cfg.targetAddress.trim() || !isValidHostPort(cfg.targetAddress)) {
        issues.push({
          id: `invalid-fwd-${hub.id}`,
          severity: 'warning',
          code: 'MISSING_FIELD',
          message: `Invalid forward target on "${hub.id}"`,
          detail: 'Forwarder needs a valid targetAddress in host:port format.',
          hubIds: [hub.id],
        });
      }
    }
    if (STUBBED_PROTOCOLS.has(hub.type)) {
      issues.push({
        id: `engine-stub-${hub.id}`,
        severity: 'warning',
        code: 'ENGINE_STUB',
        message: `${hub.type.toUpperCase()} Go engine not linked yet`,
        detail:
          hub.type === 'wireguard'
            ? 'This build fails closed for WireGuard instead of leaking plaintext traffic until wireguard-go netstack is compiled into go.mod.'
            : `This build fails closed for ${hub.type.toUpperCase()} instead of leaking plaintext traffic until sing-box / xray-core is compiled into go.mod.`,
        hubIds: [hub.id],
      });
    }
  }

  // DFS cycle detection across the entire directed Hub graph
  const state = new Map<string, 0 | 1 | 2>(); // 0 = unvisited, 1 = visiting, 2 = visited
  const stack: string[] = [];
  const cycles: string[][] = [];
  const cycleHubIds = new Set<string>();
  const cycleEdgeKeys = new Set<string>();
  const edges = buildEdges(doc.hubs);

  const dfs = (id: string) => {
    state.set(id, 1);
    stack.push(id);
    const hub = hubMap.get(id);
    if (hub) {
      const targets = getOutgoingTargets(hub);
      for (const target of targets) {
        if (!hubMap.has(target)) continue;
        const targetState = state.get(target) ?? 0;
        if (targetState === 1) {
          const cycleStart = stack.indexOf(target);
          if (cycleStart !== -1) {
            const cyclePath = [...stack.slice(cycleStart), target];
            cycles.push(cyclePath);
            for (const cId of cyclePath) cycleHubIds.add(cId);
            for (let i = 0; i < cyclePath.length - 1; i++) {
              const from = cyclePath[i];
              const to = cyclePath[i + 1];
              for (const edge of edges) {
                if (edge.from === from && edge.to === to) {
                  cycleEdgeKeys.add(edge.key);
                }
              }
            }
          }
        } else if (targetState === 0) {
          dfs(target);
        }
      }
    }
    stack.pop();
    state.set(id, 2);
  };

  for (const hub of doc.hubs) {
    if ((state.get(hub.id) ?? 0) === 0) {
      dfs(hub.id);
    }
  }

  cycles.forEach((cycle, idx) => {
    issues.push({
      id: `cycle-${idx}-${cycle.join('-')}`,
      severity: 'error',
      code: 'CYCLE_DETECTED',
      message: `Cycle detected: ${cycle.join(' → ')}`,
      detail: 'Circular Hub chains cause infinite recursion during in-memory Dial(). Break one edge in this loop.',
      hubIds: Array.from(new Set(cycle)),
    });
  });

  // Entry / exit stats
  const entryHubIds = doc.hubs.filter((h) => h.listen.trim().length > 0).map((h) => h.id);
  const exitHubIds = doc.hubs
    .filter((h) => h.type === 'direct' || (getOutgoingTargets(h).length === 0 && h.type !== 'router'))
    .map((h) => h.id);

  if (doc.hubs.length > 0 && entryHubIds.length === 0) {
    issues.push({
      id: 'no-listeners',
      severity: 'warning',
      code: 'NO_LISTENER',
      message: 'No inbound listener ports configured',
      detail: 'Configure a listen address (e.g., 0.0.0.0:1080) on at least one Hub so local apps can connect.',
      hubIds: [],
    });
  }

  if (doc.hubs.length > 0 && !doc.hubs.some((h) => h.type === 'direct')) {
    issues.push({
      id: 'no-direct-exit',
      severity: 'info',
      code: 'NO_EXIT_HUB',
      message: 'No Direct exit Hub in topology',
      detail: 'Outbound protocol Hubs will dial the host network directly unless chained to a Direct exit Hub.',
      hubIds: [],
    });
  }

  // Reachability in layered provider->consumer order: a listener reaches its underlay chain
  // backwards (top -> middle -> base) AND any consumers forward (base -> middle -> top).
  const reverseAdj = new Map<string, string[]>();
  for (const h of doc.hubs) {
    reverseAdj.set(h.id, []);
  }
  for (const h of doc.hubs) {
    for (const target of getOutgoingTargets(h)) {
      if (hubMap.has(target)) {
        reverseAdj.get(target)?.push(h.id);
      }
    }
  }
  const reachable = new Set<string>();
  const markConnected = (id: string) => {
    if (reachable.has(id)) return;
    reachable.add(id);
    const hub = hubMap.get(id);
    if (!hub) return;
    for (const target of getOutgoingTargets(hub)) {
      if (hubMap.has(target)) markConnected(target);
    }
    for (const provider of reverseAdj.get(id) ?? []) {
      markConnected(provider);
    }
  };
  for (const entryId of entryHubIds) {
    markConnected(entryId);
  }
  for (const hub of doc.hubs) {
    if (entryHubIds.length > 0 && !reachable.has(hub.id)) {
      issues.push({
        id: `unreachable-${hub.id}`,
        severity: 'warning',
        code: 'UNREACHABLE_FROM_ENTRY',
        message: `Hub "${hub.id}" is not connected to any listener chain`,
        detail: 'Connect this Hub into the same layered chain as your local SOCKS5/HTTP listener, or add a listen port on this Hub.',
        hubIds: [hub.id],
      });
    }
  }

  // Max chain depth (only if acyclic to avoid recursion)
  let chainDepth = 0;
  if (cycles.length === 0 && doc.hubs.length > 0) {
    const memo = new Map<string, number>();
    const depth = (id: string): number => {
      if (memo.has(id)) return memo.get(id)!;
      const hub = hubMap.get(id);
      if (!hub) return 0;
      const targets = getOutgoingTargets(hub).filter((t) => hubMap.has(t));
      if (targets.length === 0) {
        memo.set(id, 1);
        return 1;
      }
      const d = 1 + Math.max(...targets.map(depth));
      memo.set(id, d);
      return d;
    };
    chainDepth = Math.max(...doc.hubs.map((h) => depth(h.id)));
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const infoCount = issues.filter((i) => i.severity === 'info').length;

  return {
    isValid: errorCount === 0,
    errorCount,
    warningCount,
    infoCount,
    cycles,
    cycleHubIds,
    cycleEdgeKeys,
    issues,
    entryHubIds,
    exitHubIds,
    listenerCount: entryHubIds.length,
    chainDepth,
  };
}
