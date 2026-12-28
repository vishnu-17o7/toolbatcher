import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { groups } from '../../data/tools.json';
import kits from '../../data/kits.json';
import { CONDA_FORGE } from '../core/names.js';
import { closest, prepare, search } from '../core/search.js';
import { entryFor } from '../core/setup.js';
import { whatYouGet } from '../core/versions.js';
import { count, daysAgo } from '../text.js';
import { KindLabel, ProblemsLabel, SystemsLabel } from './Labels.jsx';

const PAGE = 30;

/** Names that belong to two packages, such as "air": an R formatter and a tool for Go. */
function sharedNames(tools) {
  const seen = new Set();
  const twice = new Set();
  for (const tool of tools) {
    const name = tool.name.toLowerCase();
    (seen.has(name) ? twice : seen).add(name);
  }
  return twice;
}

const sourceOf = (tool) => (tool.byHand ? 'Its own installer' : tool.id.startsWith(CONDA_FORGE) ? 'From conda-forge' : 'From mise');

function Tick({ on }) {
  return (
    <span aria-hidden="true" className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded border transition-colors ${on ? 'border-amber bg-amber text-night' : 'border-line group-hover:border-amber'}`}>
      {on && <svg viewBox="0 0 12 12" className="size-3"><path d="M2 6.5 4.8 9 10 3.5" fill="none" stroke="currentColor" strokeWidth="2" /></svg>}
    </span>
  );
}

function Row({ tool, chosen, toggle, system, now, full, source }) {
  const get = tool.byHand ? {} : whatYouGet(tool, tool.recommended, system);
  return (
    <li>
      <button type="button" aria-pressed={chosen} onClick={() => toggle(tool)} className="group flex w-full gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors hover:bg-dusk">
        <Tick on={chosen} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <span className="font-medium break-words">{tool.name}</span>
            {get.version && <span className="font-mono text-xs text-dim">{get.version}</span>}
            {full && <KindLabel kind={tool.kind} />}
            {source && <span className="text-xs text-amber">{source}</span>}
          </span>
          <span className="block text-sm leading-snug text-dim">{tool.about}</span>
          <span className="mt-0.5 flex flex-wrap gap-x-3 empty:hidden">
            {full && get.day !== undefined && <span className="text-xs text-dim">Released {daysAgo(get.day, now)}</span>}
            {!tool.byHand && (full || get.problems?.length > 0) && !get.missing && <ProblemsLabel problems={get.problems} />}
            {!tool.byHand && <SystemsLabel systems={tool.systems} />}
          </span>
        </span>
      </button>
    </li>
  );
}

function Results({ found, query, complete, suggestion, setQuery, shared, chosen, ...row }) {
  const [shown, setShown] = useState(PAGE);
  const rest = found.length - shown;
  return (
    <section aria-label="Search results">
      <p role="status" className="px-2.5 pb-2 text-sm text-dim">
        {found.length ? `${count(found.length, 'result')} for “${query}”` : `Nothing found for “${query}”.`}
        {!complete && ' Still loading the full list…'}
      </p>
      {!found.length && complete && (
        <p className="px-2.5 text-dim">
          {suggestion
            ? <>Did you mean <button type="button" onClick={() => setQuery(suggestion.name)} className="text-amber underline underline-offset-4">{suggestion.name}</button>?</>
            : 'Only command-line tools and packages are listed here, not apps with windows.'}
        </p>
      )}
      <ul className="divide-y divide-line/40">
        {found.slice(0, shown).map((tool) => <Row key={tool.id} tool={tool} chosen={chosen.has(tool.id)} source={shared.has(tool.name.toLowerCase()) && sourceOf(tool)} full {...row} />)}
      </ul>
      {rest > 0 && (
        <button type="button" onClick={() => setShown(shown + PAGE)} className="mt-3 rounded-md border border-line px-3 py-1.5 text-sm hover:border-amber hover:text-amber">
          Show {Math.min(rest, PAGE)} more
        </button>
      )}
    </section>
  );
}

function Groups({ popular, chosen, ...row }) {
  const [open, setOpen] = useState(groups[0].id);
  const current = groups.find(({ id }) => id === open);
  return (
    <section aria-label="Well-known tools">
      <div className="flex flex-wrap gap-x-5 gap-y-1 border-b border-line">
        {groups.map(({ id, name }) => {
          const inside = popular.filter((tool) => tool.group === id && chosen.has(tool.id)).length;
          return (
            <button key={id} type="button" aria-pressed={id === open} onClick={() => setOpen(id)}
              className={`-mb-px border-b-2 py-2 text-sm transition-colors ${id === open ? 'border-amber text-cream' : 'border-transparent text-dim hover:text-cream'}`}>
              {name}{inside > 0 && <span className="ml-1.5 text-amber" aria-label={`${inside} chosen`}>{inside}</span>}
            </button>
          );
        })}
      </div>
      <ul aria-label={current.name} className="mt-3 grid gap-x-6 sm:grid-cols-2">
        {popular.filter((tool) => tool.group === open).map((tool) => <Row key={tool.id} tool={tool} chosen={chosen.has(tool.id)} {...row} />)}
      </ul>
    </section>
  );
}

function Kits({ known, dispatch, openImport }) {
  const look = 'rounded-full border px-3.5 py-1.5 text-sm transition-colors';
  const start = (kit) => dispatch({ type: 'add', name: kit.name, tools: kit.tools.map((id) => known.get(id)).filter(Boolean).map((tool) => entryFor(tool)) });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="mr-1 text-sm text-dim">Start from</span>
      {kits.map((kit) => <button key={kit.id} type="button" title={kit.about} onClick={() => start(kit)} className={`${look} border-line hover:border-amber hover:text-amber`}>{kit.name}</button>)}
      <button type="button" onClick={openImport} className={`${look} border-amber text-amber hover:bg-amber hover:text-night`}>What I already have</button>
    </div>
  );
}

export default function Picker({ packages, setup, dispatch, system, now, openImport }) {
  const { popular, tools, known, complete, total } = packages;
  const [query, setQuery] = useState('');
  const asked = useDeferredValue(query.trim());
  const input = useRef(null);
  const prepared = useMemo(() => prepare(tools), [tools]);
  const found = useMemo(() => search(prepared, asked), [prepared, asked]);
  const suggestion = useMemo(() => (asked && !found.length && complete ? closest(prepared, asked) : undefined), [prepared, asked, found, complete]);
  const chosen = useMemo(() => new Set(setup.tools.map(({ id }) => id)), [setup.tools]);
  const shared = useMemo(() => sharedNames(tools), [tools]);
  const toggle = (tool) => dispatch(chosen.has(tool.id) ? { type: 'remove', id: tool.id } : { type: 'add', tools: [entryFor(tool)] });

  // The slash key goes to the search box, as it does on many sites for programmers.
  useEffect(() => {
    const jump = (event) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.target.closest('input, textarea, select, dialog')) return;
      event.preventDefault();
      input.current.focus();
    };
    document.addEventListener('keydown', jump);
    return () => document.removeEventListener('keydown', jump);
  }, []);

  return (
    <div className="grid gap-6">
      <div>
        <label htmlFor="search" className="kicker mb-2 block text-amber">Find your tools</label>
        <div className="relative">
          <input id="search" ref={input} type="search" autoComplete="off" spellCheck="false" value={query} maxLength={80}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={total ? `Search ${total.toLocaleString('en')} tools and packages` : 'Search tools and packages'}
            className="w-full rounded-xl border border-line bg-dusk px-4 py-3.5 text-lg placeholder:text-dim focus:border-amber focus:outline-none" />
          {!query && <kbd aria-hidden="true" className="absolute top-1/2 right-4 hidden -translate-y-1/2 rounded border border-line px-2 py-0.5 font-mono text-sm text-dim lg:block">/</kbd>}
        </div>
      </div>
      {asked
        ? <Results key={asked} {...{ found, query: asked, complete, suggestion, setQuery, shared, chosen, toggle, system, now }} />
        : (
          <>
            <Kits known={known} dispatch={dispatch} openImport={openImport} />
            <Groups {...{ popular, chosen, toggle, system, now }} />
          </>
        )}
    </div>
  );
}
