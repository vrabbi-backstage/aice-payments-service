#!/usr/bin/env node
// PostToolUse (Edit|Write|MultiEdit): when an API contract file changes, diff it
// against HEAD, and if anything is breaking ask Backstage who depends on it.
// The result is fed back to Claude (decision: block) so it must address the
// blast radius before carrying on - and shown to the developer.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  emit,
  git,
  log,
  mcp,
  projectDir,
  readCatalogInfo,
  readInput,
  readJson,
  unreachable,
  writeJson,
} from './lib/aice.mjs';
import { diffOpenApi } from './lib/openapi-diff.mjs';
import { parse } from './lib/yaml.mjs';

const input = await readInput();
const file = input.tool_input?.file_path ?? input.tool_input?.path;
if (!file) process.exit(0);
const rel = path.relative(projectDir, path.resolve(projectDir, file)).split(path.sep).join('/');

// Which API entity is defined by this file?
const { entities } = readCatalogInfo();
const apiEntity = entities.find(e => {
  if (e.kind !== 'API') return false;
  const t = e.spec?.definition?.$text ?? e.spec?.definition?.$openapi;
  return typeof t === 'string' && path.posix.normalize(t.replace(/^\.\//, '')) === rel;
});
if (!apiEntity && !/(^|\/)openapi[^/]*\.ya?ml$/.test(rel)) process.exit(0);

let newDoc;
try {
  newDoc = parse(readFileSync(path.join(projectDir, rel), 'utf8'));
} catch (e) {
  emit('PostToolUse', { context: `${rel} is not valid YAML: ${e.message}. Fix it before continuing.` });
  process.exit(0);
}
const oldText = git(['show', `HEAD:${rel}`]);
if (!oldText) process.exit(0); // brand new API, nothing to break
const changes = diffOpenApi(parse(oldText), newDoc);
if (!changes.length) process.exit(0);

const apiName = apiEntity?.metadata?.name ?? newDoc?.info?.['x-backstage-api'];
const breaking = changes.filter(c => c.breaking);

// Don't nag repeatedly about the same diff
const stateFile = path.join(projectDir, '.aice', 'state.json');
const state = readJson(stateFile, {});
const digest = createHash('sha1').update(JSON.stringify(changes)).digest('hex');
if (state[`api:${rel}`] === digest) process.exit(0);
state[`api:${rel}`] = digest;
writeJson(stateFile, state);

if (!breaking.length) {
  emit('PostToolUse', {
    context: `Non-breaking change to ${apiName ?? rel}: ${changes.map(c => `${c.change} ${c.method} ${c.path}${c.detail ? ` (${c.detail})` : ''}`).join('; ')}. Remember to bump info.version (minor).`,
    message: `Backstage → ${apiName ?? rel}: ${changes.length} non-breaking change(s)`,
  });
  process.exit(0);
}

try {
  const br = await mcp('api-blast-radius', {
    apiRef: `api:default/${apiName}`,
    changes: breaking,
  });
  log('api-change-guard', `${apiName} breaking=${breaking.length} consumers=${br.directConsumers.length}`);
  const teams = br.teamsToNotify.map(t => t.displayName).join(', ');
  emit('PostToolUse', {
    message: `Backstage → BREAKING change to ${apiName}: ${br.directConsumers.length} consumer(s) across ${br.teamsToNotify.length} team(s) (${teams}) - severity ${br.severity.toUpperCase()}`,
    extra: {
      decision: 'block',
      reason: [
        br.markdown,
        '',
        'Stop and tell the developer exactly who will break and why. Then propose a non-breaking alternative',
        '(keep the old field/endpoint and add the new one, or introduce a new version) and ask before proceeding.',
        'If they confirm the breaking change, draft a short notice for the affected teams listed above.',
      ].join('\n'),
    },
  });
} catch (e) {
  emit('PostToolUse', {
    message: unreachable('api-change-guard', e),
    context: `Breaking API changes detected in ${rel} (${breaking.map(b => b.change).join(', ')}) but blast radius could not be computed.`,
  });
}
