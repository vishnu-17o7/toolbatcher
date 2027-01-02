import { count, limitedTo, problemsText, sizeText } from '../text.js';
import { Alarm, Checked, Hint, Unchecked } from './icons.jsx';

const LIBRARY = 'Library: other programs use it, and it has no command of its own';
const PYTHON = 'Python package: you get its commands. To import it in your own code, add it to that project instead';
export const KIND_NOTES = { library: LIBRARY, python: PYTHON };
const KIND_NAMES = { app: 'App', library: 'Library', python: 'Python package' };

export const KindLabel = ({ kind }) => (KIND_NAMES[kind] ? <span title={KIND_NOTES[kind]}>{KIND_NAMES[kind]}</span> : null);

export function SystemsLabel({ on }) {
  const places = limitedTo(on);
  return places ? <span className="font-medium">{places} only</span> : null;
}

/** "4 of the 25 packages it brings along" */
export const badOf = ({ bad, count: number }) => `${number === 1 ? 'the package' : `${bad.length} of the ${number} packages`} it brings along`;

/** The size of the download, and how many others are in it unless the line about the bad ones has said so already. */
export const SizeLabel = ({ along }) => (along ? <span className="text-dim">{sizeText(along.size)}{along.count > 0 && !along.bad.length && ` with ${count(along.count, 'other')}`}</span> : null);

/** Three answers with three signs. "Not checked" must never look like "nothing wrong". */
function Own({ problems }) {
  if (problems === undefined) return <span className="text-dim"><Unchecked /> Not checked for vulnerabilities</span>;
  if (!problems.length) return <span><Checked /> No known vulnerabilities</span>;
  return <span className="font-semibold text-alarm"><Alarm /> {problemsText(problems)}</span>;
}

/** What is known about a tool itself, and then about what it brings along. */
export default function Check({ problems, along }) {
  return (
    <>
      <Own problems={problems} />
      {along?.bad.length > 0 && <span className="text-alarm"><Hint /> {problems?.length ? 'And some' : 'Some'} in {badOf(along)}</span>}
    </>
  );
}
