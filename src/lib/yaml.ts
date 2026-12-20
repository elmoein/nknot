import type { NknotDocument } from '../types/nknot';

function escapeYamlString(value: string): string {
  if (value === '') return '""';
  if (/[:#[\]{}&*!|>'"%@`]|^\s|\s$|^(true|false|null|yes|no)$/i.test(value)) {
    return JSON.stringify(value);
  }
  return value;
}

function serializeValue(val: unknown, indent: number): string {
  const pad = ' '.repeat(indent);
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'boolean' || typeof val === 'number') return String(val);
  if (typeof val === 'string') return escapeYamlString(val);
  if (Array.isArray(val)) {
    if (val.length === 0) return '[]';
    return val
      .map((item) => {
        if (item !== null && typeof item === 'object') {
          const entries = Object.entries(item as Record<string, unknown>);
          if (entries.length === 0) return `${pad}- {}`;
          const lines = entries.map(([k, v], idx) => {
            const prefix = idx === 0 ? `${pad}- ` : `${pad}  `;
            const rendered = serializeValue(v, indent + 4);
            if (typeof v === 'object' && v !== null && (!Array.isArray(v) || v.length > 0)) {
              return `${prefix}${k}:\n${rendered}`;
            }
            return `${prefix}${k}: ${rendered}`;
          });
          return lines.join('\n');
        }
        return `${pad}- ${serializeValue(item, indent + 2)}`;
      })
      .join('\n');
  }
  const entries = Object.entries(val as Record<string, unknown>);
  if (entries.length === 0) return '{}';
  return entries
    .map(([k, v]) => {
      if (v !== null && typeof v === 'object') {
        if (Array.isArray(v) && v.length === 0) {
          return `${pad}${k}: []`;
        }
        return `${pad}${k}:\n${serializeValue(v, indent + 2)}`;
      }
      return `${pad}${k}: ${serializeValue(v, indent + 2)}`;
    })
    .join('\n');
}

export function serializeToYaml(doc: NknotDocument): string {
  const lines: string[] = [
    '# Nknot declarative topology configuration',
    `# Generated: ${new Date().toISOString()}`,
    `name: ${escapeYamlString(doc.name)}`,
    'api:',
    `  listen: ${escapeYamlString(doc.api.listen)}`,
    `  transport: ${escapeYamlString(doc.api.transport)}`,
    `  unix_socket: ${escapeYamlString(doc.api.unixSocketPath)}`,
    '',
    'hubs:',
  ];

  for (const hub of doc.hubs) {
    lines.push(`  - id: ${escapeYamlString(hub.id)}`);
    lines.push(`    type: ${escapeYamlString(hub.type)}`);
    if (hub.listen.trim()) {
      lines.push(`    listen: ${escapeYamlString(hub.listen.trim())}`);
    }
    if (hub.next.trim() && hub.type !== 'router') {
      lines.push(`    next: ${escapeYamlString(hub.next.trim())}`);
    }
    const configEntries = Object.entries(hub.config as unknown as Record<string, unknown>);
    if (configEntries.length > 0) {
      lines.push('    config:');
      for (const [k, v] of configEntries) {
        const snakeKey = k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
        if (v !== null && typeof v === 'object') {
          if (Array.isArray(v) && v.length === 0) {
            lines.push(`      ${snakeKey}: []`);
          } else {
            lines.push(`      ${snakeKey}:`);
            lines.push(serializeValue(v, 8));
          }
        } else {
          lines.push(`      ${snakeKey}: ${serializeValue(v, 8)}`);
        }
      }
    }
    lines.push('');
  }

  return lines.join('\n').trimEnd() + '\n';
}

export function serializeToNknotJson(doc: NknotDocument): string {
  return JSON.stringify(doc, null, 2) + '\n';
}

export function parseNknotJson(raw: string): { doc?: NknotDocument; error?: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { error: `Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}` };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { error: 'Config file must be a JSON object.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.hubs)) {
    return { error: 'Missing required "hubs" array in .nknot configuration.' };
  }

  const allowedTypes = new Set([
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

  for (let i = 0; i < obj.hubs.length; i++) {
    const h = obj.hubs[i] as Record<string, unknown>;
    if (!h || typeof h !== 'object') {
      return { error: `Hub entry at index ${i} must be an object.` };
    }
    if (typeof h.id !== 'string' || !h.id.trim()) {
      return { error: `Hub entry at index ${i} is missing a string "id".` };
    }
    if (typeof h.type !== 'string' || !allowedTypes.has(h.type)) {
      return { error: `Hub "${h.id}" has unsupported type "${String(h.type)}".` };
    }
  }

  const normalized: NknotDocument = {
    schemaVersion: '1.0',
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name : 'nknot-topology',
    description: typeof obj.description === 'string' ? obj.description : '',
    api: {
      listen:
        typeof (obj.api as Record<string, unknown> | undefined)?.listen === 'string'
          ? String((obj.api as Record<string, unknown>).listen)
          : '127.0.0.1:9090',
      transport:
        (obj.api as Record<string, unknown> | undefined)?.transport === 'unix' ? 'unix' : 'tcp',
      unixSocketPath:
        typeof (obj.api as Record<string, unknown> | undefined)?.unixSocketPath === 'string'
          ? String((obj.api as Record<string, unknown>).unixSocketPath)
          : '/tmp/nknotd.sock',
      authToken:
        typeof (obj.api as Record<string, unknown> | undefined)?.authToken === 'string'
          ? String((obj.api as Record<string, unknown>).authToken)
          : '',
    },
    targetPlatform:
      obj.targetPlatform === 'darwin/amd64' ||
      obj.targetPlatform === 'linux/amd64' ||
      obj.targetPlatform === 'linux/arm64' ||
      obj.targetPlatform === 'windows/amd64'
        ? obj.targetPlatform
        : 'darwin/arm64',
    hubs: (obj.hubs as NknotDocument['hubs']).map((h, idx) => ({
      id: h.id.trim(),
      type: h.type,
      label: typeof h.label === 'string' && h.label.trim() ? h.label : h.id.trim(),
      listen: typeof h.listen === 'string' ? h.listen : '',
      next: typeof h.next === 'string' ? h.next : '',
      position:
        h.position &&
        typeof h.position.x === 'number' &&
        typeof h.position.y === 'number'
          ? { x: h.position.x, y: h.position.y }
          : { x: 80 + idx * 290, y: 220 },
      config: h.config && typeof h.config === 'object' ? h.config : ({} as NknotDocument['hubs'][number]['config']),
    })),
    updatedAt: new Date().toISOString(),
  };

  return { doc: normalized };
}
