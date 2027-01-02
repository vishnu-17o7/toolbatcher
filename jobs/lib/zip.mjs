// Reads the files inside a zip archive. Only what the public data needs: stored or deflated entries, sizes below
// 4 GB, no encryption.

import { inflateRawSync } from 'node:zlib';

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const LOCAL = 0x04034b50;
const LARGEST_FILE = 64 * 1024 * 1024;
const IN_EXTRA = 0xffffffff;

function findEnd(zip) {
  const lowest = Math.max(0, zip.length - 22 - 0xffff);
  for (let at = zip.length - 22; at >= lowest; at--) if (zip.readUInt32LE(at) === END) return at;
  throw new Error('This is not a complete zip file.');
}

/** Where the list of entries starts and how many there are; big archives keep that in a second record. */
function directory(zip, skipped) {
  const end = findEnd(zip);
  let count = zip.readUInt16LE(end + 10);
  let start = zip.readUInt32LE(end + 16);
  if (count === 0xffff || start === IN_EXTRA) {
    const locator = end - 20;
    if (zip.readUInt32LE(locator) !== 0x07064b50) throw new Error('This zip file is damaged.');
    const end64 = Number(zip.readBigUInt64LE(locator + 8)) - skipped;
    count = Number(zip.readBigUInt64LE(end64 + 32));
    start = Number(zip.readBigUInt64LE(end64 + 48));
  }
  return { count, start: start - skipped };
}

/** Numbers that are too large for their place in the entry are in a block behind it, in this order. */
function readLarge(entry, extra) {
  for (let at = 0; at + 4 <= extra.length; at += 4 + extra.readUInt16LE(at + 2)) {
    if (extra.readUInt16LE(at) !== 1) continue;
    let from = at + 4;
    for (const key of ['size', 'packed', 'offset']) {
      if (entry[key] !== IN_EXTRA) continue;
      entry[key] = Number(extra.readBigUInt64LE(from));
      from += 8;
    }
  }
  return entry;
}

/**
 * All entries of an archive, as { name, offset, read }. Of a large file the end is enough to list them: "skipped"
 * says how many bytes of it are missing in front. An entry whose offset is before those can't be read.
 */
export function* entriesInZip(zip, skipped = 0) {
  const { count, start } = directory(zip, skipped);
  let at = start;
  for (let i = 0; i < count; i++) {
    if (at < 0 || zip.readUInt32LE(at) !== ENTRY) throw new Error('This zip file is damaged.');
    const nameEnd = at + 46 + zip.readUInt16LE(at + 28);
    const extraEnd = nameEnd + zip.readUInt16LE(at + 30);
    const method = zip.readUInt16LE(at + 10);
    const { packed, size, offset } = readLarge({ packed: zip.readUInt32LE(at + 20), size: zip.readUInt32LE(at + 24), offset: zip.readUInt32LE(at + 42) }, zip.subarray(nameEnd, extraEnd));
    yield { name: zip.toString('utf8', at + 46, nameEnd), offset, read: () => contents(zip, offset - skipped, { method, packed, size }) };
    at = extraEnd + zip.readUInt16LE(at + 32);
  }
}

function contents(zip, local, { method, packed, size }) {
  if (size > LARGEST_FILE) throw new Error('A file in this zip is far larger than expected.');
  if (zip.readUInt32LE(local) !== LOCAL) throw new Error('This zip file is damaged.');
  const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const bytes = zip.subarray(from, from + packed);
  if (method === 0) return bytes;
  if (method === 8) return inflateRawSync(bytes, { maxOutputLength: LARGEST_FILE });
  throw new Error(`This zip uses a packing method that is not supported (${method}).`);
}

/** Gives the contents of every file in an archive that is in memory as a whole. */
export function* filesInZip(zip) {
  for (const entry of entriesInZip(zip)) yield entry.read();
}
