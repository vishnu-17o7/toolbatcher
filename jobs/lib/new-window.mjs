// What a new terminal window knows on an ordinary computer.
//
// GitHub's machines come with hundreds of programs and settings that nobody else has. A tool that only starts because
// one of them is there must not pass a check, so the checks run everything with no more than this.

import { homedir, userInfo } from 'node:os';

export const SYSTEM = { linux: 'linux', darwin: 'macos', win32: 'windows' }[process.platform];

const ON_WINDOWS = ['SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'PATHEXT', 'OS', 'USERNAME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA',
  'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'PUBLIC', 'TEMP', 'TMP', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE'];
/** People behind a company's network have these, and without them nothing could be downloaded there. */
const FOR_THE_NETWORK = ['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy', 'SSL_CERT_FILE'];

/** The folders that every computer looks for programs in. */
export function systemFolders() {
  if (SYSTEM !== 'windows') return ['/usr/bin', '/bin', '/usr/sbin', '/sbin'];
  const root = process.env.SystemRoot;
  return [`${root}\\system32`, root, `${root}\\System32\\Wbem`, `${root}\\System32\\WindowsPowerShell\\v1.0\\`];
}

const taken = (names) => Object.fromEntries(names.map((name) => [name, process.env[name]]).filter(([, value]) => value));

/** The variables of a new window, with more folders on its Path if there are any. */
export function newWindow({ folders = [], shell = SYSTEM === 'macos' ? 'zsh' : 'bash' } = {}) {
  if (SYSTEM === 'windows') return { ...taken([...ON_WINDOWS, ...FOR_THE_NETWORK]), Path: [...systemFolders(), ...folders].join(';') };
  const { username } = userInfo();
  return { ...taken(FOR_THE_NETWORK), HOME: homedir(), USER: username, LOGNAME: username, SHELL: `/bin/${shell}`, TERM: 'xterm-256color', LANG: 'C.UTF-8', PATH: [...folders, ...systemFolders()].join(':') };
}
