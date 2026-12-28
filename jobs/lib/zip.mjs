// Reads the files inside a zip archive that is already in memory. Only what the vulnerability data needs:
// stored or deflated entries, sizes below 4 GB, no encryption.

import { inflateRawSync } from 'node:zlib';

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const LOCAL = 0x04034b50;
const LARGEST_FILE = 64 * 1024 * 1024;

function findEnd(zip) {
  const lowest = Math.max(0, zip.length - 22 - 0xffff);
  for (let at = zip.length - 22; at >= lowest; at--) if (zip.readUInt32LE(at) === END) return at;
  throw new Error('This is not a complete zip file.');
}

/** Where the list of entries starts and how many there are; big archives keep that in a second record. */
function directory(zip) {
  const end = findEnd(zip);
  let count = zip.readUInt16LE(end + 10);
  let start = zip.readUInt32LE(end + 16);
  if (count === 0xffff || start === 0xffffffff) {
    const locator = end - 20;
    if (zip.readUInt32LE(locator) !== 0x07064b50) throw new Error('This zip file is damaged.');
    const end64 = Number(zip.readBigUInt64LE(locator + 8));
    count = Number(zip.readBigUInt64LE(end64 + 32));
    start = Number(zip.readBigUInt64LE(end64 + 48));
  }
  return { count, start };
}

/** Gives the contents of every file in the archive, one after another. */
export function* filesInZip(zip) {
  const { count, start } = directory(zip);
  let at = start;
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(at) !== ENTRY) throw new Error('This zip file is damaged.');
    const method = zip.readUInt16LE(at + 10);
    const packed = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    if (size > LARGEST_FILE) throw new Error('A file in this zip is far larger than expected.');
    if (zip.readUInt32LE(local) !== LOCAL) throw new Error('This zip file is damaged.');
    const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const bytes = zip.subarray(from, from + packed);
    if (method === 0) yield bytes;
    else if (method === 8) yield inflateRawSync(bytes, { maxOutputLength: LARGEST_FILE });
    else throw new Error(`This zip uses a packing method that is not supported (${method}).`);
  }
}
