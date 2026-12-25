/**
 * Which templates to try for real, as a line for GitHub's workflow output.
 *
 *   node scripts/changed.mjs <commit>   those a change since then could affect
 *   node scripts/changed.mjs --all      every one
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Tried when the kit changes. One is small, and one does real work. */
const FOR_THE_KIT = ['health-factor', 'starter'];
const SHARED = /^(kit\/|package(-lock)?\.json$|\.github\/workflows\/|scripts\/changed\.mjs$)/;

export function affected(files, templates) {
  const own = files.map((file) => file.match(/^templates\/([^/]+)\//)?.[1]).filter((id) => templates.includes(id));
  const shared = files.some((file) => SHARED.test(file)) ? FOR_THE_KIT : [];
  return [...new Set([...own, ...shared])].sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [since = '--all'] = process.argv.slice(2);
  const templates = readdirSync('templates').filter((id) => existsSync(`templates/${id}/template.json`));
  let chosen = templates;
  /* The first push of a branch has no commit before it, and GitHub sends zeros. */
  if (/^[0-9a-f]{40}$/.test(since) && !/^0+$/.test(since)) {
    const files = execFileSync('git', ['diff', '--name-only', `${since}...HEAD`], { encoding: 'utf8' });
    chosen = affected(files.split('\n').filter(Boolean), templates);
  }
  console.log(`templates=${JSON.stringify(chosen)}`);
}
