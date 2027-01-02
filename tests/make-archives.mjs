// Small archives made by hand, for the tests of the parts that read them.

import { deflateRawSync } from 'node:zlib';

/** A zip file. Every second entry is packed, the others are stored as they are. Names are optional. */
export function makeZip(files, names = files.map((_, i) => `${i}.json`)) {
  const parts = [];
  const directory = [];
  let at = 0;
  files.forEach((content, i) => {
    const name = Buffer.from(names[i]);
    const data = Buffer.from(content);
    const packed = i % 2 ? deflateRawSync(data) : data;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(i % 2 ? 8 : 0, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(local, name, packed);
    directory.push(entry, name);
    at += 30 + name.length + packed.length;
  });
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...directory, end]);
}

/** A tar file with the given texts, by name. */
export function makeTar(files) {
  return Buffer.concat([...Object.entries(files).flatMap(([name, text]) => {
    const header = Buffer.alloc(512);
    header.write(name, 0);
    header.write(Buffer.byteLength(text).toString(8).padStart(11, '0'), 124);
    return [header, Buffer.from(text), Buffer.alloc((512 - Buffer.byteLength(text) % 512) % 512)];
  }), Buffer.alloc(1024)]);
}
