import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import type {
  ChainDefinition,
  ChainNodeLink,
  HubDefinition,
  HubProtocolConfig,
  HubType,
} from '../types/nknot';

const ALLOWED_HUB_TYPES = new Set<HubType>([
  'vless',
  'vmess',
  'shadowsocks',
  'trojan',
  'wireguard',
  'socks5',
  'http',
  'direct',
  'forwarder',
  'ssh',
  'router',
]);

export interface ChainYamlBundle {
  schemaVersion: '1.0';
  kind: 'nknot-chain';
  exportedAt: string;
  chain: {
    id: string;
    name: string;
    description: string;
  };
  links: Array<{
    hubId: string;
    next: string;
    position: { x: number; y: number };
    routerDefaultTarget?: string;
    routerRuleTargets?: Record<string, string>;
  }>;
  hubs: HubDefinition[];
}

/**
 * Bundles a chain and every hub referenced inside it into a single self-contained YAML file.
 */
export function exportChainToYaml(chain: ChainDefinition, allHubs: HubDefinition[]): string {
  const hubMap = new Map(allHubs.map((h) => [h.id, h]));
  const includedHubs: HubDefinition[] = [];
  const seen = new Set<string>();

  for (const node of chain.nodes) {
    if (seen.has(node.hubId)) continue;
    const h = hubMap.get(node.hubId);
    if (h) {
      seen.add(node.hubId);
      includedHubs.push({
        id: h.id,
        type: h.type,
        label: h.label,
        listen: h.listen,
        config: JSON.parse(JSON.stringify(h.config)) as HubProtocolConfig,
      });
    }
  }

  const bundle: ChainYamlBundle = {
    schemaVersion: '1.0',
    kind: 'nknot-chain',
    exportedAt: new Date().toISOString(),
    chain: {
      id: chain.id,
      name: chain.name,
      description: chain.description,
    },
    links: chain.nodes.map((n) => ({
      hubId: n.hubId,
      next: n.next,
      position: { x: n.position.x, y: n.position.y },
      ...(n.routerDefaultTarget ? { routerDefaultTarget: n.routerDefaultTarget } : {}),
      ...(n.routerRuleTargets && Object.keys(n.routerRuleTargets).length > 0
        ? { routerRuleTargets: n.routerRuleTargets }
        : {}),
    })),
    hubs: includedHubs,
  };

  return `# Nknot Chain Export (self-contained: chain topology + all hub definitions)\n${stringifyYaml(bundle, {
    indent: 2,
    lineWidth: 100,
  })}`;
}

export interface ParsedChainYaml {
  chain?: ChainDefinition;
  hubs?: HubDefinition[];
  error?: string;
}

/**
 * Parses a single-file Chain YAML bundle back into a ChainDefinition and its embedded HubDefinitions.
 */
export function importChainFromYaml(raw: string): ParsedChainYaml {
  let parsed: unknown;
  try {
    parsed = parseYaml(raw.replace(/^\uFEFF/, ''));
  } catch (err) {
    return { error: `Invalid YAML syntax: ${err instanceof Error ? err.message : String(err)}` };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { error: 'Chain YAML file must contain a YAML mapping object.' };
  }

  const obj = parsed as Record<string, unknown>;
  const rawHubs = obj.hubs;
  if (!Array.isArray(rawHubs)) {
    return { error: 'Chain YAML is missing the required "hubs" list.' };
  }

  const hubs: HubDefinition[] = [];
  for (let i = 0; i < rawHubs.length; i += 1) {
    const h = rawHubs[i] as Record<string, unknown>;
    if (!h || typeof h !== 'object') {
      return { error: `Hub entry at index ${i} must be an object.` };
    }
    const id = typeof h.id === 'string' ? h.id.trim() : '';
    const type = typeof h.type === 'string' ? (h.type.trim() as HubType) : ('' as HubType);
    if (!id) {
      return { error: `Hub entry at index ${i} is missing an "id".` };
    }
    if (!ALLOWED_HUB_TYPES.has(type)) {
      return { error: `Hub "${id}" has unsupported type "${String(h.type)}".` };
    }
    hubs.push({
      id,
      type,
      label: typeof h.label === 'string' && h.label.trim() ? h.label.trim() : id,
      listen: typeof h.listen === 'string' ? h.listen.trim() : '',
      config:
        h.config && typeof h.config === 'object'
          ? (h.config as HubProtocolConfig)
          : ({} as HubProtocolConfig),
    });
  }

  const chainMeta = (obj.chain && typeof obj.chain === 'object'
    ? (obj.chain as Record<string, unknown>)
    : {}) as Record<string, unknown>;

  const rawId =
    typeof chainMeta.id === 'string' && chainMeta.id.trim()
      ? chainMeta.id.trim()
      : typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim()
        : 'imported-chain';
  const safeId =
    rawId
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'imported-chain';

  const name =
    typeof chainMeta.name === 'string' && chainMeta.name.trim()
      ? chainMeta.name.trim()
      : typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim()
        : safeId;

  const description =
    typeof chainMeta.description === 'string'
      ? chainMeta.description
      : typeof obj.description === 'string'
        ? obj.description
        : '';

  const rawLinks = Array.isArray(obj.links) ? obj.links : null;
  let nodes: ChainNodeLink[];

  if (rawLinks) {
    nodes = rawLinks
      .map((item, idx): ChainNodeLink | null => {
        const l = item as Record<string, unknown>;
        const hubId = typeof l?.hubId === 'string' ? l.hubId.trim() : typeof l?.hub_id === 'string' ? l.hub_id.trim() : '';
        if (!hubId) return null;
        const pos = l.position as Record<string, unknown> | undefined;
        return {
          hubId,
          next: typeof l.next === 'string' ? l.next.trim() : '',
          position: {
            x: typeof pos?.x === 'number' ? pos.x : 80 + idx * 290,
            y: typeof pos?.y === 'number' ? pos.y : 200,
          },
          ...(typeof l.routerDefaultTarget === 'string' && l.routerDefaultTarget.trim()
            ? { routerDefaultTarget: l.routerDefaultTarget.trim() }
            : {}),
          ...(l.routerRuleTargets && typeof l.routerRuleTargets === 'object'
            ? { routerRuleTargets: l.routerRuleTargets as Record<string, string> }
            : {}),
        };
      })
      .filter((n): n is ChainNodeLink => n !== null);
  } else {
    // Support simplified YAML where "next" sits directly on each hub item.
    nodes = (rawHubs as Array<Record<string, unknown>>).map((h, idx) => ({
      hubId: String(h.id).trim(),
      next: typeof h.next === 'string' ? h.next.trim() : '',
      position: { x: 80 + idx * 290, y: 200 },
    }));
  }

  return {
    hubs,
    chain: {
      id: safeId,
      name,
      description,
      active: false,
      nodes,
      updatedAt: new Date().toISOString(),
    },
  };
}
