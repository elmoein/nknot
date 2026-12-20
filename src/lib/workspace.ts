import { createStarterDocument } from './presets';
import type {
  ChainDefinition,
  ChainNodeLink,
  HubDefinition,
  HubNode,
  NknotDocument,
  RouterConfig,
  UserConfig,
  WorkspaceState,
} from '../types/nknot';

const STORAGE_KEY_CONFIG = 'nknot_user_config_v2';
const STORAGE_KEY_HUBS = 'nknot_hubs_v2';
const STORAGE_KEY_CHAINS = 'nknot_chains_v2';

export function slugifyId(raw: string, fallback = 'chain'): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || fallback
  );
}

export function createStarterWorkspace(): WorkspaceState {
  const doc = createStarterDocument();
  const chainId = slugifyId(doc.name, 'macos-multi-hop');
  const hubs: HubDefinition[] = doc.hubs.map((h) => ({
    id: h.id,
    type: h.type,
    label: h.label,
    listen: h.listen,
    config: h.config,
  }));
  const nodes: ChainNodeLink[] = doc.hubs.map((h) => {
    const link: ChainNodeLink = {
      hubId: h.id,
      next: h.next,
      position: { ...h.position },
    };
    if (h.type === 'router') {
      const rc = h.config as RouterConfig;
      link.routerDefaultTarget = rc.defaultTarget;
      const targets: Record<string, string> = {};
      for (const r of rc.rules) {
        if (r.target) targets[r.id] = r.target;
      }
      link.routerRuleTargets = targets;
    }
    return link;
  });
  const chain: ChainDefinition = {
    id: chainId,
    name: 'macOS Multi-Hop',
    description: doc.description,
    active: true,
    nodes,
    updatedAt: new Date().toISOString(),
  };
  const config: UserConfig = {
    schemaVersion: '1.0',
    theme: 'system',
    activeChainId: chainId,
    targetPlatform: 'darwin/arm64',
    updatedAt: new Date().toISOString(),
  };
  return {
    storePath: '~/.nknot',
    config,
    hubs,
    chains: [chain],
  };
}

export function loadWorkspaceFromLocalStorage(): WorkspaceState | null {
  try {
    const rawCfg = localStorage.getItem(STORAGE_KEY_CONFIG);
    const rawHubs = localStorage.getItem(STORAGE_KEY_HUBS);
    const rawChains = localStorage.getItem(STORAGE_KEY_CHAINS);
    if (!rawCfg || !rawHubs || !rawChains) return null;
    const config = JSON.parse(rawCfg) as UserConfig;
    const hubs = JSON.parse(rawHubs) as HubDefinition[];
    const chains = JSON.parse(rawChains) as ChainDefinition[];
    if (!Array.isArray(hubs) || !Array.isArray(chains) || chains.length === 0) return null;
    return {
      storePath: '~/.nknot',
      config,
      hubs,
      chains,
    };
  } catch {
    return null;
  }
}

export function saveWorkspaceToLocalStorage(state: WorkspaceState): void {
  try {
    localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(state.config));
    localStorage.setItem(STORAGE_KEY_HUBS, JSON.stringify(state.hubs));
    localStorage.setItem(STORAGE_KEY_CHAINS, JSON.stringify(state.chains));
  } catch {
    // Ignore storage quota errors.
  }
}

/**
 * Returns a map from hubId -> active chain ID across all chains.
 * Because each Hub may only be active in one chain, every entry is unique.
 */
export function getHubActiveChainMap(chains: ChainDefinition[]): Map<string, ChainDefinition> {
  const map = new Map<string, ChainDefinition>();
  for (const chain of chains) {
    if (!chain.active) continue;
    for (const node of chain.nodes) {
      if (!map.has(node.hubId)) {
        map.set(node.hubId, chain);
      }
    }
  }
  return map;
}

/**
 * Returns conflicts if `targetChain` were marked active alongside existing active chains.
 */
export function findActiveHubConflicts(
  targetChain: ChainDefinition,
  allChains: ChainDefinition[]
): Array<{ hubId: string; chainId: string; chainName: string }> {
  const otherActive = new Map<string, ChainDefinition>();
  for (const c of allChains) {
    if (!c.active || c.id === targetChain.id) continue;
    for (const n of c.nodes) {
      otherActive.set(n.hubId, c);
    }
  }
  const conflicts: Array<{ hubId: string; chainId: string; chainName: string }> = [];
  for (const n of targetChain.nodes) {
    const owner = otherActive.get(n.hubId);
    if (owner) {
      conflicts.push({
        hubId: n.hubId,
        chainId: owner.id,
        chainName: owner.name,
      });
    }
  }
  return conflicts;
}

/**
 * Projects a ChainDefinition and global HubDefinitions into HubNode[] for the canvas and validator.
 */
export function materializeChainHubs(
  chain: ChainDefinition | null,
  allHubs: HubDefinition[]
): HubNode[] {
  if (!chain) return [];
  const hubMap = new Map(allHubs.map((h) => [h.id, h]));
  const result: HubNode[] = [];

  for (const node of chain.nodes) {
    const def = hubMap.get(node.hubId);
    if (!def) continue;

    let config = def.config;
    if (def.type === 'router') {
      const rc = def.config as RouterConfig;
      const defaultTarget =
        node.routerDefaultTarget !== undefined ? node.routerDefaultTarget : rc.defaultTarget;
      const rules = rc.rules.map((r) => ({
        ...r,
        target:
          node.routerRuleTargets && r.id in node.routerRuleTargets
            ? node.routerRuleTargets[r.id]
            : r.target,
      }));
      config = { defaultTarget, rules };
    }

    result.push({
      id: def.id,
      type: def.type,
      label: def.label,
      listen: def.listen,
      next: node.next,
      position: { x: node.position.x, y: node.position.y },
      config,
    });
  }

  return result;
}

/**
 * Builds a NknotDocument projection for validator & canvas compatibility.
 */
export function buildChainValidationDoc(
  chain: ChainDefinition | null,
  allHubs: HubDefinition[],
  config: UserConfig
): NknotDocument {
  return {
    schemaVersion: '1.0',
    name: chain?.name ?? 'nknot',
    description: chain?.description ?? '',
    api: {
      listen: '127.0.0.1:9090',
      transport: 'tcp',
      unixSocketPath: '',
      authToken: '',
    },
    targetPlatform: config.targetPlatform,
    hubs: materializeChainHubs(chain, allHubs),
    updatedAt: chain?.updatedAt ?? new Date().toISOString(),
  };
}
