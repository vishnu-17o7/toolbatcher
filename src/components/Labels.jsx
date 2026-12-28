import { SYSTEMS } from '../core/list.js';
import { listSystems } from '../text.js';

const LIBRARY = 'Library: other programs use it, and it has no command of its own';
const PYTHON = 'Python package: you get its commands. To import it in your own code, add it to that project instead';
export const KIND_NOTES = { library: LIBRARY, python: PYTHON };
const KIND_NAMES = { library: 'Library', python: 'Python package' };

export function KindLabel({ kind }) {
  return KIND_NAMES[kind] ? <span title={KIND_NOTES[kind]} className="rounded border border-line px-1.5 py-px text-xs text-dim">{KIND_NAMES[kind]}</span> : null;
}

export function SystemsLabel({ systems }) {
  if (!systems.length || systems.length === SYSTEMS.length) return null;
  return <span className="text-xs text-warning">{listSystems(systems)} only</span>;
}

/** Three different answers. "Not checked" must never look like "nothing wrong". */
export function ProblemsLabel({ problems }) {
  if (problems === undefined) return <span className="text-xs text-dim">Not checked for vulnerabilities</span>;
  if (!problems.length) return <span className="text-xs text-dim">No known vulnerabilities</span>;
  return <span className="text-xs font-medium text-danger">{problems.length} known {problems.length === 1 ? 'vulnerability' : 'vulnerabilities'}</span>;
}
