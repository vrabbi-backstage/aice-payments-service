#!/usr/bin/env node
// SessionStart: load app-centric platform context from Backstage and make sure
// the repo's AI resources (skills, rules, hooks) match what the catalog says.
import {
  componentRef,
  emit,
  log,
  mcp,
  readCatalogInfo,
  readInput,
  repoSlug,
  unreachable,
} from './lib/aice.mjs';
import { describeSync, syncAiResources } from './lib/sync.mjs';

const input = await readInput();
const ref = componentRef();
const slug = repoSlug();

if (!ref && !slug) {
  // Not a catalog-registered repo: nothing to do.
  process.exit(0);
}

const [ctx, sync] = await Promise.allSettled([
  mcp('get-service-context', ref ? { entityRef: ref } : { repoSlug: slug }),
  process.env.AICE_SKIP_SYNC ? Promise.resolve(null) : syncAiResources(),
]);

const parts = [];
const notes = [];

if (ctx.status === 'fulfilled') {
  parts.push(ctx.value.markdown);
  const c = ctx.value.component;
  notes.push(
    `context for ${c.title ?? c.name}: ${ctx.value.providesApis.length} provided / ${ctx.value.consumesApis.length} consumed APIs, ${ctx.value.dependents.length} dependents`,
  );
} else if (/not found|No component/i.test(String(ctx.reason?.message))) {
  // Freshly scaffolded repo that the catalog hasn't ingested yet
  const { entities } = readCatalogInfo();
  const c = entities.find(e => e.kind === 'Component');
  parts.push(
    `## Platform context (local catalog-info.yaml - not yet ingested by Backstage)\n` +
      `Component ${c?.metadata?.name} owned by ${c?.spec?.owner}, system ${c?.spec?.system}. ` +
      `Provides: ${(c?.spec?.providesApis ?? []).join(', ') || 'none'}. Consumes: ${(c?.spec?.consumesApis ?? []).join(', ') || 'none'}.`,
  );
  notes.push('repo not yet in catalog (using local catalog-info.yaml)');
} else {
  emit('SessionStart', { message: unreachable('session-start', ctx.reason) });
  process.exit(0);
}

if (sync.status === 'fulfilled' && sync.value) {
  notes.push(`AI resources: ${describeSync(sync.value)}`);
  parts.push(
    `\nAI resources from the catalog are installed in .claude/skills and .claude/rules (matched on: ${sync.value.facts.join(', ')}). Prefer them over generic approaches.`,
  );
} else if (sync.status === 'rejected') {
  log('session-start', `sync failed: ${sync.reason?.message}`);
  notes.push('AI resource sync failed (see .aice/hooks.log)');
}

log('session-start', `source=${input.source ?? '?'} ${notes.join(' | ')}`);
emit('SessionStart', {
  context: parts.join('\n'),
  message: `Backstage → ${notes.join(' · ')}`,
});
