import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { problemsWith, table, templateFolders, withTables } from '../templates.ts';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const made: string[] = [];
after(() => {
  for (const folder of made) rmSync(folder, { recursive: true, force: true });
});

/** A repository holding one copy of the starter, with some of its files changed. */
function repoWith(changes: Record<string, (text: string) => string> = {}): string {
  const repo = mkdtempSync(join(tmpdir(), 'templates-'));
  made.push(repo);
  const folder = join(repo, 'templates', 'starter');
  cpSync(join(REPO, 'templates', 'starter'), folder, {
    recursive: true,
    filter: (file) => !file.includes('node_modules'),
  });
  symlinkSync(join(REPO, 'node_modules'), join(repo, 'node_modules'));
  for (const [file, change] of Object.entries(changes)) {
    const before = readFileSync(join(folder, file), 'utf8');
    const text = change(before);
    assert.notEqual(text, before, `the change to ${file} did nothing`);
    writeFileSync(join(folder, file), text);
  }
  return repo;
}
const problems = async (changes: Parameters<typeof repoWith>[0]) =>
  (await problemsWith('starter', repoWith(changes))).join('\n');
const add = (line: string) => (text: string) => `${text}\n${line}\n`;

test('every template here follows the rules', async () => {
  for (const id of templateFolders()) assert.deepEqual(await problemsWith(id), [], id);
});

test('an untouched copy is fine', async () => {
  assert.equal(await problems({}), '');
});

test('a template cannot sign, send, start programs, use files or run what it is given', async () => {
  const lines: [string, RegExp][] = [
    ['export const key = () => process.env.AGENT_PRIVATE_KEY;', /touches a wallet key/],
    ['export const send = (w: { writeContract(): void }) => w.writeContract();', /signs or sends/],
    ["export const go = async () => (await import('node:os')).cpus();", /runs code it is given/],
    ["export const disk = 'node:fs';", /uses files/],
    ["export const run = 'child_process';", /starts other programs/],
  ];
  for (const [line, expected] of lines) assert.match(await problems({ 'src/agent.ts': add(line) }), expected);
});

test('everything it talks to is listed, and nothing else is', async () => {
  const stranger = '0x1234567890123456789012345678901234567890';
  assert.match(await problems({ 'src/agent.ts': add(`export const other = '${stranger}';`) }), /uses 0x1234.*List it/);
  assert.match(
    await problems({ 'src/agent.ts': add("export const api = 'https://api.example.com/v1';") }),
    /api\.example\.com/,
  );
  assert.match(
    await problems({ 'src/agent.ts': add('export const key = process.env.PRICE_API_KEY;') }),
    /PRICE_API_KEY/,
  );
  const extra = (text: string) => text.replace('"contracts": {', `"contracts": { "Extra": "${stranger}",`);
  assert.match(await problems({ 'template.json': extra }), /lists Extra, and nothing in src uses it/);
});

test('a secret is found wherever it is', async () => {
  const key = `0x${'ab12'.repeat(16)}`;
  assert.match(await problems({ 'README.md': add(key) }), /README\.md holds something that looks like a key/);
  assert.match(await problems({ 'test/agent.test.ts': add(`// sk-ant-${'a1'.repeat(20)}`) }), /looks like a key/);
});

test('what it says matches the agent, and its packages are pinned and quiet', async () => {
  assert.match(
    await problems({ 'template.json': (text) => text.replace('"0.05"', '"0.01"') }),
    /price is “0\.05”.*“0\.01”/,
  );
  assert.match(await problems({ 'package.json': (text) => text.replace('"2.56.1"', '"^2.56.1"') }), /Pin viem/);
  const hook = (text: string) => text.replace('"scripts": {', '"scripts": { "postinstall": "node x.js",');
  assert.match(await problems({ 'package.json': hook }), /postinstall.*would run by itself/);
  assert.match(
    await problems({ 'README.md': (text) => text.replace('## What it does not do', '## Notes') }),
    /does not do/,
  );
});

test('an agent that does not load says why', async () => {
  const vague = (text: string) => text.replace(/examples: \[.*\]/, "examples: ['What does 0x… hold?']");
  assert.match(await problems({ 'src/agent.ts': vague }), /does not load:.*gap a buyer must fill in/s);
});

test('the table is written between its marks, and credits who wrote each one', () => {
  const repo = repoWith({
    'template.json': (text) => text.replace('"pokter"', '"community"').replace('"Pokter-xyz"', '"ada"'),
  });
  assert.match(
    table('community', repo),
    /\*\*\[starter\]\(templates\/starter\)\*\*.*\[ada\]\(https:\/\/github\.com\/ada\)/,
  );
  assert.match(table('pokter', repo), /None yet/);
  const readme = readFileSync(join(REPO, 'README.md'), 'utf8');
  assert.equal(withTables(readme), readme);
  assert.throws(() => withTables('# No marks'), /lost the marks/);
});
