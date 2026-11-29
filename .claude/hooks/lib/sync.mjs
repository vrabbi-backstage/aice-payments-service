// Install / update / prune AI resources (skills, rules, hooks) from the
// Backstage catalog into this repository. The catalog decides WHAT applies
// (by matching repo facts against AiResource tags); the content version is a
// hash of the source files, so anything merged to the resources repo flows
// into every matching repo on the next session.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { log, mcp, projectDir, readJson, writeJson } from './aice.mjs';
import { repoFacts } from './facts.mjs';

const LOCK = path.join(projectDir, '.aice', 'ai-resources.lock.json');

function safeJoin(base, rel) {
  const target = path.resolve(projectDir, base, rel);
  const root = path.resolve(projectDir, base);
  if (!target.startsWith(root + path.sep) && target !== root) {
    throw new Error(`Refusing to write outside ${base}: ${rel}`);
  }
  return target;
}

export async function syncAiResources({ dryRun = false } = {}) {
  const facts = repoFacts();
  const lock = readJson(LOCK, { resources: {} });
  const { resources } = await mcp('match-ai-resources', {
    agent: 'claude-code',
    facts,
  });

  const summary = { facts, installed: [], updated: [], removed: [], unchanged: [] };
  const wanted = new Set();

  for (const r of resources) {
    wanted.add(r.ref);
    const current = lock.resources[r.ref];
    if (current && current.version === r.version && current.installPath === r.installPath) {
      summary.unchanged.push(r.name);
      continue;
    }
    const bundle = await mcp('get-ai-resource-bundle', { entityRef: r.ref });
    if (!dryRun) {
      const newFiles = new Set(bundle.files.map(f => f.path));
      // remove files that existed in the previous version but not in this one
      for (const old of current?.files ?? []) {
        if (!newFiles.has(old)) rmSync(safeJoin(current.installPath, old), { force: true });
      }
      for (const f of bundle.files) {
        const target = safeJoin(bundle.installPath, f.path);
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, f.content);
      }
      lock.resources[r.ref] = {
        name: r.name,
        type: r.type,
        version: bundle.version,
        installPath: bundle.installPath,
        matchedOn: r.matchedOn,
        files: bundle.files.map(f => f.path),
      };
    }
    if (current) summary.updated.push(`${r.name} ${current.version.slice(0, 7)}→${bundle.version.slice(0, 7)}`);
    else summary.installed.push(r.name);
  }

  // prune resources that no longer apply (e.g. repo stopped using Lambda)
  for (const [ref, entry] of Object.entries(lock.resources)) {
    if (wanted.has(ref)) continue;
    if (!dryRun) {
      for (const f of entry.files ?? []) rmSync(safeJoin(entry.installPath, f), { force: true });
      delete lock.resources[ref];
    }
    summary.removed.push(entry.name);
  }

  if (!dryRun) {
    lock.syncedAt = new Date().toISOString();
    lock.facts = facts;
    writeJson(LOCK, lock);
  }
  log('sync', JSON.stringify(summary));
  return summary;
}

export function describeSync(s) {
  const parts = [];
  if (s.installed.length) parts.push(`installed ${s.installed.length} (${s.installed.join(', ')})`);
  if (s.updated.length) parts.push(`updated ${s.updated.join(', ')}`);
  if (s.removed.length) parts.push(`removed ${s.removed.join(', ')}`);
  if (s.unchanged.length) parts.push(`${s.unchanged.length} up to date`);
  return parts.join('; ');
}

export { existsSync };
