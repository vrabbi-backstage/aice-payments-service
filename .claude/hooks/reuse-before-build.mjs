#!/usr/bin/env node
// UserPromptSubmit: before the agent starts building a new capability, ask the
// catalog whether one already exists - and put the answer in front of Claude.
import { componentRef, emit, log, mcp, readInput } from './lib/aice.mjs';

const input = await readInput();
const prompt = String(input.prompt ?? '').trim();

const looksLikeBuild =
  prompt.length > 20 &&
  !prompt.startsWith('/') &&
  !/\b(no reuse|skip reuse)\b/i.test(prompt) &&
  /\b(add|build|implement|create|write|support|send|integrate|introduce|need|want)\b/i.test(prompt);

if (!looksLikeBuild) process.exit(0);

try {
  const res = await mcp(
    'find-similar-capabilities',
    { query: prompt, excludeEntityRef: componentRef(), limit: 3 },
    { timeoutMs: 8000 },
  );
  const strong = (res.matches ?? []).filter(m => m.confidence !== 'low');
  if (!strong.length) process.exit(0);

  const lines = [
    '## Existing capabilities in the catalog that overlap with this request (from Backstage)',
    ...strong.map(
      m =>
        `- **${m.title ?? m.name}** (${m.ref}, ${m.lifecycle ?? '?'}) - ${m.description ?? ''}\n` +
        `  owner: ${m.owners.map(o => `${o.displayName}${o.slack ? ` ${o.slack}` : ''}`).join(', ')}; ` +
        `integrate via: ${m.integrateVia.join(', ')}; matched: ${m.matchedTerms.join(', ')}`,
    ),
    '',
    res.recommendation,
    'Before writing new code: tell the developer about the existing capability, and if they agree, fetch its contract with get-api-definition and integrate with it.',
  ];
  log('reuse-before-build', `matches=${strong.map(m => m.ref).join(',')}`);
  emit('UserPromptSubmit', {
    context: lines.join('\n'),
    message: `Backstage → existing capability found: ${strong
      .map(m => m.title ?? m.name)
      .join(', ')} (consider reusing instead of building)`,
  });
} catch (e) {
  log('reuse-before-build', `skipped: ${e.message}`);
  process.exit(0);
}
