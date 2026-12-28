// Marks feature requests as completed and names the pull request that delivers
// each one. Whether it does is a person's call, so this only runs by hand.
import { execFileSync } from 'node:child_process';
import { createFider } from './fider-shared.mjs';

const {
  FIDER_HOST,
  FIDER_API_KEY,
  GITHUB_REPOSITORY: repo,
  REQUESTS = '',
  DRY_RUN = 'true',
} = process.env;

const dryRun = DRY_RUN !== 'false';
const OPEN_STATUSES = new Set(['open', 'planned', 'started']);
const log = (...args) => console.log('[fider-complete]', ...args);

const isId = (value) =>
  Number.isSafeInteger(Number(value)) && Number(value) > 0 && String(Number(value)) === value;

const answers = new Map();
for (const entry of REQUESTS.split(',')) {
  const [post, pull, ...rest] = entry.trim().split('=');
  if (!isId(post) || !isId(pull) || rest.length > 0) {
    throw new Error(`Expected <request>=<pull request>, got "${entry}"`);
  }
  if (answers.has(post)) throw new Error(`Request #${post} is named twice`);
  // Everyone who voted gets this link, so it has to be the right kind of number.
  const args = ['pr', 'view', pull, '--repo', repo, '--json', 'state,url'];
  const { state, url } = JSON.parse(execFileSync('gh', args, { encoding: 'utf8' }));
  if (state !== 'MERGED') throw new Error(`#${pull} is not merged`);
  answers.set(post, url);
}

const fider = createFider({ host: FIDER_HOST, apiKey: FIDER_API_KEY });

// One that does not exist fails here, before the first is written.
for (const post of answers.keys()) await fider(`/api/v1/posts/${post}`);

for (const [post, text] of answers) {
  const { status, title } = await fider(`/api/v1/posts/${post}`);
  if (!OPEN_STATUSES.has(status)) {
    log(`#${post} '${title}' is ${status}, skipping`);
    continue;
  }
  if (dryRun) {
    log(`[dry-run] would complete #${post} '${title}' with ${text}`);
    continue;
  }
  await fider(`/api/v1/posts/${post}/status`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'completed', text }),
  });
  log(`completed #${post} '${title}' with ${text}`);
}
