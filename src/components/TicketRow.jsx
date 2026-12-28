import { WAIT_DAYS } from '../core/commands.js';
import { DAY } from '../core/list.js';
import { isExact } from '../core/versions.js';
import { SYSTEM_NAMES, dateOf } from '../text.js';
import { KIND_NOTES } from './Labels.jsx';

function Problems({ ids, version }) {
  return (
    <details className="text-rust">
      <summary className="py-1 font-medium">{ids.length} known {ids.length === 1 ? 'vulnerability' : 'vulnerabilities'} in {version}</summary>
      <ul className="mt-1 flex flex-wrap gap-x-3 font-mono text-xs">
        {ids.map((id) => <li key={id}><a className="underline underline-offset-2" href={`https://osv.dev/vulnerability/${encodeURIComponent(id)}`} target="_blank" rel="noreferrer">{id}</a></li>)}
      </ul>
    </details>
  );
}

/** A newer version that is still waiting. It matters most when it repairs something. */
function Newer({ newer, current, today }) {
  const ready = dateOf(Math.max(newer.day + WAIT_DAYS, today));
  const repaired = current?.length && newer.problems && newer.problems.length < current.length;
  if (repaired) return <p className="font-medium text-rust">{newer.version} repairs this. You get it from {ready}, or today with “Skip the 3-day wait”.</p>;
  return <p>{newer.version} is out. You get it from {ready}.</p>;
}

function Version({ tool, entry, system, onChange }) {
  const exact = isExact(tool, entry.version);
  if (!tool.systems.includes(system)) return null;
  if (!tool.lines.length) return <span className="font-mono text-sm">{exact ? `${entry.version} exactly` : tool.versions[system] ?? 'newest'}</span>;
  return (
    <select aria-label={`Version of ${tool.name}`} value={entry.version ?? ''} onChange={(event) => onChange(event.target.value)}
      className="max-w-52 rounded border border-crease bg-transparent py-0.5 pr-1 pl-1.5 font-mono text-sm">
      <option value="">Newest{tool.versions[system] ? ` (${tool.versions[system]})` : ''}</option>
      {tool.lines.map(({ line, versions }) => (
        <option key={line} value={line}>{line}{line === tool.recommended && ' LTS'}{versions[system] && versions[system] !== line && ` (${versions[system]})`}</option>
      ))}
      {exact && <option value={entry.version}>{entry.version} exactly</option>}
    </select>
  );
}

function Notes({ item: { tool, get, state, entry }, system, now }) {
  const today = Math.floor(now / DAY);
  if (state === 'loading') return <p>Looking it up…</p>;
  if (state === 'unknown') return <p className="text-rust">Not in the package list, so it is left out of the commands.</p>;
  if (state === 'by-hand') return <p>Has its own installer: <a className="underline underline-offset-2" href={tool.link} target="_blank" rel="noreferrer">{new URL(tool.link).hostname}</a></p>;
  if (state === 'missing') {
    const other = entry.version && tool.systems.includes(system) ? `Version ${entry.version} is` : 'It is';
    return <p className="text-rust">{other} not made for {SYSTEM_NAMES[system]}, so it is left out of these commands.</p>;
  }
  return (
    <>
      {get.problems?.length > 0 && <Problems ids={get.problems} version={get.version} />}
      {!get.checked && <p>{get.version ? 'This version was not checked for vulnerabilities.' : 'mise picks the version while installing.'}</p>}
      {get.checked && !get.problems && <p>Not checked: there is no vulnerability data about it.</p>}
      {tool.newer && !entry.version && <Newer newer={tool.newer} current={get.problems} today={today} />}
      {tool.note?.[system] && <p>{tool.note[system]}</p>}
      {KIND_NOTES[tool.kind] && !tool.group && <p>{KIND_NOTES[tool.kind]}.</p>}
      {tool.hasScript && !tool.group && <p>Its package has a setup script, which mise does not run. Parts of it may not work.</p>}
    </>
  );
}

export default function TicketRow({ item, system, now, dispatch }) {
  const { entry, tool, state } = item;
  const name = tool?.name ?? entry.id;
  const off = state === 'missing' || state === 'unknown';
  return (
    <li className="animate-row border-b border-crease/60 py-1.5 last:border-0">
      <div className="flex items-center gap-3">
        <span className={`min-w-0 flex-1 font-medium break-words ${off ? 'text-ink-dim line-through' : ''}`}>{name}</span>
        {tool && !tool.byHand && <Version tool={tool} entry={entry} system={system} onChange={(version) => dispatch({ type: 'version', id: entry.id, version })} />}
        <button type="button" onClick={() => dispatch({ type: 'remove', id: entry.id })} aria-label={`Remove ${name}`} className="-mr-1.5 grid size-7 shrink-0 place-items-center rounded text-ink-dim hover:bg-ink hover:text-paper">
          <svg viewBox="0 0 12 12" className="size-3" aria-hidden="true"><path d="m2 2 8 8M10 2l-8 8" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
        </button>
      </div>
      <div className="mb-0.5 grid gap-0.5 pr-7 text-[0.8125rem] leading-snug text-ink-dim empty:hidden"><Notes {...{ item, system, now }} /></div>
    </li>
  );
}
