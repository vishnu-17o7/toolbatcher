// Compares conda version numbers the way conda does, so "newest" here means the same as it does for the
// installer. The rules are written out in conda's own documentation of VersionOrder.

const PIECES = /\d+|\*|[^\d*]+/g;

function readPart(part) {
  const pieces = part.match(PIECES) ?? [];
  // A part always starts with a number: "rc1" is read as 0, "rc", 1.
  if (pieces.length && !/^\d/.test(pieces[0])) pieces.unshift('0');
  return pieces.map((piece) => {
    if (/^\d+$/.test(piece)) return { rank: 1, value: BigInt(piece) };
    if (piece === 'post') return { rank: 2, value: 0n };
    if (piece === 'dev') return { rank: -1, value: 0n };
    return { rank: 0, value: piece };
  });
}

const cache = new Map();

function read(version) {
  let known = cache.get(version);
  if (known) return known;
  let text = version.trim().toLowerCase();
  let epoch = '0';
  let local = '';
  const bang = text.indexOf('!');
  if (bang > 0) [epoch, text] = [text.slice(0, bang), text.slice(bang + 1)];
  const plus = text.indexOf('+');
  if (plus >= 0) [text, local] = [text.slice(0, plus), text.slice(plus + 1)];
  // A trailing underscore belongs to the last part (openssl's 1.0.1_), every other one separates parts.
  const trailing = /_$/.test(text);
  const split = (value) => (value ? value.replace(/[_-]/g, '.').split('.').map(readPart) : []);
  const main = split(trailing ? text.slice(0, -1) : text);
  if (trailing && main.length) main[main.length - 1].push({ rank: 0, value: '_' });
  known = { epoch: BigInt(/^\d+$/.test(epoch) ? epoch : 0), main, local: split(local) };
  cache.set(version, known);
  return known;
}

const FILL = { rank: 1, value: 0n };

function comparePiece(a = FILL, b = FILL) {
  if (a.rank !== b.rank) return a.rank < b.rank ? -1 : 1;
  if (a.value === b.value) return 0;
  return a.value < b.value ? -1 : 1;
}

function compareParts(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const left = a[i] ?? [];
    const right = b[i] ?? [];
    for (let j = 0; j < Math.max(left.length, right.length, 1); j++) {
      const order = comparePiece(left[j], right[j]);
      if (order) return order;
    }
  }
  return 0;
}

/** Negative when a is older than b, positive when it is newer, 0 when they are the same version. */
export function compareVersions(a, b) {
  if (a === b) return 0;
  const left = read(a);
  const right = read(b);
  if (left.epoch !== right.epoch) return left.epoch < right.epoch ? -1 : 1;
  return compareParts(left.main, right.main) || compareParts(left.local, right.local);
}

const isFill = (piece) => piece.rank === FILL.rank && piece.value === FILL.value;
const isEmpty = (part) => part === '';

function trimEnd(list, isNothing) {
  const last = list.findLastIndex((one) => !isNothing(one));
  return list.slice(0, last + 1);
}

/** One text for all ways to write the same version: 1, 1.0 and 1.00.0 have the same one. */
export function keyOf(version) {
  const { epoch, main, local } = read(version);
  const text = (parts) => trimEnd(parts.map((part) => trimEnd(part, isFill).map(({ rank, value }) => `${rank}:${value}`).join(' ')), isEmpty).join('.');
  return `${epoch}!${text(main)}+${text(local)}`;
}

/** Test releases such as 3.15.0rc1, 2.0b3 or 1.0.dev4. A lone letter counts only before a number: 2024a is final. */
export function isTestRelease(version) {
  return /(^|[^a-z])((a|b)\d|(rc|alpha|beta|pre|preview|dev|nightly|snapshot|canary)([^a-z]|$))/i.test(version);
}

/** "3.1" is the start of 3.1.4 and of 3.1a, but not of 3.12. */
function startsWithParts(version, prefix) {
  if (!version.startsWith(prefix)) return false;
  const [last, next = ''] = [prefix.at(-1), version[prefix.length]];
  return !(/\d/.test(last) && /\d/.test(next)) && !(/[a-z]/i.test(last) && /[a-z]/i.test(next));
}

function readCondition(condition) {
  const [, operator, wanted] = /^(>=|<=|==|!=|~=|>|<|=)?(.*)$/.exec(condition.trim());
  const bare = wanted.replace(/\.?\*$/, '');
  const open = bare !== wanted;
  if (!bare) return () => true;
  const order = (version) => compareVersions(version, bare);
  switch (operator) {
    case '>=': return (version) => order(version) >= 0;
    case '<=': return (version) => order(version) <= 0;
    case '>': return (version) => order(version) > 0;
    case '<': return (version) => order(version) < 0;
    case '!=': return (version) => (open ? !startsWithParts(version, bare) : order(version) !== 0);
    case '~=': {
      const start = bare.split('.').slice(0, -1).join('.');
      return (version) => order(version) >= 0 && startsWithParts(version, start);
    }
    case '=': return (version) => startsWithParts(version, bare) || order(version) === 0;
    default: return (version) => (open ? startsWithParts(version, bare) : order(version) === 0);
  }
}

/** Reads a requirement such as ">=2.20.1,<2.21.0a0" or "3.12.*|3.13.*". Gives a function that checks a version. */
export function readRequirement(text) {
  const choices = text.split('|').map((choice) => choice.split(',').map(readCondition));
  return (version) => choices.some((conditions) => conditions.every((meets) => meets(version)));
}

export const satisfies = (version, requirement) => readRequirement(requirement)(version);
