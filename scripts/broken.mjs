/**
 * Opens an issue for a template that failed its weekly check, or adds to the
 * one that is open. Run by .github/workflows/weekly.yml.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const { TEMPLATE, RUN } = process.env;
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' }).trim();

const { tier, author } = JSON.parse(readFileSync(`templates/${TEMPLATE}/template.json`, 'utf8'));
const title = `The ${TEMPLATE} template is failing its weekly check`;
const open = JSON.parse(gh('issue', 'list', '--state', 'open', '--label', 'broken', '--json', 'number,title'));
const known = open.find((issue) => issue.title === title);

if (known) gh('issue', 'comment', String(known.number), '--body', `Still failing: ${RUN}`);
else {
  const who = tier === 'community' ? `@${author}, could you take a look? ` : '';
  const body = `${who}Its live test or its rehearsal failed twice, a minute apart. What it printed: ${RUN}\n\nThe source it reads may have changed, or may be down for a while. If nobody has fixed it after 30 days, the template is taken out, as [How we decide](../blob/main/docs/review.md) says. It can always come back.`;
  gh('label', 'create', 'broken', '--color', 'D93F0B', '--description', 'A template that stopped working', '--force');
  gh('issue', 'create', '--title', title, '--label', 'broken', '--body', body);
}
