// Small pieces of wording that several parts of the page share.

import { DAY, SYSTEMS, computersOf } from './core/list.js';

export const SYSTEM_NAMES = { linux: 'Linux', macos: 'macOS', windows: 'Windows' };
/** The usual kind of computer goes by the name of its system. */
export const COMPUTER_NAMES = { 'linux-x64': 'Linux', 'linux-arm64': 'Linux on ARM', 'macos-arm64': 'macOS', 'macos-x64': 'Intel Macs', 'windows-x64': 'Windows' };
export const CHIP_NAMES = {
  linux: { x64: 'Intel or AMD', arm64: 'ARM' },
  macos: { arm64: 'Apple silicon', x64: 'Intel' },
  windows: { x64: 'Intel or AMD', arm64: 'ARM' },
};
/** Where the apps for each system come from. */
export const STORE_NAMES = { windows: 'winget', macos: 'Homebrew’s list of Mac apps', linux: 'Flathub' };
export const REPOSITORY = 'https://github.com/vishnu-17o7/toolbatcher';

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const calendar = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const STEPS = [[365 * DAY, 'year'], [30 * DAY, 'month'], [7 * DAY, 'week'], [DAY, 'day'], [DAY / 24, 'hour'], [DAY / 1440, 'minute']];

/** "3 weeks ago" for a moment in milliseconds. */
export function ago(moment, now) {
  const past = Math.max(0, now - moment);
  const [size, unit] = STEPS.find(([length]) => past >= length) ?? [DAY / 1440, 'minute'];
  return relative.format(-Math.floor(past / size), unit);
}

/** The same for a date that has no time of day, so it never says "5 hours ago". */
export const daysAgo = (day, now) => ago(Math.min(day * DAY, now), now).replace(/^.*(hour|minute).*$/, 'today');

/** "December 31", which stays on one line. */
export const dateOf = (day) => calendar.format(day * DAY).replace(' ', '\u00a0');

export const count = (number, one, many = `${one}s`) => `${number.toLocaleString('en')} ${number === 1 ? one : many}`;

/** conda-forge writes tmux 3.8a as "3.8a_", so that it sorts after 3.8. Commands need that, people do not. */
export const versionText = (version) => version.replace(/_$/, '');

/** Some apps count every build, as in "159.0.8154.113". The first numbers are what people know. */
export const shortVersion = (version) => versionText(version).replace(/^(\d+(?:\.\d+){2})\.\d[\d.]*$/, '$1');

export const problemsText = (problems) => count(problems.length, 'known vulnerability', 'known vulnerabilities');

export const listed = (names) => new Intl.ListFormat('en').format(names);

/** What a tool or a kit is, to stand behind its name. "Go compiler and tools" says the name itself, so only the rest is left. */
export function afterName({ name, about }, between = ' ') {
  const rest = about.startsWith(name) ? about.slice(name.length) : undefined;
  return rest === undefined || /^[\p{L}\p{N}]/u.test(rest) ? between + about : rest;
}

/** What to call a setup that nobody gave a name: "Git, Node.js, and 2 more". */
export function titleOf({ name, tools }, known) {
  if (name) return name;
  const names = tools.map(({ id }) => known.get(id)?.name ?? id);
  return listed(names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names);
}

/** "Linux and macOS" for a tool that some people can't have, and nothing for one that is made for every system. */
export function limitedTo(on) {
  const places = SYSTEMS.map((system) => computersOf([system]).find((computer) => on[computer])).filter(Boolean);
  const isEverywhere = SYSTEMS.every((system) => on[computersOf([system])[0]]);
  return isEverywhere || !places.length ? undefined : listed(places.map((computer) => COMPUTER_NAMES[computer]));
}

/** "62 MB", or "1.2 GB" */
export const sizeText = (megabytes) => (megabytes >= 1000 ? `${(megabytes / 1000).toFixed(1)} GB` : `${megabytes >= 10 ? Math.round(megabytes) : Math.max(0.1, megabytes).toFixed(1)} MB`);

/** The system this browser runs on, as a first guess for whose commands to show. */
export function guessSystem({ userAgentData, platform = '', userAgent = '' } = {}) {
  const text = `${userAgentData?.platform ?? ''} ${platform} ${userAgent}`;
  if (/win/i.test(text)) return 'windows';
  if (/mac|iphone|ipad/i.test(text)) return 'macos';
  return /linux|x11|cros/i.test(text) && !/android/i.test(text) ? 'linux' : 'windows';
}

/** Its chip, where the browser tells. Otherwise nothing. */
export async function guessChip({ userAgentData } = {}) {
  try {
    const { architecture } = await userAgentData.getHighEntropyValues(['architecture']);
    return { arm: 'arm64', x86: 'x64' }[architecture];
  } catch {
    return undefined;
  }
}
