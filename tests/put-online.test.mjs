import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buffer, text as read } from 'node:stream/consumers';
import { test } from 'node:test';

import { Refused, deploy, hasArrived, readPage, signIn } from '../jobs/lib/vercel.mjs';

const settings = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
const LIST = `{"made":1,"tools":["${'git '.repeat(200)}"]}`;

/** Stands in for GitHub, for Vercel and for the public page. It says no to anything that they would say no to. */
async function openServer(t, { states = ['QUEUED', 'BUILDING', 'READY'], allows = true, trouble = 0 } = {}) {
  const seen = { stored: new Map(), deployed: [], asked: 0, troubles: trouble };
  const answers = {
    'GET /github': (request) => (request.headers.authorization === 'bearer from-github' ? [200, { value: 'GitHub vouches' }] : [401, {}]),
    'POST /login/oauth/token': async (request) => {
      const form = Object.fromEntries(new URLSearchParams(await read(request)));
      assert.deepEqual([form.subject_token, form.team_id_or_slug], ['GitHub vouches', 'team_1']);
      return allows ? [200, { access_token: 'the-key', expires_in: 3600 }] : [400, { error: 'invalid_grant', error_description: 'No policy matches.' }];
    },
    'POST /v2/files': async (request) => {
      const content = await buffer(request);
      const sha = createHash('sha1').update(content).digest('hex');
      if (sha !== request.headers['x-vercel-digest']) return [400, { error: { message: 'Digest is not valid.' } }];
      seen.stored.set(sha, content);
      return [200, ''];
    },
    'POST /v13/deployments': async (request) => {
      const wanted = JSON.parse(await read(request));
      for (const { sha, size } of wanted.files) assert.equal(seen.stored.get(sha).length, size);
      seen.deployed.push(wanted);
      return [200, { id: 'dpl_1', readyState: states[0] }];
    },
    'GET /v13/deployments/dpl_1': () => [200, { id: 'dpl_1', readyState: states[Math.min(++seen.asked, states.length - 1)], errorMessage: 'It broke.' }],
  };
  /** The page as visitors get it, with the headers that came along with it. */
  const visit = (place) => {
    const files = seen.deployed.at(-1)?.files ?? [];
    const content = (name) => seen.stored.get(files.find(({ file }) => file === name)?.sha);
    const { headers } = JSON.parse(content('vercel.json') ?? '{"headers":[]}');
    const those = headers.filter(({ source }) => new RegExp(`^${source}$`).test(place)).flatMap((rule) => rule.headers);
    return [content(place.slice(1)) ? 200 : 404, content(place.slice(1)) ?? '', Object.fromEntries(those.map(({ key, value }) => [key, value]))];
  };
  const server = createServer(async (request, response) => {
    const { pathname, searchParams } = new URL(request.url, 'http://here');
    if (pathname.startsWith('/v') && (request.headers.authorization !== 'Bearer the-key' || searchParams.get('teamId') !== 'team_1')) return response.writeHead(403).end('{"error":{"message":"Not authorized"}}');
    if (seen.troubles-- > 0) return response.writeHead(503).end('<h1>Busy</h1>');
    const answer = answers[`${request.method} ${pathname}`] ?? (() => visit(pathname));
    const [status, body, headers] = await answer(request);
    return response.writeHead(status, headers).end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const api = `http://127.0.0.1:${server.address().port}`;
  const env = { ACTIONS_ID_TOKEN_REQUEST_URL: `${api}/github?api-version=2`, ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'from-github' };
  const enter = () => signIn({ team: 'team_1', env, api, patience: 1 });
  return { api, seen, enter, put: async (files) => deploy(await enter(), { project: 'prj_1', name: 'toolbatcher', files, patience: 1 }) };
}

/** A finished page as "npm run build" leaves it, only smaller. */
async function finished(t) {
  const folder = await mkdtemp(path.join(tmpdir(), 'page-'));
  t.after(() => rm(folder, { recursive: true }));
  for (const [name, content] of [['index.html', '<p>é</p>'], ['assets/index-1.js', 'run()'], ['data/popular.json', LIST]]) {
    await mkdir(path.join(folder, path.dirname(name)), { recursive: true });
    await writeFile(path.join(folder, name), content);
  }
  return readPage(folder, settings);
}

test('the page that people get from Vercel is the one that was built', async (t) => {
  const { api, seen, put } = await openServer(t);
  assert.equal(await put(await finished(t)), 'dpl_1');
  const [{ files, ...rest }] = seen.deployed;
  assert.deepEqual(rest, { name: 'toolbatcher', project: 'prj_1', target: 'production' });
  assert.deepEqual(files.map(({ file }) => file).sort(), ['assets/index-1.js', 'data/popular.json', 'index.html', 'vercel.json']);

  const get = (place) => fetch(`${api}/${place}`);
  assert.equal(await (await get('index.html')).text(), '<p>é</p>');
  assert.match((await get('index.html')).headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match((await get('assets/index-1.js')).headers.get('cache-control'), /immutable/);
  assert.equal((await get('data/popular.json')).headers.get('cache-control'), null);
  assert.equal(await hasArrived(`${api}/data/popular.json`, LIST, { tries: 1 }), true);
});

test('lists are stored packed, and Vercel is told to build nothing', async (t) => {
  const files = await finished(t);
  assert.ok(files.get('data/popular.json').length < LIST.length / 4);
  const { headers, ...build } = JSON.parse(files.get('vercel.json'));
  assert.deepEqual(build, { framework: null, installCommand: '', buildCommand: '', outputDirectory: '.' });
  assert.deepEqual(headers.slice(0, -1), settings.headers);
  assert.equal(settings.git.deploymentEnabled, false);
});

test('a server that is busy for a moment is asked again', async (t) => {
  const { seen, put } = await openServer(t, { trouble: 3 });
  await put(await finished(t));
  assert.equal(seen.deployed.length, 1);
});

test('a page that Vercel could not put online is an error, with the reason', async (t) => {
  for (const state of ['ERROR', 'CANCELED']) {
    const { put } = await openServer(t, { states: ['BUILDING', state] });
    await assert.rejects(put(await finished(t)), new RegExp(`dpl_1 is ${state}: It broke`));
  }
});

test('a run that nobody has allowed is told so, and one that GitHub does not vouch for too', async (t) => {
  const { enter } = await openServer(t, { allows: false });
  await assert.rejects(enter(), (error) => error instanceof Refused && /400: No policy matches/.test(error.message));
  await assert.rejects(signIn({ team: 'team_1', env: {} }), /id-token: write/);
});

test('an old list at the public address is noticed', async (t) => {
  const { api, put } = await openServer(t);
  await put(await finished(t));
  assert.equal(await hasArrived(`${api}/data/popular.json`, 'a newer list', { tries: 3, patience: 1 }), false);
});
