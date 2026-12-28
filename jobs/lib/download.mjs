// Fetches the public data files, trying again when a download breaks off.

import { setTimeout as pause } from 'node:timers/promises';
import { Readable } from 'node:stream';

const TRIES = 4;

/** Calls use(response) and starts over if the download or the reading of it fails. */
export async function download(address, use) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(address, { signal: AbortSignal.timeout(5 * 60_000) });
      if (!response.ok) throw new Error(`answered with ${response.status}`);
      return await use(response);
    } catch (error) {
      if (attempt === TRIES) throw new Error(`Could not download ${address}: ${error.message}`, { cause: error });
      console.warn(`${address} failed (${error.message}), trying again.`);
      await pause(2000 * 2 ** (attempt - 1));
    }
  }
}

export const json = (address) => download(address, (response) => response.json());
export const bytes = (address) => download(address, async (response) => Buffer.from(await response.arrayBuffer()));
export const stream = (response) => Readable.fromWeb(response.body);
