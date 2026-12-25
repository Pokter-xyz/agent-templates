#!/usr/bin/env node
/**
 * Makes a new agent from a template:
 *
 *   npx github:Pokter-xyz/agent-templates my-agent --template health-factor
 *
 * The new folder holds everything the agent needs, including the kit, so it
 * keeps working whatever happens here. Plain JavaScript, because Node does
 * not run TypeScript from inside node_modules.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const TEMPLATES = join(ROOT, 'templates');
const FILES = join(ROOT, 'create', 'files');
/** Kept without their dots here, because npm leaves dotfiles out of a package. */
const DOTFILES = ['gitignore', 'dockerignore', 'env.example', 'npmrc'];
/** Belongs to the collection, not to somebody's agent. */
const LEFT_OUT = new Set(['node_modules', 'data', '.env', 'template.json', 'README.md', 'package.json']);

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const stop = (message) => {
  console.error(message);
  process.exit(1);
};

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18) || (major === 23 && minor < 6))
  stop(`This needs Node 22.18 or newer, and you have ${process.versions.node}. Get it at https://nodejs.org`);

const templates = readdirSync(TEMPLATES)
  .filter((id) => existsSync(join(TEMPLATES, id, 'template.json')))
  .map((id) => ({ id, ...json(join(TEMPLATES, id, 'template.json')) }))
  .sort((a, b) => Number(b.id === 'starter') - Number(a.id === 'starter') || a.id.localeCompare(b.id));
const list = templates.map(({ id, summary }, index) => `  ${index + 1}. ${id.padEnd(14)} ${summary}`).join('\n');

const HELP = `Make an agent you can run, change and get hired with on BNB Chain.

  npx github:Pokter-xyz/agent-templates <folder> --template <name>

${list}

  --template <name>   Which one to start from. You are asked when you leave it out.
  --no-install        Copy the files and stop there.`;

let options;
try {
  options = parseArgs({
    allowPositionals: true,
    options: {
      template: { type: 'string', short: 't' },
      'no-install': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
} catch (error) {
  stop(`${error.message}\n\n${HELP}`);
}
const { values, positionals } = options;
if (values.help) {
  console.log(HELP);
  process.exit(0);
}

let [folder] = positionals;
let wanted = values.template;
if (!folder || !wanted) {
  if (!process.stdin.isTTY) stop(HELP);
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  if (!wanted) {
    console.log(`${list}\n`);
    wanted = (await ask.question('Which one? (1) ')).trim() || '1';
  }
  if (!folder) folder = (await ask.question('Folder for your agent? (my-agent) ')).trim() || 'my-agent';
  ask.close();
}
const template = templates.find(({ id }) => id === wanted) ?? templates[Number(wanted) - 1];
if (!template) stop(`There is no template called “${wanted}”. These exist:\n\n${list}`);

const target = resolve(folder);
const name = basename(target);
if (!/^[a-z0-9][a-z0-9._-]{0,60}$/.test(name))
  stop('Name the folder in lower case letters, numbers and dashes, like my-agent.');
if (existsSync(target) && readdirSync(target).length) stop(`${target} already has files in it. Nothing was changed.`);

const source = join(TEMPLATES, template.id);
mkdirSync(target, { recursive: true });
for (const entry of readdirSync(source))
  if (!LEFT_OUT.has(entry)) cpSync(join(source, entry), join(target, entry), { recursive: true });
for (const part of ['src', 'package.json'])
  cpSync(join(ROOT, 'kit', part), join(target, 'kit', part), { recursive: true });
cpSync(join(ROOT, 'LICENSE'), join(target, 'kit', 'LICENSE'));

const fill = (text) =>
  text
    .replaceAll('{{folder}}', name)
    .replaceAll('{{template}}', template.id)
    .replaceAll('{{agent}}', template.name)
    .replaceAll('{{summary}}', template.summary);
for (const file of readdirSync(FILES))
  writeFileSync(
    join(target, DOTFILES.includes(file) ? `.${file}` : file),
    fill(readFileSync(join(FILES, file), 'utf8')),
  );

const root = json(join(ROOT, 'package.json'));
const from = json(join(source, 'package.json'));
const { typescript, '@types/node': nodeTypes } = root.devDependencies;
writeFileSync(
  join(target, 'package.json'),
  `${JSON.stringify(
    {
      name,
      version: '1.0.0',
      private: true,
      type: 'module',
      engines: from.engines,
      scripts: { ...from.scripts, typecheck: 'tsc --noEmit' },
      dependencies: { ...from.dependencies, '@pokter/agent-kit': 'file:./kit' },
      devDependencies: { ...from.devDependencies, '@types/node': nodeTypes, typescript },
      /* The kit asks for a name of your own before it registers this agent. */
      startedFrom: { template: template.id, name: template.name },
    },
    null,
    2,
  )}\n`,
);

const here = relative(process.cwd(), target) || '.';
console.log(`Made ${here} from ${template.id}.`);
let installed = false;
if (!values['no-install']) {
  console.log('Installing what it needs…');
  const result = spawnSync('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], {
    cwd: target,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  installed = result.status === 0;
  if (!installed) console.log('That did not finish. Run npm install in the folder to try again.');
}
console.log(`
Next:

  ${[here === '.' ? null : `cd ${here}`, installed ? null : 'npm install', 'npm run ask'].filter(Boolean).join('\n  ')}

That does the work once and prints the answer. It is free and needs no wallet.
README.md has the rest, and AGENTS.md tells an AI assistant how to help you.`);
