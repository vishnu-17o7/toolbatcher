import { WAIT_DAYS } from '../core/commands.js';
import { DAY } from '../core/list.js';
import { SYSTEM_NAMES, dateOf, problemsText, versionText } from '../text.js';
import { KIND_NOTES } from './Check.jsx';
import { Alarm } from './icons.jsx';

const MOST_LINKS = 12;

function Problems({ ids, version }) {
  return (
    <details className="text-alarm">
      <summary className="list-none py-1 font-semibold"><Alarm /> <span className="link">{problemsText(ids)} in {versionText(version)}</span></summary>
      <ul className="mb-2 flex flex-wrap items-center gap-x-4">
        {ids.slice(0, MOST_LINKS).map((id) => <li key={id}><a href={`https://osv.dev/vulnerability/${encodeURIComponent(id)}`} target="_blank" rel="noreferrer" className="inline-block py-1">{id}</a></li>)}
        {ids.length > MOST_LINKS && <li>and {ids.length - MOST_LINKS} more</li>}
      </ul>
    </details>
  );
}

/** A newer version that is still waiting. It matters most when it repairs something. */
function Newer({ newer, current, today }) {
  const ready = dateOf(Math.max(newer.day + WAIT_DAYS, today));
  const repaired = current?.length && newer.problems && newer.problems.length < current.length;
  if (repaired) return <p className="font-semibold">{versionText(newer.version)} repairs this. You get it from {ready}, or today with “Skip the 3-day wait”.</p>;
  return <p>{versionText(newer.version)} is out. You get it from {ready}.</p>;
}

/** What somebody should know about a line before they paste it. */
export function Notes({ item: { tool, get, entry }, system, now }) {
  return (
    <>
      {get.problems?.length > 0 && <Problems ids={get.problems} version={get.version} />}
      {!get.checked && <p>{get.version ? 'This version was not checked for vulnerabilities.' : 'mise picks the version while installing.'}</p>}
      {get.checked && !get.problems && <p>Not checked: no vulnerability data.</p>}
      {tool.newer && !entry.version && <Newer newer={tool.newer} current={get.problems} today={Math.floor(now / DAY)} />}
      {tool.note?.[system] && <p>{tool.note[system]}</p>}
      {KIND_NOTES[tool.kind] && !tool.group && <p>{KIND_NOTES[tool.kind]}.</p>}
      {tool.hasScript && !tool.group && <p>Its package has a setup script, which mise does not run. Parts of it may not work.</p>}
    </>
  );
}

/** Why a tool has no line. */
export function Reason({ item: { tool, state, entry }, system }) {
  if (state === 'loading') return 'is being looked up…';
  if (state === 'unknown') return 'is not in the package list.';
  if (state === 'by-hand') return <>has its own installer: <a href={tool.link} target="_blank" rel="noreferrer" className="inline-block py-1">{new URL(tool.link).hostname}</a></>;
  return `${entry.version && tool.systems.includes(system) ? `${versionText(entry.version)} ` : ''}is not made for ${SYSTEM_NAMES[system]}.`;
}
