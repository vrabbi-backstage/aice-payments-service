// Derive matching facts about the repository: what it is written in, how it
// runs, what it deploys with. These facts are matched against AiResource
// tags in the catalog to decide which skills/rules apply.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { projectDir, readCatalogInfo } from './aice.mjs';

const IGNORE = new Set(['node_modules', '.git', 'dist', 'build', '.terraform', '.claude', '.aice', 'coverage']);

function walk(dir, depth = 0, out = []) {
  if (depth > 4) return out;
  let entries = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    if (IGNORE.has(name)) continue;
    const full = path.join(dir, name);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) walk(full, depth + 1, out);
    else if (out.length < 2000) out.push(full);
  }
  return out;
}

export function repoFacts() {
  const facts = new Set();
  const files = walk(projectDir);
  const rel = files.map(f => path.relative(projectDir, f).split(path.sep).join('/'));
  const has = re => rel.some(f => re.test(f));
  const read = f => {
    try {
      return readFileSync(path.join(projectDir, f), 'utf8');
    } catch {
      return '';
    }
  };

  const pkgPath = path.join(projectDir, 'package.json');
  if (existsSync(pkgPath)) {
    facts.add('node');
    facts.add('javascript');
    const pkg = JSON.parse(read('package.json') || '{}');
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    if (deps.typescript || has(/(^|\/)tsconfig\.json$/)) facts.add('typescript');
    for (const fw of ['express', 'fastify', 'react', 'next', 'jest', 'vitest', 'zod', 'aws-lambda', '@types/aws-lambda']) {
      if (deps[fw]) facts.add(fw.replace('@types/', ''));
    }
    if (Object.keys(deps).some(d => d.startsWith('@aws-sdk/'))) facts.add('aws-sdk');
  }
  if (has(/(^|\/)(pyproject\.toml|requirements\.txt)$/)) facts.add('python');
  if (has(/(^|\/)go\.mod$/)) facts.add('go');
  if (has(/(^|\/)Dockerfile$/)) facts.add('docker');
  if (has(/\.tf$/)) {
    facts.add('terraform');
    const tf = rel.filter(f => f.endsWith('.tf')).map(read).join('\n');
    if (/provider\s+"aws"/.test(tf)) facts.add('aws');
    if (/aws_lambda_function/.test(tf)) facts.add('aws-lambda');
    if (/aws_apigatewayv2_api/.test(tf)) facts.add('api-gateway');
    if (/aws_eks_|kubernetes_/.test(tf)) facts.add('eks');
    if (/aws_dynamodb_table|dynamodb_table\s*=\s*"/.test(tf)) facts.add('dynamodb');
    if (/aws_sqs_queue/.test(tf)) facts.add('sqs');
  }
  if (has(/(^|\/)(k8s|kubernetes|deploy)\/.*\.ya?ml$/)) facts.add('kubernetes');
  if (has(/(^|\/)openapi[^/]*\.ya?ml$/)) facts.add('openapi');
  if (has(/^\.github\/workflows\/.*\.ya?ml$/)) facts.add('github-actions');

  const { entities } = readCatalogInfo();
  const component = entities.find(e => e.kind === 'Component');
  if (component) {
    facts.add('backstage');
    for (const t of component.metadata?.tags ?? []) facts.add(String(t).toLowerCase());
    const runtime = component.metadata?.annotations?.['aice.io/runtime'];
    if (runtime) facts.add(runtime.toLowerCase());
    if (component.spec?.type) facts.add(String(component.spec.type).toLowerCase());
  }
  return [...facts].sort();
}
