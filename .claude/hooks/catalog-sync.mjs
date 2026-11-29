#!/usr/bin/env node
// PostToolUse (Edit|Write|MultiEdit): keep catalog-info.yaml true to the code.
//  - every OpenAPI file in the repo is registered as an API entity the component provides
//  - every `<NAME>_API_URL` env var used in code becomes a consumesApis entry (verified in Backstage)
// The catalog stays accurate without anyone hand-editing YAML, so the next
// agent (or human) sees the real dependency graph.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  emit,
  log,
  mcp,
  projectDir,
  readCatalogInfo,
  readInput,
} from './lib/aice.mjs';
import { Document, parse } from './lib/yaml.mjs';

const input = await readInput();
const file = input.tool_input?.file_path ?? input.tool_input?.path;
const manual = process.argv.includes('--all');
if (!manual) {
  if (!file) process.exit(0);
  const rel = path.relative(projectDir, path.resolve(projectDir, file)).split(path.sep).join('/');
  const relevant =
    /(^|\/)openapi[^/]*\.ya?ml$/.test(rel) || /^(src|app|lib|handlers?)\//.test(rel);
  if (!relevant) process.exit(0);
}

const IGNORE = new Set(['node_modules', '.git', 'dist', 'build', '.terraform', '.claude', '.aice', 'coverage']);
const files = [];
(function walk(dir, depth = 0) {
  if (depth > 5) return;
  for (const name of readdirSync(dir)) {
    if (IGNORE.has(name)) continue;
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, depth + 1);
    else files.push(path.relative(projectDir, full).split(path.sep).join('/'));
  }
})(projectDir);

const { file: catalogFile, docs } = readCatalogInfo();
const componentDoc = docs.find(d => d.get('kind') === 'Component');
if (!componentDoc) process.exit(0);
const component = componentDoc.toJS();
const changes = [];

// 1. Provided APIs <- OpenAPI files in the repo
const specFiles = files.filter(f => /(^|\/)openapi[^/]*\.ya?ml$/.test(f));
const provides = new Set(component.spec.providesApis ?? []);
for (const spec of specFiles) {
  let doc;
  try {
    doc = parse(readFileSync(path.join(projectDir, spec), 'utf8'));
  } catch {
    continue;
  }
  const name =
    doc?.info?.['x-backstage-api'] ??
    String(doc?.info?.title ?? path.basename(spec, path.extname(spec)))
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  let apiDoc = docs.find(d => d.get('kind') === 'API' && d.getIn(['metadata', 'name']) === name);
  if (!apiDoc) {
    apiDoc = new Document({
      apiVersion: 'backstage.io/v1alpha1',
      kind: 'API',
      metadata: {
        name,
        title: doc?.info?.title,
        description: doc?.info?.description?.split('\n')[0],
        annotations: doc?.info?.['x-base-url-env']
          ? { 'aice.io/base-url-env': doc.info['x-base-url-env'] }
          : undefined,
      },
      spec: {
        type: 'openapi',
        lifecycle: component.spec.lifecycle,
        owner: component.spec.owner,
        system: component.spec.system,
        definition: { $text: `./${spec}` },
      },
    });
    docs.push(apiDoc);
    changes.push(`registered API ${name} from ${spec}`);
  } else {
    const desc = doc?.info?.description?.split('\n')[0];
    if (desc && apiDoc.getIn(['metadata', 'description']) !== desc) {
      apiDoc.setIn(['metadata', 'description'], desc);
      changes.push(`${name}: description synced from OpenAPI`);
    }
  }
  if (!provides.has(name)) {
    provides.add(name);
    changes.push(`providesApis += ${name}`);
  }
}
if (changes.some(c => c.startsWith('providesApis'))) {
  componentDoc.setIn(['spec', 'providesApis'], [...provides]);
}

// 2. Consumed APIs <- *_API_URL env vars referenced in source
const envVars = new Set();
for (const f of files.filter(f => /\.(ts|js|mjs|py|go)$/.test(f) && !/\.test\.|__tests__/.test(f))) {
  const src = readFileSync(path.join(projectDir, f), 'utf8');
  for (const m of src.matchAll(/\b([A-Z][A-Z0-9_]*)_API_URL\b/g)) envVars.add(m[1]);
}
const bare = r => String(r).replace(/^api:(default\/)?/i, '');
const consumes = new Set(component.spec.consumesApis ?? []);
const consumedNames = new Set([...consumes].map(bare));
const own = new Set(provides);
for (const v of envVars) {
  const apiName = `${v.toLowerCase().replace(/_/g, '-')}-api`;
  if (own.has(apiName) || consumedNames.has(apiName)) continue;
  try {
    const api = await mcp('get-api-definition', { apiRef: apiName, includeDefinition: false }, { timeoutMs: 8000 });
    consumes.add(api.name);
    consumedNames.add(api.name);
    changes.push(`consumesApis += ${api.name} (found ${v}_API_URL in code; owned by ${api.owners?.[0]?.displayName ?? api.owner})`);
  } catch (e) {
    log('catalog-sync', `could not verify ${apiName}: ${e.message}`);
  }
}
// Declared but not (yet) used in code: tell Claude, never silently remove a dependency
const unused = [...consumedNames].filter(n => !envVars.has(n.replace(/-api$/, '').toUpperCase().replace(/-/g, '_')));
if (changes.some(c => c.startsWith('consumesApis'))) {
  componentDoc.setIn(['spec', 'consumesApis'], [...consumes]);
}

if (!changes.length) {
  if (unused.length && !manual) log('catalog-sync', `declared but unused: ${unused.join(', ')}`);
  process.exit(0);
}

const out = docs
  .map((d, i) => {
    const s = d.toString({ lineWidth: 0, flowCollectionPadding: false });
    return i === 0 || s.startsWith('---') ? s : `---\n${s}`;
  })
  .join('');

// Validate with the catalog before writing ($text refs are resolved by Backstage at ingestion)
try {
  for (const d of docs) {
    const js = d.toJS();
    if (js?.spec?.definition && typeof js.spec.definition !== 'string') js.spec.definition = 'placeholder';
    const res = await mcp('validate-entity', { entity: new Document(js).toString() }, { timeoutMs: 8000 });
    if (!res.isValid) {
      emit('PostToolUse', {
        context: `catalog-info.yaml sync skipped - Backstage rejected the result: ${res.errors.join('; ')}`,
      });
      process.exit(0);
    }
  }
} catch (e) {
  log('catalog-sync', `validation unavailable: ${e.message}`);
}

writeFileSync(catalogFile, out);
log('catalog-sync', changes.join(' | '));
emit('PostToolUse', {
  message: `Backstage → catalog-info.yaml synced: ${changes.join('; ')}`,
  context: `The platform hook updated catalog-info.yaml to reflect the code (${changes.join('; ')}). Keep these changes and include catalog-info.yaml in the commit.`,
});
