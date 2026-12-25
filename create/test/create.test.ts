import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const CREATE = fileURLToPath(new URL('../create.mjs', import.meta.url));
const REPO = fileURLToPath(new URL('../..', import.meta.url));
const place = mkdtempSync(join(tmpdir(), 'create-'));
after(() => rmSync(place, { recursive: true, force: true }));

const create = (...args: string[]) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [CREATE, ...args, '--no-install'], {
    cwd: place,
    encoding: 'utf8',
  });
  return { status, said: stdout + stderr };
};
const read = (...path: string[]) => readFileSync(join(place, ...path), 'utf8');

test('every template makes a project with nothing missing and nothing extra', () => {
  for (const id of readdirSync(join(REPO, 'templates'))) {
    const { status, said } = create(`my-${id}`, '--template', id);
    assert.equal(status, 0, said);
    const files = readdirSync(join(place, `my-${id}`));
    const needed = ['.gitignore', '.dockerignore', '.env.example', '.npmrc', 'AGENTS.md', 'CLAUDE.md', 'Dockerfile'];
    for (const file of [...needed, 'README.md', 'icon.svg', 'kit', 'package.json', 'src', 'test', 'tsconfig.json'])
      assert.ok(files.includes(file), `${id} has no ${file}`);
    assert.ok(!files.includes('template.json') && !files.includes('node_modules'));
    for (const file of ['README.md', 'AGENTS.md', 'Dockerfile'])
      assert.doesNotMatch(read(`my-${id}`, file), /\{\{/, `${id}/${file} has a gap left in it`);
    assert.match(read(`my-${id}`, '.gitignore'), /^\.env$/m);
  }
});

test('the project is its own: its name, its copy of the kit, and where it came from', () => {
  create('grid', '--template', 'grid-trading');
  const project = JSON.parse(read('grid', 'package.json'));
  assert.equal(project.name, 'grid');
  assert.equal(project.dependencies['@pokter/agent-kit'], 'file:./kit');
  assert.deepEqual(project.startedFrom, { template: 'grid-trading', name: 'Grid Planner' });
  assert.ok(existsSync(join(place, 'grid', 'kit', 'src', 'cli.ts')));
  assert.ok(!existsSync(join(place, 'grid', 'kit', 'node_modules')));
});

test('files that are already there are never touched', () => {
  mkdirSync(join(place, 'busy'));
  writeFileSync(join(place, 'busy', 'notes.txt'), 'mine');
  const { status, said } = create('busy', '--template', 'starter');
  assert.equal(status, 1);
  assert.match(said, /already has files in it\. Nothing was changed/);
  assert.deepEqual(readdirSync(join(place, 'busy')), ['notes.txt']);
});

test('a mistake is explained, with what to choose from', () => {
  assert.match(create('x-agent', '--template', 'nope').said, /no template called “nope”[\s\S]*health-factor/);
  assert.match(create('My Agent', '--template', 'starter').said, /lower case/);
  assert.match(create().said, /npx github:Pokter-xyz\/agent-templates/);
  assert.ok(!existsSync(join(place, 'x-agent')));
});
