import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import ALL_KITS from '../../data/kits.json';
import { groups, tools as written } from '../../data/tools.json';
import { byId, idsOf } from '../core/catalog.js';
import { forget } from '../core/kept.js';
import { closest, prepare, search } from '../core/search.js';
import { entryFor, hasKit } from '../core/setup.js';
import { ago, titleOf } from '../text.js';
import { changeKept } from '../useKept.js';
import CrossButton from './CrossButton.jsx';
import Results from './Results.jsx';
import Status from './Status.jsx';
import { KitWord, ToolWord } from './Word.jsx';

function Group({ name, children }) {
  return (
    <section aria-label={name} className="grid gap-x-4 sm:grid-cols-[6.5rem_minmax(0,1fr)]">
      <h2 className="text-dim sm:pt-[0.45rem]">{name}</h2>
      <ul className="-ms-2 flex flex-wrap gap-x-1">{children}</ul>
    </section>
  );
}

const byName = byId(written);

/** The names come with the page and their versions a moment later. Until then nothing can be picked, but nothing jumps either. */
function WallToCome({ failed, mine }) {
  return (
    <>
      {!failed && <p role="status" className="sr-only">Loading the tools…</p>}
      <div aria-hidden="true" className="grid gap-y-3 opacity-60">
        {mine.length > 0 && <Group name="Yours">{mine.map((one) => <li key={one.id} className="word me-8">{titleOf(one, byName)}</li>)}</Group>}
        <Group name="Kits">{ALL_KITS.map(({ id, name }) => <li key={id} className="word">{name}</li>)}</Group>
        {groups.map(({ id, name }) => (
          <Group key={id} name={name}>
            {written.filter((tool) => tool.group === id).map((tool) => <li key={tool.id} translate="no" className="word">{tool.name}{' '}<small className="invisible">0.00.0</small></li>)}
          </Group>
        ))}
      </div>
    </>
  );
}

/** The setups that this browser remembers. Each looks and works like a kit, and can be forgotten. */
function Yours({ mine, known, setup, dispatch, open, now, setTurns, setPointed }) {
  const toggle = (kit, one) => {
    setTurns(new Map(kit.tools.map((id, turn) => [id, turn])));
    if (one.id === setup.id) dispatch({ type: 'clear' });
    else open({ setup: one });
  };
  return (
    <Group name="Yours">
      {mine.map((one) => {
        const kit = { id: one.id, name: titleOf(one, known), about: `Last opened ${ago(one.at, now)}. Only this browser remembers it.`, tools: one.tools.map(({ id }) => id) };
        return (
          <li key={one.id} className="kept flex min-w-0">
            <KitWord kit={kit} on={one.id === setup.id} toggle={() => toggle(kit, one)} setPointed={setPointed} />
            <CrossButton label={`Forget ${kit.name}`} onClick={() => changeKept((kept) => forget(kept, one.id))} className="self-center" />
          </li>
        );
      })}
    </Group>
  );
}

/** Every well-known tool at once, so nobody has to guess what is behind a tab. */
function Wall({ popular, known, setup, chosen, dispatch, pointed, turns, setTurns, toggle, mine, open, now, ...word }) {
  const kits = useMemo(() => ALL_KITS.map((kit) => ({ ...kit, tools: kit.tools.filter((id) => known.has(id)) })).filter(({ tools }) => tools.length), [known]);

  function toggleKit(kit) {
    setTurns(new Map(kit.tools.map((id, turn) => [id, turn])));
    dispatch({ type: 'kit', kit, kits, entries: kit.tools.map((id) => entryFor(known.get(id))) });
  }

  return (
    <div className="grid gap-y-3">
      {mine.length > 0 && <Yours {...{ mine, known, setup, dispatch, open, now, setTurns }} setPointed={word.setPointed} />}
      <Group name="Kits">
        {kits.map((kit) => <li key={kit.id}><KitWord kit={kit} on={hasKit(setup, kit)} toggle={toggleKit} setPointed={word.setPointed} /></li>)}
      </Group>
      {groups.map(({ id, name }) => (
        <Group key={id} name={name}>
          {popular.filter((tool) => tool.group === id).map((tool) => (
            <li key={tool.id}><ToolWord tool={tool} entry={chosen.get(tool.id)} hinted={pointed.has(tool.id)} turn={turns.get(tool.id)} toggle={toggle} {...word} /></li>
          ))}
        </Group>
      ))}
    </div>
  );
}

export default function Picker({ packages, setup, kept, open, dispatch, computer, now, pointed, setPointed, turns, setTurns, openImport }) {
  const { popular, tools, known, complete, along, total, failed } = packages;
  const [query, setQuery] = useState('');
  const asked = useDeferredValue(query.trim());
  const input = useRef(null);
  const prepared = useMemo(() => prepare(tools), [tools]);
  const found = useMemo(() => search(prepared, asked), [prepared, asked]);
  const suggestion = useMemo(() => (asked && !found.length && complete ? closest(prepared, asked) : undefined), [prepared, asked, found, complete]);
  const chosen = useMemo(() => new Map(setup.tools.map((entry) => [known.get(entry.id)?.id ?? entry.id, entry])), [setup.tools, known]);
  const hints = useMemo(() => new Set(pointed?.kit?.tools ?? (pointed && [pointed.tool.id])), [pointed]);
  // One that was started just now is only listed once another one takes its place, so that the tools stay where they are.
  const mine = useMemo(() => kept.filter(({ id }) => id !== setup.id || !setup.isNew), [kept, setup.id, setup.isNew]);
  const toggle = useCallback((tool, on) => {
    setTurns(new Map());
    dispatch(on ? { type: 'add', tools: [entryFor(tool)] } : { type: 'remove', ids: idsOf(tool) });
  }, [dispatch, setTurns]);

  const clear = () => {
    setQuery('');
    input.current.focus();
  };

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
    <>
      <div className="mt-6 mb-7 flex flex-wrap gap-3">
        <label htmlFor="search" className="sr-only">Find a tool</label>
        <div className="relative min-w-0 flex-[1_1_16rem]">
          <input id="search" name="search" ref={input} type="search" autoComplete="off" spellCheck="false" value={query} maxLength={80}
            onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && setQuery('')}
            placeholder={total ? `Search ${total.toLocaleString('en')} packages…` : 'Search packages…'}
            className={`h-14 w-full rounded-md border-2 border-ink bg-ground ps-4 text-lg placeholder:text-dim placeholder:opacity-100 ${query ? 'pe-12' : 'pe-4'}`} />
          {query && <CrossButton label="Clear the search" onClick={clear} className="absolute end-3 top-3" />}
        </div>
        <button type="button" onClick={openImport} className="button quiet">Import my tools</button>
      </div>
      {asked
        ? <Results key={asked} {...{ found, query: asked, complete, suggestion, setQuery, tools, chosen, toggle, computer, along, now }} />
        : popular.length ? <Wall {...{ popular, known, setup, chosen, dispatch, toggle, computer, setPointed, turns, setTurns, mine, open, now }} pointed={hints} /> : <WallToCome {...{ failed, mine }} />}
      <Status {...{ packages, chosen, computer, now }} pointed={asked ? undefined : pointed} />
    </>
  );
}
