// Shared helpers for the ShopFlow Claude Code harness hooks.
// Everything platform-related goes through ONE place: the Backstage MCP server.
// Hooks fail open: if Backstage is unreachable the developer keeps working
// and gets a one-line warning instead of a broken session.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, appendFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { parseAllDocuments } from './yaml.mjs';

export const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();

/** Load ~/.config/aice/env (written by setup) without overriding real env vars. */
function loadEnvFile() {
  const candidates = [
    process.env.AICE_ENV_FILE,
    path.join(homedir(), '.config', 'aice', 'env'),
  ].filter(Boolean);
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
    }
  }
}
loadEnvFile();

export const BACKSTAGE_URL = (process.env.BACKSTAGE_URL || 'http://localhost:7007').replace(/\/$/, '');
export const MCP_URL = `${BACKSTAGE_URL}/api/mcp-actions/v1`;
const TOKEN = process.env.BACKSTAGE_MCP_TOKEN;

export async function readInput() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function log(hook, msg) {
  try {
    const dir = path.join(projectDir, '.aice');
    mkdirSync(dir, { recursive: true });
    appendFileSync(path.join(dir, 'hooks.log'), `${new Date().toISOString()} [${hook}] ${msg}\n`);
  } catch {
    /* ignore */
  }
}

let rpcId = 0;
/**
 * Call a Backstage MCP tool (tools/call over Streamable HTTP) and return its
 * structured output. Same server, same tools Claude itself uses.
 */
export async function mcp(tool, args = {}, { timeoutMs = 20000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(MCP_URL, {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: ++rpcId,
        method: 'tools/call',
        params: { name: tool, arguments: args },
      }),
    });
    if (!res.ok) throw new Error(`MCP HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const text = await res.text();
    const msg = parseRpc(text);
    if (msg.error) throw new Error(`MCP error: ${msg.error.message}`);
    const result = msg.result ?? {};
    if (result.isError) {
      throw new Error(result.content?.map(c => c.text).join(' ') || 'tool error');
    }
    if (result.structuredContent) return result.structuredContent;
    const first = result.content?.find(c => c.type === 'text')?.text;
    return first ? JSON.parse(first) : {};
  } finally {
    clearTimeout(t);
  }
}

function parseRpc(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) return JSON.parse(trimmed);
  // SSE: take the last data: line that parses as a JSON-RPC message
  const datas = trimmed
    .split(/\r?\n/)
    .filter(l => l.startsWith('data:'))
    .map(l => l.slice(5).trim());
  for (let i = datas.length - 1; i >= 0; i--) {
    try {
      return JSON.parse(datas[i]);
    } catch {
      /* continue */
    }
  }
  throw new Error(`Unparseable MCP response: ${trimmed.slice(0, 200)}`);
}

export function git(args, opts = {}) {
  try {
    return execFileSync('git', args, {
      cwd: projectDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      ...opts,
    }).trim();
  } catch {
    return '';
  }
}

export function repoSlug() {
  const url = git(['remote', 'get-url', 'origin']);
  const m = url.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/);
  return m ? m[1] : undefined;
}

export function readCatalogInfo() {
  const file = path.join(projectDir, 'catalog-info.yaml');
  if (!existsSync(file)) return { file, docs: [], entities: [] };
  const docs = parseAllDocuments(readFileSync(file, 'utf8'));
  return { file, docs, entities: docs.map(d => d.toJS()).filter(Boolean) };
}

export function componentRef() {
  const { entities } = readCatalogInfo();
  const c = entities.find(e => e.kind === 'Component');
  return c ? `component:${c.metadata?.namespace ?? 'default'}/${c.metadata.name}` : undefined;
}

export function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

/** Emit a hook result. `context` goes to Claude, `message` is shown to the developer. */
export function emit(event, { context, message, extra = {} } = {}) {
  const out = { ...extra };
  if (message) out.systemMessage = message;
  if (context) {
    out.hookSpecificOutput = {
      hookEventName: event,
      additionalContext: context,
      ...(extra.hookSpecificOutput ?? {}),
    };
  } else if (extra.hookSpecificOutput) {
    out.hookSpecificOutput = { hookEventName: event, ...extra.hookSpecificOutput };
  }
  process.stdout.write(JSON.stringify(out));
}

export function unreachable(hook, err) {
  log(hook, `Backstage unreachable: ${err?.message ?? err}`);
  return `Backstage MCP not reachable at ${BACKSTAGE_URL} (${hook} skipped). Run setup/scripts/start-backstage.sh or set BACKSTAGE_URL.`;
}
