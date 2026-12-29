// Small pieces of wording that several parts of the page share.

import { DAY } from './core/list.js';

export const SYSTEM_NAMES = { linux: 'Linux', macos: 'macOS', windows: 'Windows' };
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

export const dateOf = (day) => calendar.format(day * DAY);

export const count = (number, one, many = `${one}s`) => `${number.toLocaleString('en')} ${number === 1 ? one : many}`;

/** conda-forge writes tmux 3.8a as "3.8a_", so that it sorts after 3.8. Commands need that, people do not. */
export const versionText = (version) => version.replace(/_$/, '');

export const problemsText = (problems) => count(problems.length, 'known vulnerability', 'known vulnerabilities');

/** "Linux and macOS" */
export const listSystems = (systems) => new Intl.ListFormat('en').format(systems.map((system) => SYSTEM_NAMES[system]));

/** The system this browser runs on, as a first guess for whose commands to show. */
export function guessSystem({ userAgentData, platform = '', userAgent = '' } = {}) {
  const text = `${userAgentData?.platform ?? ''} ${platform} ${userAgent}`;
  if (/win/i.test(text)) return 'windows';
  if (/mac|iphone|ipad/i.test(text)) return 'macos';
  return /linux|x11|cros/i.test(text) && !/android/i.test(text) ? 'linux' : 'windows';
}
