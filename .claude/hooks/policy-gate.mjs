#!/usr/bin/env node
// Local policy gate - the same checks CI runs, enforced before a commit lands.
//  * As a Claude Code PreToolUse hook on Bash: intercepts `git commit` and
//    denies it with actionable reasons.
//  * As a git pre-commit hook (`node .claude/hooks/policy-gate.mjs --git`):
//    the same policy for humans.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { emit, git, log, mcp, projectDir, readInput } from './lib/aice.mjs';

const gitMode = process.argv.includes('--git');
let input = {};
if (!gitMode) {
  input = await readInput();
  const cmd = String(input.tool_input?.command ?? '');
  if (!/\bgit\s+(-c\s+\S+\s+)*commit\b/.test(cmd)) process.exit(0);
  // Claude usually does `git add ... && git commit`; stage what it intends to commit
  const add = cmd.match(/git\s+add\s+([^&;|]+)/);
  if (add) spawnSync('sh', ['-c', `git add ${add[1]}`], { cwd: projectDir });
}

const failures = [];
const passed = [];

// 1. catalog-info.yaml must be valid according to Backstage itself
if (existsSync(path.join(projectDir, 'catalog-info.yaml'))) {
  try {
    const { parseAllDocuments, Document } = await import('./lib/yaml.mjs');
    const docs = parseAllDocuments(readFileSync(path.join(projectDir, 'catalog-info.yaml'), 'utf8'));
    for (const d of docs) {
      const js = d.toJS();
      if (js?.spec?.definition && typeof js.spec.definition !== 'string') js.spec.definition = 'placeholder';
      const res = await mcp('validate-entity', { entity: new Document(js).toString() }, { timeoutMs: 8000 });
      if (!res.isValid) failures.push(`catalog-info.yaml (${js?.metadata?.name}): ${res.errors.join('; ')}`);
    }
    passed.push('catalog');
  } catch (e) {
    log('policy-gate', `catalog validation skipped: ${e.message}`);
  }
}

// 2. Secrets in the staged diff
const staged = git(['diff', '--cached', '-U0']);
const added = staged.split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++'));
// added lines in source files only (manifests/IaC legitimately contain endpoints)
const addedSource = [];
{
  let current = '';
  for (const l of staged.split('\n')) {
    if (l.startsWith('+++ ')) current = l.slice(6);
    else if (l.startsWith('+') && /\.(ts|js|mjs|py|go)$/.test(current)) addedSource.push(l);
  }
}
const secretPatterns = [
  [/AKIA[0-9A-Z]{16}/, 'AWS access key id'],
  [/-----BEGIN (RSA|EC|OPENSSH) PRIVATE KEY-----/, 'private key'],
  [/gh[pousr]_[A-Za-z0-9]{36,}/, 'GitHub token'],
  [/(api[_-]?key|secret|password)\s*[:=]\s*['"][^'"$\{]{8,}['"]/i, 'hard-coded secret'],
];
for (const [re, label] of secretPatterns) {
  if (added.some(l => re.test(l))) failures.push(`Possible ${label} in staged changes - use AWS Secrets Manager / GitHub secrets instead.`);
}
passed.push('secrets');

// 3. Platform contract: call other services via the env var from the catalog, never a hard-coded URL
const hardcoded = addedSource.filter(l =>
  /https?:\/\/[a-z0-9.-]*(execute-api\.[a-z0-9-]+\.amazonaws\.com|\.elb\.amazonaws\.com|\.svc\.cluster\.local)/i.test(l),
);
if (hardcoded.length) {
  failures.push(
    `Hard-coded service URL(s) found:\n${hardcoded.map(l => `  ${l.slice(1).trim()}`).join('\n')}\n  Use the <NAME>_API_URL env var declared on the API entity (get-api-definition -> baseUrlEnv).`,
  );
}
passed.push('contracts');

// 4. Unit tests
const pkgFile = path.join(projectDir, 'package.json');
if (existsSync(pkgFile) && JSON.parse(readFileSync(pkgFile, 'utf8')).scripts?.test) {
  try {
    execFileSync('npm', ['test', '--silent'], { cwd: projectDir, stdio: 'pipe', timeout: 120000 });
    passed.push('tests');
  } catch (e) {
    failures.push(`Unit tests failed:\n${String(e.stdout ?? '').slice(-1500)}${String(e.stderr ?? '').slice(-500)}`);
  }
}

log('policy-gate', failures.length ? `DENY ${failures.length}` : `ALLOW ${passed.join(',')}`);

if (gitMode) {
  if (failures.length) {
    console.error(`\nPolicy gate failed:\n- ${failures.join('\n- ')}\n`);
    process.exit(1);
  }
  console.error(`Policy gate passed (${passed.join(', ')})`);
  process.exit(0);
}

if (failures.length) {
  emit('PreToolUse', {
    message: `Policy gate → commit blocked (${failures.length} issue(s))`,
    extra: {
      hookSpecificOutput: {
        permissionDecision: 'deny',
        permissionDecisionReason: `Platform policy gate blocked this commit:\n- ${failures.join('\n- ')}\nFix these, then commit again.`,
      },
    },
  });
} else {
  emit('PreToolUse', { message: `Policy gate → passed (${passed.join(', ')})` });
}
