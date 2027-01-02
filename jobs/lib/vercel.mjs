// Signs in to Vercel and gives it a finished page, the way https://vercel.com/docs/cli/oidc and
// https://vercel.com/docs/deployments describe it.

import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';

const API = 'https://api.vercel.com';
/** Vercel's own command line tool. A run on GitHub's computers signs in as that. */
const PROGRAM = 'cl_HYyOPBNtFMfHhaUn9L4QPfTZz6TP47bp';
const TRIES = 4;
const DONE = ['READY', 'ERROR', 'CANCELED'];

/** A server understood the question and said no. */
export class Refused extends Error {}

function reasonIn(text) {
  try {
    const { error, error_description: description } = JSON.parse(text);
    return description ?? error.message ?? error;
  } catch {
    return text.slice(0, 200);
  }
}

/** Asks for something and reads the answer. Tries again when the connection breaks or the server has trouble. */
async function ask(address, options, patience) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(address, { ...options, signal: AbortSignal.timeout(60_000) });
      const text = await response.text();
      if (response.ok) return text ? JSON.parse(text) : undefined;
      const hasTrouble = response.status === 429 || response.status >= 500;
      throw new (hasTrouble ? Error : Refused)(`${new URL(address).host} answered with ${response.status}: ${reasonIn(text)}`);
    } catch (error) {
      if (error instanceof Refused || attempt === TRIES) throw error;
      await pause(patience * 2 ** (attempt - 1));
    }
  }
}

/**
 * Lets GitHub vouch for the run that this is a part of, and swaps that at Vercel for a key that soon runs out. Gives a
 * function that asks Vercel for something with it, so the key itself is never written down or passed on.
 */
export async function signIn({ team, env = process.env, api = API, patience = 2000 }) {
  if (!env.ACTIONS_ID_TOKEN_REQUEST_URL) throw new Error('GitHub only vouches for a job that has the permission "id-token: write".');
  const { value } = await ask(env.ACTIONS_ID_TOKEN_REQUEST_URL, { headers: { authorization: `bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` } }, patience);
  const { access_token: key } = await ask(`${api}/login/oauth/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      client_id: PROGRAM,
      team_id_or_slug: team,
      subject_token: value,
      subject_token_type: 'urn:ietf:params:oauth:token-type:id_token',
      requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
    }),
  }, patience);
  return (path, body, headers) => {
    const address = new URL(path, api);
    address.searchParams.set('teamId', team);
    return ask(address, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${key}`, ...headers }, body }, patience);
  };
}

/**
 * Every file of a finished page under its public name, and what Vercel has to know about them: the headers from our own
 * vercel.json, and that there is nothing to build.
 *
 * The lists go there packed. Vercel keeps each page for 30 days, so there are about 240 of them, and its free plan has
 * 10 GB for all projects together. Packed, they take about 1 GB of that. As they are, it would be more than 3.
 */
export async function readPage(folder, { headers }) {
  const files = new Map();
  for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const place = path.join(entry.parentPath, entry.name);
    const name = path.relative(folder, place).replaceAll(path.sep, '/');
    const content = await readFile(place);
    files.set(name, name.startsWith('data/') ? gzipSync(content, { level: 9 }) : content);
  }
  const packed = { source: '/data/(.*)', headers: [{ key: 'Content-Encoding', value: 'gzip' }] };
  const settings = { framework: null, installCommand: '', buildCommand: '', outputDirectory: '.', headers: [...headers, packed] };
  return files.set('vercel.json', Buffer.from(JSON.stringify(settings)));
}

/** Makes these files a project's public page. */
export async function deploy(vercel, { project, name, files, patience = 3000 }) {
  const sent = [];
  for (const [file, content] of files) {
    const sha = createHash('sha1').update(content).digest('hex');
    await vercel('/v2/files', content, { 'content-type': 'application/octet-stream', 'x-vercel-digest': sha });
    sent.push({ file, sha, size: content.length });
  }
  // Without the last part it asks back when the files look like another kind of project than the one it knows.
  let state = await vercel('/v13/deployments?skipAutoDetectionConfirmation=1', JSON.stringify({ name, project, target: 'production', files: sent }), { 'content-type': 'application/json' });
  const { id } = state;
  while (!DONE.includes(state.readyState)) {
    await pause(patience);
    state = await vercel(`/v13/deployments/${id}`);
  }
  if (state.readyState !== 'READY') throw new Error(`Vercel did not put it online. ${id} is ${state.readyState}: ${state.errorMessage ?? 'no reason given'}`);
  return id;
}

/** Whether a public address has this text by now, or soon. */
export async function hasArrived(address, text, { tries = 20, patience = 3000 } = {}) {
  for (let attempt = 1; attempt <= tries; attempt++) {
    const there = await fetch(address, { cache: 'no-store', signal: AbortSignal.timeout(60_000) }).then((response) => response.text(), () => undefined);
    if (there === text) return true;
    await pause(patience);
  }
  return false;
}
