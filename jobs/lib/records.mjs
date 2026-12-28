// Reads one of conda-forge's package files without ever holding all of it in memory.
//
// The files are single JSON objects of up to half a gigabyte, which is about as long as a string can be in
// Node. Every package is a small object two levels down, so this cuts those out one at a time.

const QUOTE = 34;
const BACKSLASH = 92;
const OPEN = 123;
const CLOSE = 125;
const RECORD_DEPTH = 3;
const LONGEST_RECORD = 4 * 1024 * 1024;

/** Calls onRecord with every package in a stream of repodata.json bytes and returns how many there were. */
export async function eachRecord(stream, onRecord) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  let open = false;
  let kept = [];
  let keptBytes = 0;
  let count = 0;

  for await (const chunk of stream) {
    let from = 0;
    for (let i = 0; i < chunk.length; i++) {
      const byte = chunk[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (byte === BACKSLASH) escaped = true;
        else if (byte === QUOTE) inString = false;
        continue;
      }
      if (byte === QUOTE) {
        inString = true;
      } else if (byte === OPEN) {
        depth++;
        if (depth === RECORD_DEPTH) {
          open = true;
          from = i;
        }
      } else if (byte === CLOSE) {
        if (depth === RECORD_DEPTH) {
          kept.push(chunk.subarray(from, i + 1));
          onRecord(JSON.parse(kept.length === 1 ? kept[0].toString('utf8') : Buffer.concat(kept).toString('utf8')));
          count++;
          kept = [];
          keptBytes = 0;
          open = false;
        }
        depth--;
      }
    }
    if (open) {
      kept.push(Buffer.from(chunk.subarray(from)));
      keptBytes += chunk.length - from;
      if (keptBytes > LONGEST_RECORD) throw new Error('A package record is far longer than expected.');
    }
  }
  if (depth !== 0 || inString) throw new Error('The package file ended in the middle.');
  return count;
}
