// Reads homebrew-cask, where Homebrew keeps its list of Mac apps. mise installs them from there without Homebrew.
//
// Each app is a short Ruby program, which nobody runs here. All of them are written in the same strict form, so
// their lines can be read as they stand: two spaces for each level, and one statement for each fact.

import { STORES, isToolId } from '../../src/core/names.js';

const ADDRESS = 'https://github.com/Homebrew/homebrew-cask.git';
const FOLDER = 'Casks';
/** "Casks/v/visual-studio-code.rb". Fonts are in a folder of their own. */
const PLACE = /^Casks\/[a-z0-9]\/([^/]+)\.rb$/;

/** What mise can put on a Mac. An app with any other part is left out, because mise stops there. */
const APPS = new Set(['app', 'suite', 'input_method', 'pkg', 'installer', 'artifact', 'font']);
const COMMANDS = new Set(['binary', 'command_wrapper']);
const IMPOSSIBLE = new Set([
  'service', 'qlplugin', 'screen_saver', 'keyboard_layout', 'prefpane', 'dictionary', 'vst_plugin', 'vst3_plugin', 'colorpicker', 'audio_unit_plugin', 'mdimporter', 'internet_plugin', 'stage_only',
  'preflight', 'postflight', 'uninstall_preflight', 'uninstall_postflight',
  // Steps before or after the installation. mise knows the others, such as "symlink" and "run".
  'mkdir_p', 'touch', 'write_file', 'inreplace', 'move_contents',
]);

const CHIPS = ['arm64', 'x64'];
/** The blocks that count for somebody with a new macOS. The others are for Linux or for old versions. */
const BLOCK = /^(?:on_(?:(macos|arm|intel)|\w+ :or_newer)|(?:pre|post)flight_steps) do$/;
const OPENS = / do(?: \|[^|]*\|)?$/;
const HEREDOC = /<<~([A-Z]+)/;

/** Every statement that counts on a Mac: its name, its text and the chips it is for. */
export function* statementsOf(text) {
  const lines = text.split('\n');
  let blocks = [CHIPS];
  let last;
  for (let at = 1; at < lines.length; at++) {
    const line = lines[at];
    const depth = line.search(/\S/);
    if (depth < 0 || line[depth] === '#') continue;
    const words = line.slice(depth);
    const base = blocks.length * 2;
    if (depth < base) {
      if (last) yield last;
      last = undefined;
      blocks = blocks.slice(0, depth / 2);
      continue;
    }
    if (depth > base || !/^\w/.test(words)) {
      if (last) last.text += ` ${words}`;
    } else {
      if (last) yield last;
      last = undefined;
      const block = BLOCK.exec(words);
      if (block) {
        const chips = { arm: ['arm64'], intel: ['x64'] }[block[1]] ?? CHIPS;
        blocks = [...blocks, blocks.at(-1).filter((chip) => chips.includes(chip))];
        continue;
      }
      last = { name: /^\w*!?/.exec(words)[0], text: words, chips: blocks.at(-1) };
    }
    // Whatever is inside another block or a longer text is no statement of the app. The block itself is one.
    const end = HEREDOC.exec(words)?.[1] ?? (OPENS.test(words) ? 'end' : undefined);
    if (end) {
      while (++at < lines.length && !(lines[at].trim() === end && (end !== 'end' || lines[at].search(/\S/) === depth)));
    }
  }
}

const stringIn = (text) => /"((?:[^"\\]|\\.)*)"/.exec(text)?.[1].replace(/\\(.)/g, '$1');

/** The commit behind some versions, as in "4.0.1-53be01da". Nobody needs it to know what they get. */
const COMMIT = /-(?=\d*[a-f])[0-9a-f]{7,40}$/;

/** Whether nobody looks after an app any more. For some it is already written down from which day that will be so. */
function isOver(name, said, today) {
  if (name === 'disable!') return true;
  return name === 'deprecate!' && !(stringIn(/date:.*/.exec(said)?.[0] ?? '') > today);
}

/** One app as it is on a Mac, or nothing when mise cannot install it or nobody looks after it any more. */
export function describeCask(token, text, now = Date.now()) {
  const id = STORES.macos + token;
  if (!isToolId(id)) return undefined;
  const facts = { names: [], sites: [], versions: {} };
  let chips = [...CHIPS];
  let hasApp = false;
  let hasCommand = false;
  let isPackage = false;
  let canRemovePackage = false;
  const today = new Date(now).toISOString().slice(0, 10);
  for (const { name, text: said, chips: its } of statementsOf(text)) {
    // It can also be over, or impossible for mise, for one kind of chip alone.
    if (isOver(name, said, today) || IMPOSSIBLE.has(name)) chips = chips.filter((chip) => !its.includes(chip));
    if (APPS.has(name)) hasApp = true;
    if (COMMANDS.has(name)) hasCommand = true;
    if (name === 'pkg') isPackage = true;
    if (name === 'installer' && said.includes('manual:')) return undefined;
    if (name === 'uninstall' && said.includes('pkgutil:')) canRemovePackage = true;
    if (name === 'name') facts.names.push(stringIn(said));
    if (name === 'desc') facts.about = stringIn(said);
    if (name === 'homepage' || name === 'url') facts.sites.push(stringIn(said));
    if (name === 'version') for (const chip of its) facts.versions[chip] ??= stringIn(said)?.split(',')[0].replace(COMMIT, '');
    if (name === 'depends_on') {
      const made = [...said.matchAll(/arch:.*?(\[[^\]]*\]|:\w+)/g)].map(([, which]) => which).join();
      if (made) chips = chips.filter((chip) => !its.includes(chip) || made.includes({ arm64: ':arm64', x64: ':x86_64' }[chip]));
      // mise has no Homebrew formulae for Intel Macs.
      if (said.includes('formula:')) chips = chips.filter((chip) => chip !== 'x64' || !its.includes(chip));
    }
  }
  if (!(hasApp || hasCommand) || !chips.length || (isPackage && !canRemovePackage)) return undefined;
  const names = facts.names.filter((one) => one && !one.includes('#{'));
  return {
    id,
    name: names[0] ?? token,
    names: [...names, token.replaceAll('-', ' ')],
    about: facts.about ?? '',
    version: facts.versions[chips[0]],
    on: Object.fromEntries(chips.map((chip) => [`macos-${chip}`, { id, version: facts.versions[chip] }])),
    words: [],
    sites: facts.sites,
    isPortable: !hasApp,
  };
}

/** Every Mac app that mise can install. */
export async function readCasks(open) {
  const repository = await open(ADDRESS);
  const files = new Map();
  await repository.list(FOLDER, (file, path) => {
    const token = PLACE.exec(path)?.[1];
    if (token) files.set(file, token);
  });
  const texts = await repository.read([...files.keys()]);
  return [...files].map(([file, token]) => describeCask(token, texts.get(file))).filter(Boolean);
}
