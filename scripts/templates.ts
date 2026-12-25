/**
 * Checks every template against the rules in docs/review.md, and keeps the
 * table in the README in step with them.
 *
 *   npm run templates            check
 *   npm run templates -- --write check, and rewrite the table
 *
 * It finds what a computer can find. Whether a template is useful and true is
 * for a person to say.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { type AgentDefinition, CATEGORIES } from '@pokter/agent-kit';

export interface TemplateFile {
  name: string;
  category: string;
  summary: string;
  tier: 'pokter' | 'community';
  author: string;
  price: string;
  reads: string[];
  talksTo: { hosts: string[]; contracts: Record<string, string> };
  /** Settings it needs in `.env`, with what each one is for. */
  settings?: Record<string, string>;
}

const REPO = fileURLToPath(new URL('..', import.meta.url));
const FIELDS = ['name', 'category', 'summary', 'tier', 'author', 'price', 'reads', 'talksTo', 'settings'];
const SCRIPTS = ['ask', 'rehearse', 'wallet', 'start', 'check', 'register', 'test'];
const SECTIONS = ['## Try it', '## What the buyer gets', '## Make it yours', '## What it does not do'];

/** Things no template has a reason to hold. Anything here fails, whoever wrote it. */
const NEVER: [RegExp, string][] = [
  [/\b(?:AGENT_PRIVATE_KEY|privateKeyToAccount|generatePrivateKey|mnemonicToAccount)\b/, 'touches a wallet key'],
  [
    /\b(?:writeContract|sendTransaction|sendRawTransaction|signMessage|signTypedData|signTransaction)\b/,
    'signs or sends',
  ],
  [/\beval\s*\(|new\s+Function\s*\(|node:vm|\bimport\s*\(/, 'runs code it is given'],
  [/child_process|node:worker_threads|node:cluster/, 'starts other programs'],
  [/node:fs|node:net|node:dgram|node:tls/, 'uses files or raw network connections'],
];
/** A long secret: a private key, or a token in one of the usual shapes. */
const SECRET = /\b(?:sk|pk|ghp|gho|xox[abp]|AKIA)[-_A-Za-z0-9]{16,}\b|\b(?:0x)?[0-9a-f]{64}\b/i;
/** Burn addresses, and made-up ones that exist only inside a simulation. */
const NOBODY = /^0x0{30,}/;

const filesIn = (folder: string): string[] =>
  existsSync(folder)
    ? readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && !entry.parentPath.includes('node_modules'))
        .map((entry) => join(entry.parentPath, entry.name))
    : [];

export const templateFolders = (repo = REPO): string[] =>
  readdirSync(join(repo, 'templates'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => Number(b === 'starter') - Number(a === 'starter') || a.localeCompare(b));

export const readTemplate = (id: string, repo = REPO): TemplateFile =>
  JSON.parse(readFileSync(join(repo, 'templates', id, 'template.json'), 'utf8'));

/** Everything wrong with a template, in words its author can act on. */
export async function problemsWith(id: string, repo = REPO): Promise<string[]> {
  const folder = join(repo, 'templates', id);
  const wrong: string[] = [];
  const must = (ok: unknown, message: string) => {
    if (!ok) wrong.push(message);
  };

  must(/^[a-z][a-z0-9-]{2,40}$/.test(id), 'Name the folder in lower case with dashes, like health-factor.');
  const needed = [
    'template.json',
    'package.json',
    'README.md',
    'icon.svg',
    'src/agent.ts',
    'test/agent.test.ts',
    'test/live.test.ts',
  ];
  for (const file of needed) must(existsSync(join(folder, file)), `${file} is missing.`);
  if (wrong.length) return wrong;

  /* template.json */
  const template = readTemplate(id, repo);
  for (const field of FIELDS.filter((name) => name !== 'settings'))
    must(field in template, `template.json has no “${field}”.`);
  for (const field of Object.keys(template))
    must(FIELDS.includes(field), `template.json has an unknown field, “${field}”.`);
  if (wrong.length) return wrong;
  must(['pokter', 'community'].includes(template.tier), 'tier must be “pokter” or “community”.');
  must(
    (CATEGORIES as readonly string[]).includes(template.category),
    `category must be one of: ${CATEGORIES.join(', ')}.`,
  );
  must(template.summary.length >= 30 && template.summary.length <= 110, 'summary must be 30 to 110 characters.');
  must(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(template.author), 'author must be a GitHub name.');
  must(template.reads.length, 'reads must say where the answer comes from.');

  /* package.json */
  const manifest = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
  must(manifest.name === id, `The name in package.json must be “${id}”.`);
  must(manifest.license === 'MIT', 'The licence in package.json must be MIT, like the rest.');
  for (const script of SCRIPTS) must(manifest.scripts?.[script], `package.json has no “${script}” script.`);
  for (const script of Object.keys(manifest.scripts ?? {}))
    must(!/^(pre|post)|install|prepare/.test(script), `The “${script}” script would run by itself. Remove it.`);
  must(!manifest.devDependencies, 'Leave devDependencies out. The tools are the same for every template.');
  for (const [name, version] of Object.entries<string>(manifest.dependencies ?? {}))
    must(/^\d+\.\d+\.\d+$/.test(version), `Pin ${name} to one exact version.`);

  /* The agent itself. Loading it runs every check in defineAgent. */
  try {
    const { default: agent } = (await import(pathToFileURL(join(folder, 'src/agent.ts')).href)) as {
      default: AgentDefinition<unknown>;
    };
    for (const field of ['name', 'category', 'price'] as const)
      must(
        agent[field] === template[field],
        `${field} is “${agent[field]}” in agent.ts and “${template[field]}” in template.json.`,
      );
    must(!/pokter/i.test(agent.name), 'Leave Pokter out of the agent’s name. It belongs to whoever runs it.');

    /* What it talks to must be what it says it talks to. */
    const listed = new Set(Object.values(template.talksTo.contracts).map((address) => address.toLowerCase()));
    const examples = agent.skill.examples.join(' ').toLowerCase();
    const seen = new Set<string>();
    for (const file of filesIn(join(folder, 'src'))) {
      const code = readFileSync(file, 'utf8');
      const where = file.slice(folder.length + 1);
      for (const [pattern, what] of NEVER) must(!pattern.test(code), `${where} ${what}. The kit does that part.`);
      for (const [address] of code.matchAll(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g)) {
        const lower = address.toLowerCase();
        seen.add(lower);
        must(
          listed.has(lower) || examples.includes(lower) || NOBODY.test(lower),
          `${where} uses ${address}. List it in talksTo.contracts.`,
        );
      }
      for (const [, host = ''] of code.matchAll(/https?:\/\/([a-z0-9.-]+)/gi))
        must(template.talksTo.hosts.includes(host), `${where} reaches ${host}. List it in talksTo.hosts.`);
      for (const [, setting = ''] of code.matchAll(/process\.env\.?\[?['"]?([A-Z0-9_]+)/g))
        must(template.settings?.[setting], `${where} reads the setting ${setting}. Say what it is for in “settings”.`);
    }
    for (const [name, address] of Object.entries(template.talksTo.contracts))
      must(seen.has(address.toLowerCase()), `talksTo lists ${name}, and nothing in src uses it.`);
  } catch (error) {
    wrong.push(`src/agent.ts does not load: ${(error as Error).message}`);
  }

  /* Nothing secret, anywhere in the folder. Compiled contract code is long, and is checked by its own test. */
  for (const file of filesIn(folder)) {
    const text = readFileSync(file, 'utf8').replace(/0x[0-9a-f]{400,}/gi, '');
    const found = text.match(SECRET)?.[0];
    const harmless = found && /IMPLEMENTATION_SLOT/.test(text) && found.toLowerCase().startsWith('0x360894a1');
    must(
      !found || harmless,
      `${file.slice(folder.length + 1)} holds something that looks like a key: ${found?.slice(0, 10)}…`,
    );
  }

  const readme = readFileSync(join(folder, 'README.md'), 'utf8');
  for (const section of SECTIONS) must(readme.includes(`\n${section}\n`), `README.md has no “${section}” part.`);
  must(
    !/<script|<foreignObject|\bon\w+=/i.test(readFileSync(join(folder, 'icon.svg'), 'utf8')),
    'icon.svg must be a plain picture.',
  );
  return wrong;
}

const START = '<!-- templates:start, written by npm run templates -- --write -->';
const END = '<!-- templates:end -->';

export function table(tier: TemplateFile['tier'], repo = REPO): string {
  const rows = templateFolders(repo)
    .map((id) => ({ id, ...readTemplate(id, repo) }))
    .filter((template) => template.tier === tier)
    .map(({ id, summary, reads, author, price }) => {
      const link = `templates/${id}`;
      const by = tier === 'community' ? ` | [${author}](https://github.com/${author})` : '';
      return `| <a href="${link}"><img src="${link}/icon.svg" width="48" alt=""></a> | **[${id}](${link})**<br>${summary} | ${reads.join(', ')} | $${Number(price).toFixed(2)}${by} |`;
    });
  if (!rows.length) return 'None yet. [Yours could be the first.](CONTRIBUTING.md)';
  const by = tier === 'community' ? [' By |', ' --- |'] : ['', ''];
  return [
    `| ${'&nbsp;'.repeat(12)} | Template | Reads | Price |${by[0]}`,
    `| --- | --- | --- | --- |${by[1]}`,
    ...rows,
  ].join('\n');
}

export function withTables(readme: string, repo = REPO): string {
  const [before, rest = ''] = readme.split(START);
  const [, after] = rest.split(END);
  if (after === undefined) throw new Error('README.md has lost the marks around its table of templates.');
  return `${before}${START}\n\n${table('pokter', repo)}\n\n### From the community\n\n${table('community', repo)}\n\n${END}${after}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let failed = false;
  for (const id of templateFolders()) {
    const problems = await problemsWith(id);
    console.log(`${problems.length ? '✗' : '✓'} ${id}${problems.map((problem) => `\n    ${problem}`).join('')}`);
    failed ||= problems.length > 0;
  }
  const file = join(REPO, 'README.md');
  const readme = readFileSync(file, 'utf8');
  const wanted = withTables(readme);
  if (readme !== wanted && process.argv.includes('--write')) {
    writeFileSync(file, wanted);
    console.log('✓ README.md table rewritten');
  } else if (readme !== wanted) {
    console.log('✗ README.md\n    Its table is out of date. Run: npm run templates -- --write');
    failed = true;
  } else console.log('✓ README.md');
  if (failed) process.exitCode = 1;
}
