import { SYSTEMS } from '../core/list.js';
import { listSystems, problemsText } from '../text.js';
import { Alarm, Checked, Unchecked } from './icons.jsx';

const LIBRARY = 'Library: other programs use it, and it has no command of its own';
const PYTHON = 'Python package: you get its commands. To import it in your own code, add it to that project instead';
export const KIND_NOTES = { library: LIBRARY, python: PYTHON };
const KIND_NAMES = { library: 'Library', python: 'Python package' };

export const KindLabel = ({ kind }) => (KIND_NAMES[kind] ? <span title={KIND_NOTES[kind]}>{KIND_NAMES[kind]}</span> : null);

export const SystemsLabel = ({ systems }) => (!systems.length || systems.length === SYSTEMS.length ? null : <span className="font-medium">{listSystems(systems)} only</span>);

/** Three answers with three signs. "Not checked" must never look like "nothing wrong". */
export default function Check({ problems }) {
  if (problems === undefined) return <span className="text-dim"><Unchecked /> Not checked for vulnerabilities</span>;
  if (!problems.length) return <span><Checked /> No known vulnerabilities</span>;
  return <span className="font-semibold text-alarm"><Alarm /> {problemsText(problems)}</span>;
}
