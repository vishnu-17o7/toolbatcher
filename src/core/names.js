// What may appear in a command.
//
// Everything the page puts into a command goes through these checks, wherever it came from: the package
// list, a shared link or an imported setup. The allowed characters mean nothing special to any shell, so
// there is nothing to quote and nothing to get wrong.

const CONDA = /^[a-z0-9_][a-z0-9_.-]{0,99}$/;
const MISE = /^[a-z0-9][a-z0-9_.-]{0,99}$/;
/** Tools that mise has no short name for are named by their place on GitHub, such as "aqua:FiloSottile/yubikey-agent". */
const AQUA = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}(?:\/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}){1,5}$/;
const VERSION = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,49}$/;
/** "Microsoft.VisualStudioCode", "visual-studio-code" and "com.visualstudio.code". */
const WINGET = /^[A-Za-z0-9][A-Za-z0-9+_-]{0,31}(?:\.[A-Za-z0-9+_-]{1,32}){1,7}$/;
const CASK = /^[a-z0-9][a-z0-9+_-]{0,99}$/;
const FLATPAK = /^[A-Za-z_][A-Za-z0-9_-]{0,99}(?:\.[A-Za-z0-9_-]{1,100}){1,7}$/;

export const CONDA_FORGE = 'conda:';
export const RELEASES = 'aqua:';

/**
 * Where apps come from on each system: winget, Homebrew's list of Mac apps, and Flathub. mise only passes the name
 * on, so there is no choice of versions, no wait for new ones and no vulnerability data.
 */
export const STORES = { windows: 'winget:', macos: 'brew-cask:', linux: 'flatpak-user:' };

const PATTERNS = [[CONDA_FORGE, CONDA], [RELEASES, AQUA], [STORES.windows, WINGET], [STORES.macos, CASK], [STORES.linux, FLATPAK]];

/** What conda-forge calls one of mise's own tools or an app, if it has it. */
export const twinName = ({ conda, same = [] }) => conda ?? same.find((name) => !name.includes(':'));

export const isFromStore = (id = '') => Object.values(STORES).some((prefix) => id.startsWith(prefix));

export function isToolId(id) {
  if (typeof id !== 'string') return false;
  const [prefix, pattern] = PATTERNS.find(([start]) => id.startsWith(start)) ?? ['', MISE];
  return pattern.test(id.slice(prefix.length));
}

export const isVersion = (version) => typeof version === 'string' && VERSION.test(version);

/** Reads "conda:git@2.56" or "node". Gives nothing when any part of it is not allowed. */
export function readTool(text) {
  if (typeof text !== 'string') return undefined;
  const at = text.indexOf('@');
  const id = at < 0 ? text : text.slice(0, at);
  const version = at < 0 ? undefined : text.slice(at + 1);
  if (!isToolId(id)) return undefined;
  if (version !== undefined && (!isVersion(version) || isFromStore(id))) return undefined;
  return version === undefined || version === 'latest' ? { id } : { id, version };
}

/** The opposite of readTool. Throws rather than letting something unchecked through. */
export function writeTool({ id, version }) {
  if (!isToolId(id)) throw new Error('This is not a tool name.');
  if (version === undefined) return id;
  if (!isVersion(version) || isFromStore(id)) throw new Error('This is not a version.');
  return `${id}@${version}`;
}

// Control characters, and the invisible ones that can reorder or hide text.
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu;

/** Text written by someone else, made safe to show: one line, nothing invisible, limited length. */
export function plainText(text, longest) {
  const clean = String(text ?? '').normalize('NFC').replace(UNSEEN, ' ').replace(/\s+/g, ' ').trim();
  const letters = [...clean];
  if (letters.length <= longest) return clean;
  const cut = letters.slice(0, longest - 1).join('');
  const space = cut.lastIndexOf(' ');
  return `${(space > longest * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '')}…`;
}
