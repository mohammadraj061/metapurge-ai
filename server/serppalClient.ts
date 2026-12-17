import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.ts';

const ENV_FILE = path.join(process.cwd(), '.env');

function readEnvFile(): Record<string, string> {
  const result: Record<string, string> = {};
  try {
    if (!fs.existsSync(ENV_FILE)) return result;
    const raw = fs.readFileSync(ENV_FILE, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      result[key] = val;
    }
  } catch {
    // ignore
  }
  return result;
}

export function getSerpPalConfig(): { url: string; apiKey: string } {
  const urlRow = db
    .prepare('SELECT value FROM saas_settings WHERE key = ?')
    .get('serppalMcpUrl') as { value: string } | undefined;
  const keyRow = db
    .prepare('SELECT value FROM saas_settings WHERE key = ?')
    .get('serppalApiKey') as { value: string } | undefined;

  const fileEnv = readEnvFile();
  const url = (urlRow?.value || process.env.SERPPAL_MCP_URL || fileEnv.SERPPAL_MCP_URL || 'https://serppal.com/mcp').trim();
  const apiKey = (keyRow?.value || process.env.SERPPAL_API_KEY || fileEnv.SERPPAL_API_KEY || '').trim();

  return { url, apiKey };
}

export function getMaskedSerpPalKey(): string {
  const { apiKey } = getSerpPalConfig();
  if (!apiKey) return '';
  if (apiKey.length <= 12) return '••••••••';
  return `${apiKey.slice(0, 8)}••••••••${apiKey.slice(-4)}`;
}

async function mcpRpc<T = unknown>(
  method: string,
  params: Record<string, unknown>
): Promise<T> {
  const { url, apiKey } = getSerpPalConfig();
  if (!apiKey) {
    throw new Error('SerpPal MCP API key is not configured on the server.');
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method,
      params,
    }),
  });

  if (!res.ok) {
    throw new Error(`SerpPal MCP request failed (HTTP ${res.status}).`);
  }

  const contentType = res.headers.get('content-type') || '';
  let payload: Record<string, unknown>;

  if (contentType.includes('text/event-stream')) {
    const raw = await res.text();
    const dataLine = raw
      .split(/\r?\n/)
      .find((l) => l.startsWith('data: '));
    if (!dataLine) {
      throw new Error('Empty SSE response from SerpPal MCP.');
    }
    payload = JSON.parse(dataLine.slice(6)) as Record<string, unknown>;
  } else {
    payload = (await res.json()) as Record<string, unknown>;
  }

  if (payload.error && typeof payload.error === 'object') {
    const errObj = payload.error as { message?: string };
    throw new Error(errObj.message || 'SerpPal MCP returned an error.');
  }

  return payload.result as T;
}

export async function getSerpPalStatus(): Promise<{
  connected: boolean;
  serverUrl: string;
  keyPreview: string;
  serverName?: string;
  serverVersion?: string;
  toolCount: number;
  tools: Array<{ name: string; title?: string; description?: string }>;
  error?: string;
}> {
  const { url } = getSerpPalConfig();
  const keyPreview = getMaskedSerpPalKey();
  try {
    const init = await mcpRpc<{
      serverInfo?: { name?: string; title?: string; version?: string };
    }>('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'MetaPurge-AI', version: '1.0.0' },
    });

    const list = await mcpRpc<{
      tools?: Array<{ name: string; title?: string; description?: string }>;
    }>('tools/list', {});

    const tools = (list?.tools || []).map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
    }));

    return {
      connected: true,
      serverUrl: url,
      keyPreview,
      serverName: init?.serverInfo?.title || init?.serverInfo?.name || 'SerpPal',
      serverVersion: init?.serverInfo?.version || '1.0.0',
      toolCount: tools.length,
      tools,
    };
  } catch (err) {
    return {
      connected: false,
      serverUrl: url,
      keyPreview,
      toolCount: 0,
      tools: [],
      error: err instanceof Error ? err.message : 'Unable to reach SerpPal MCP.',
    };
  }
}

export async function callSerpPalTool<T = Record<string, unknown>>(
  name: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  // Strip undefined values so strict MCP additionalProperties/type checks pass cleanly
  const cleanArgs: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (v !== undefined && v !== null && v !== '') {
      cleanArgs[k] = v;
    }
  }

  const result = await mcpRpc<{
    isError?: boolean;
    structuredContent?: T;
    content?: Array<{ type: string; text?: string }>;
  }>('tools/call', {
    name,
    arguments: cleanArgs,
  });

  if (result?.isError) {
    const errText = result.content?.map((c) => c.text).filter(Boolean).join(' ') || 'SerpPal tool error.';
    throw new Error(errText);
  }

  if (result?.structuredContent !== undefined) {
    return result.structuredContent;
  }

  const text = result?.content?.find((c) => c.type === 'text' && c.text)?.text;
  if (text) {
    try {
      return JSON.parse(text) as T;
    } catch {
      return { text } as unknown as T;
    }
  }

  return {} as T;
}
