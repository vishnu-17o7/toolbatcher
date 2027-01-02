import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { LIST_COMMANDS, matchTools, readNames } from '../core/import.js';
import { entryFor } from '../core/setup.js';
import { MOST_TOOLS } from '../core/share.js';
import { count } from '../text.js';
import Failed from './Failed.jsx';
import Step from './Step.jsx';
import SystemTabs, { cornerUnder } from './SystemTabs.jsx';

const MOST_SHOWN = 60;

function Choices({ title, items, isOn, flip, children }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-lg leading-tight font-semibold">{title}</legend>
      <div className="words">
        {items.map(({ tool, version }) => (
          <label key={tool.id} className={`word has-focus-visible:outline-3 ${isOn(tool) ? 'on' : ''}`}>
            <input type="checkbox" checked={isOn(tool)} onChange={() => flip(tool.id)} className="sr-only" />
            <span translate="no">{tool.name}</span>{version && <>{' '}<small className="text-dim">{version}</small></>}
          </label>
        ))}
      </div>
      {children}
    </fieldset>
  );
}

export default function ImportDialog({ close, packages, setup, dispatch, system: first }) {
  const dialog = useRef(null);
  const [system, setSystem] = useState(first);
  const [text, setText] = useState('');
  const [changed, setChanged] = useState(new Set());
  const pasted = useDeferredValue(text);
  const { found, also, unknown } = useMemo(() => matchTools(readNames(pasted), packages.tools), [pasted, packages.tools]);
  const loading = !packages.complete && !packages.failed;

  useEffect(() => {
    dialog.current.showModal();
  }, []);

  // What was certainly found starts switched on, and what only has the same name does not. "changed" holds the ones
  // that were clicked.
  const sure = useMemo(() => new Set(found.map(({ tool }) => tool.id)), [found]);
  const isOn = (tool) => changed.has(tool.id) !== sure.has(tool.id);
  const flip = (id) => setChanged((before) => new Set(before.has(id) ? [...before].filter((one) => one !== id) : [...before, id]));
  const wanted = [...found, ...also].filter(({ tool }) => isOn(tool));
  const tooMany = new Set([...setup.tools.map(({ id }) => id), ...wanted.map(({ tool }) => tool.id)]).size - MOST_TOOLS;

  function add() {
    dispatch({ type: 'add', tools: wanted.map(({ tool, version }) => entryFor(tool, version)) });
    dialog.current.close();
  }

  // The window hangs from the top: in the middle of the screen it would move whenever its height changes, and with it
  // the tab somebody has just clicked. For the same reason it always has room for a scrollbar.
  return (
    <dialog ref={dialog} onClose={close} aria-labelledby="import-title" className="mx-auto mt-(--above) mb-auto max-h-[calc(100dvh-var(--above)-0.75rem)] w-[min(46rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-md bg-ground p-5 text-ink [--above:0.75rem] [scrollbar-gutter:stable] backdrop:bg-black/60 sm:p-8 sm:[--above:8dvh] sm:[scrollbar-gutter:stable_both-edges]">
      <div className="grid gap-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="import-title" className="pt-1 text-3xl leading-[1.05] font-bold tracking-tight">Start from what you already have</h2>
          <button type="button" onClick={() => dialog.current.close()} className="button quiet shrink-0">Close</button>
        </div>
        <div>
          <p className="mb-3 text-lg leading-snug">Run this on the computer that has your tools:</p>
          <SystemTabs name="from" label="That computer has" system={system} setSystem={setSystem} />
          <div data-system={system} className={`grid grid-cols-1 gap-5 rounded-md p-5 ${cornerUnder(system)}`}>
            {LIST_COMMANDS[system].map(({ label, line }) => <Step key={label} title={label} lines={[line]} />)}
          </div>
        </div>
        <div>
          <label htmlFor="pasted" className="text-lg leading-snug">Then paste what it says:</label>
          <textarea id="pasted" name="pasted" value={text} onChange={(event) => setText(event.target.value)} rows={5} spellCheck="false" autoComplete="off" aria-describedby="pasted-note" className="code mt-3 block w-full rounded-md border-2 border-ink bg-ground p-3 text-base" />
          <p id="pasted-note" className="mt-2 leading-snug text-dim">It stays in your browser. A Brewfile, a mise.toml or just names work too.</p>
        </div>
        {packages.failed && <Failed packages={packages} />}
        <div role="status" className="grid gap-5 empty:hidden">
          {pasted.trim() && loading && <p>Still loading the full list…</p>}
          {pasted.trim() && !loading && !found.length && !also.length && <p>None of these names are in the list.</p>}
          {found.length > 0 && <Choices title={`${count(found.length, 'tool')} found`} items={found} isOn={isOn} flip={flip} />}
          {also.length > 0 && (
            <Choices title={`${count(also.length, 'other match', 'other matches')}. Pick what you need`} items={also.slice(0, MOST_SHOWN)} isOn={isOn} flip={flip}>
              {also.length > MOST_SHOWN && <p className="mt-1.5 text-dim">{also.length - MOST_SHOWN} more are not shown. Search for them by name.</p>}
            </Choices>
          )}
          {unknown.length > 0 && !loading && (
            <details className="text-dim">
              <summary>{count(unknown.length, 'name is', 'names are')} not in the list</summary>
              <p translate="no" className="mt-1.5 max-h-32 overflow-y-auto text-[0.9375rem] break-words">{unknown.slice(0, 500).join(', ')}</p>
            </details>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button type="button" disabled={!wanted.length || tooMany > 0} onClick={add} className="button px-6 py-3">
            {wanted.length ? `Add ${count(wanted.length, 'tool')}` : 'Add tools'}
          </button>
          <p role="status" className="empty:hidden">{tooMany > 0 && `A setup holds up to ${MOST_TOOLS} tools, so switch off ${tooMany}.`}</p>
        </div>
      </div>
    </dialog>
  );
}
