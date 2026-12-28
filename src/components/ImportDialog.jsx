import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { LIST_COMMANDS, matchTools, readNames } from '../core/import.js';
import { SYSTEMS } from '../core/list.js';
import { entryFor } from '../core/setup.js';
import { SYSTEM_NAMES, count } from '../text.js';
import Terminal from './Terminal.jsx';

const MOST_SHOWN = 60;

function Choice({ item: { tool, version }, on, change }) {
  return (
    <label className="flex items-baseline gap-2 text-sm">
      <input type="checkbox" checked={on} onChange={change} className="accent-amber" />
      <span>{tool.name}{version && <span className="ml-1.5 font-mono text-xs text-dim">{version}</span>}</span>
    </label>
  );
}

export default function ImportDialog({ close, packages, dispatch, system: first }) {
  const dialog = useRef(null);
  const [system, setSystem] = useState(first);
  const [text, setText] = useState('');
  const [changed, setChanged] = useState(new Set());
  const pasted = useDeferredValue(text);
  const { found, also, unknown } = useMemo(() => matchTools(readNames(pasted), packages.tools), [pasted, packages.tools]);

  useEffect(() => {
    dialog.current.showModal();
  }, []);

  // Well-known tools start ticked and everything else does not. "changed" holds the ones that were clicked.
  const isOn = (tool) => changed.has(tool.id) !== Boolean(tool.group);
  const flip = (id) => setChanged((before) => new Set(before.has(id) ? [...before].filter((one) => one !== id) : [...before, id]));
  const wanted = [...found, ...also].filter(({ tool }) => isOn(tool));

  function add() {
    dispatch({ type: 'add', tools: wanted.map(({ tool, version }) => entryFor(tool, version)) });
    dialog.current.close();
  }

  return (
    <dialog ref={dialog} onClose={close} aria-labelledby="import-title" className="scroll-dark m-auto w-[min(44rem,calc(100vw-1.5rem))] rounded-2xl border border-line bg-dusk p-5 text-cream backdrop:bg-night/80 sm:p-7">
      <div className="grid gap-4">
        <div className="flex items-start justify-between gap-4">
          <h2 id="import-title" className="font-display text-2xl">Start from what you already have</h2>
          <button type="button" onClick={() => dialog.current.close()} className="rounded-md border border-line px-3 py-1.5 text-sm hover:border-amber">Close</button>
        </div>
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="text-dim">1. Run this on that computer:</span>
            {[...SYSTEMS].reverse().map((id) => (
              <button key={id} type="button" aria-pressed={id === system} onClick={() => setSystem(id)} className={id === system ? 'text-amber underline underline-offset-4' : 'text-dim hover:text-cream'}>{SYSTEM_NAMES[id]}</button>
            ))}
          </div>
          {LIST_COMMANDS[system].map(({ label, line }) => <Terminal key={label} label={label} lines={[line]} />)}
        </div>
        <label className="grid gap-2 text-sm text-dim">
          2. Paste what it says. It stays in your browser. A Brewfile, a mise.toml or just names work too.
          <textarea value={text} onChange={(event) => setText(event.target.value)} rows={5} spellCheck="false" className="scroll-dark rounded-lg border border-line bg-night p-3 font-mono text-sm text-cream focus:border-amber focus:outline-none" />
        </label>
        <div role="status" className="grid gap-4">
          {pasted.trim() && !found.length && !also.length && <p>None of these names are in the list.{!packages.complete && ' The full list is still loading.'}</p>}
          {found.length > 0 && (
            <fieldset>
              <legend className="mb-1.5 font-medium">{count(found.length, 'tool')} found</legend>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">{found.map((item) => <Choice key={item.tool.id} item={item} on={isOn(item.tool)} change={() => flip(item.tool.id)} />)}</div>
            </fieldset>
          )}
          {also.length > 0 && (
            <fieldset>
              <legend className="mb-1.5 font-medium">{count(also.length, 'package has the same name', 'packages have the same name')}. Tick what you need</legend>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">{also.slice(0, MOST_SHOWN).map((item) => <Choice key={item.tool.id} item={item} on={isOn(item.tool)} change={() => flip(item.tool.id)} />)}</div>
              {also.length > MOST_SHOWN && <p className="mt-1.5 text-sm text-dim">{also.length - MOST_SHOWN} more are not shown. Search for them by name.</p>}
            </fieldset>
          )}
          {unknown.length > 0 && (
            <details className="text-sm text-dim">
              <summary>{count(unknown.length, 'name is', 'names are')} not in the list</summary>
              <p className="mt-1.5 max-h-32 overflow-y-auto font-mono text-xs break-words">{unknown.slice(0, 500).join(', ')}</p>
            </details>
          )}
        </div>
        <button type="button" disabled={!wanted.length} onClick={add} className="rounded-lg bg-amber px-4 py-3 font-semibold text-night transition-colors enabled:hover:bg-cream disabled:opacity-50">
          {wanted.length ? `Add ${count(wanted.length, 'tool')}` : 'Add tools'}
        </button>
      </div>
    </dialog>
  );
}
