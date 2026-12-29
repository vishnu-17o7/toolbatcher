import { WAIT_DAYS } from '../core/commands.js';
import { DAY } from '../core/list.js';
import { isFromStore } from '../core/names.js';
import { COMPUTER_NAMES, STORE_NAMES, SYSTEM_NAMES, dateOf, problemsText, versionText } from '../text.js';
import { KIND_NOTES, badOf } from './Check.jsx';
import { Alarm, Hint } from './icons.jsx';

const MOST_LINKS = 12;

const Reports = ({ ids }) => (
  <>
    {ids.slice(0, MOST_LINKS).map((id) => <a key={id} href={`https://osv.dev/vulnerability/${encodeURIComponent(id)}`} target="_blank" rel="noreferrer" className="me-4 inline-block py-1">{id}</a>)}
    {ids.length > MOST_LINKS && `and ${ids.length - MOST_LINKS} more`}
  </>
);

/** A line that opens to the reports behind it. */
function Problems({ sign, title, children }) {
  return (
    <details className="text-alarm">
      <summary className="list-none py-1">{sign} <span className="link">{title}</span></summary>
      <div className="mb-2">{children}</div>
    </details>
  );
}

function BroughtAlong({ along }) {
  return (
    <Problems sign={<Hint />} title={`Known vulnerabilities in ${badOf(along)}`}>
      <ul>
        {along.bad.map(({ name, version, problems }) => <li key={name}><b translate="no" className="me-3 font-semibold">{name} {versionText(version)}</b> <Reports ids={problems} /></li>)}
      </ul>
      <p className="text-dim">What conda-forge has repaired in a package itself is not in this list.</p>
    </Problems>
  );
}

/** A newer version that is still waiting. It matters most when it repairs something. */
function Newer({ item: { entry, get, tool }, now, dispatch }) {
  const change = (on) => dispatch({ type: 'early', id: entry.id, on });
  const ready = (newer) => dateOf(Math.max(newer.day + WAIT_DAYS, Math.floor(now / DAY)));
  if (get.early) {
    return (
      <p>
        You get {versionText(get.version)} without the usual {WAIT_DAYS} days of waiting, and nobody checked what it brings along.{' '}
        <button type="button" onClick={() => change(false)} aria-label={`Wait until ${ready(get)} for ${tool.name} ${versionText(get.version)}`} className="link py-0.5 font-semibold text-ink">Wait until {ready(get)}</button>
      </p>
    );
  }
  const { newer } = get;
  const repaired = get.problems?.length && newer.problems && newer.problems.length < get.problems.length;
  return (
    <p className={repaired ? 'font-semibold text-ink' : ''}>
      {versionText(newer.version)} {repaired ? 'repairs this' : 'is out'}. You get it from {ready(newer)}.{' '}
      <button type="button" onClick={() => change(true)} aria-label={`Get it today: ${tool.name} ${versionText(newer.version)}`} className="link py-0.5 font-semibold text-ink">Get it today</button>
    </p>
  );
}

/** What somebody should know about a line before they paste it. What holds for all apps is below all lines. */
export function Notes({ item, system, now, dispatch }) {
  const { tool, get, entry } = item;
  if (isFromStore(get.id)) return tool.note?.[system] ? <p>{tool.note[system]}</p> : null;
  return (
    <>
      {get.problems?.length > 0 && <Problems sign={<Alarm />} title={<b className="font-semibold">{problemsText(get.problems)} in {versionText(get.version)}</b>}><Reports ids={get.problems} /></Problems>}
      {get.along?.bad.length > 0 && <BroughtAlong along={get.along} />}
      {!get.checked && <p>{get.version ? 'This version was not checked for vulnerabilities.' : 'mise picks the version while installing, so it was not checked for vulnerabilities.'}</p>}
      {get.checked && !get.problems && <p>Not checked: no vulnerability data.</p>}
      {(get.early || (get.newer && !entry.version)) && <Newer {...{ item, now, dispatch }} />}
      {tool.note?.[system] && <p>{tool.note[system]}</p>}
      {KIND_NOTES[tool.kind] && !tool.group && <p>{KIND_NOTES[tool.kind]}.</p>}
      {tool.hasScript && !tool.group && !get.id && <p>Its package has a setup script, which mise does not run. Parts of it may not work.</p>}
    </>
  );
}

const WSL = 'https://learn.microsoft.com/windows/wsl/install';

/** Why a tool has no line. */
export function Reason({ item: { tool, state, entry }, computer, system }) {
  if (state === 'loading') return 'is being looked up…';
  if (state === 'unknown') return 'is not in the package list.';
  if (state === 'by-hand') return <>has its own installer: <a href={tool.link} target="_blank" rel="noreferrer" className="inline-block py-1">{new URL(tool.link).hostname}</a></>;
  if (state === 'there') return `comes with ${SYSTEM_NAMES[system]}. ${tool.note?.[system] ?? ''}`;
  if (entry.version && tool.on[computer]) return `${versionText(entry.version)} is not made for ${COMPUTER_NAMES[computer]}.`;
  if (tool.kind === 'app') return `is not ${system === 'linux' ? 'on' : 'in'} ${STORE_NAMES[system]}.`;
  const isElsewhere = Object.keys(tool.on).some((other) => other.startsWith(`${system}-`));
  const reason = `is not made for ${isElsewhere ? COMPUTER_NAMES[computer] : SYSTEM_NAMES[system]}.`;
  return system === 'windows' && tool.on['linux-x64'] ? <>{reason} It runs in <a href={WSL} target="_blank" rel="noreferrer">WSL</a>, the Linux inside Windows.</> : reason;
}
