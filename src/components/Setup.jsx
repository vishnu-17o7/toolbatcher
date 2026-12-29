import { useState } from 'react';
import { MISE_DOCS, OLDEST_MISE, SHELLS, getMise, projectFile, removeMise, removeTools, updateTools } from '../core/commands.js';
import { pinning, readyTools } from '../core/setup.js';
import { LONGEST_NAME } from '../core/share.js';
import { count } from '../text.js';
import CopyButton from './CopyButton.jsx';
import Install from './Install.jsx';
import Step from './Step.jsx';
import SystemTabs, { cornerUnder } from './SystemTabs.jsx';

const TERMINALS = { windows: 'PowerShell', macos: 'Terminal', linux: 'Terminal' };

function Option({ checked, onChange, disabled, title, children }) {
  return (
    <label className={`flex gap-2.5 py-0.5 leading-snug ${disabled ? 'opacity-70' : ''}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className="check mt-px" />
      <span><span className="font-semibold">{title}</span> <span className="text-dim">{children}</span></span>
    </label>
  );
}

function Name({ setup, dispatch }) {
  const number = setup.tools.length;
  return (
    <div className="flex flex-wrap">
      <h2 className="sr-only">Your setup</h2>
      <label htmlFor="name" className="sr-only">Name of this setup</label>
      <input id="name" name="setup" value={setup.name} maxLength={LONGEST_NAME} autoComplete="off" spellCheck="false" placeholder={number ? 'Name this setup…' : 'Your setup'} onChange={(event) => dispatch({ type: 'name', name: event.target.value })}
        className="min-w-0 flex-[1_1_100%] border-b-2 border-ink bg-transparent pb-2 text-3xl leading-tight font-bold tracking-tight outline-none placeholder:text-dim placeholder:opacity-100 hover:border-b-4 hover:pb-1.5 focus:border-b-4 focus:pb-1.5 sm:flex-[1_1_0]" />
      <p className="flex items-end whitespace-nowrap max-sm:pt-2 sm:border-b-2 sm:border-ink sm:ps-4 sm:pb-2.5 empty:hidden">
        <span role="status">{number > 0 && count(number, 'tool')}</span>
        {number > 0 && <button type="button" onClick={() => dispatch({ type: 'clear' })} className="link ms-3">Remove all</button>}
        {setup.removed && <button type="button" onClick={() => dispatch({ type: 'restore' })} className="link">Put {count(setup.removed.tools.length, 'tool')} back</button>}
      </p>
    </div>
  );
}

function GetMise({ system, hasMise, setHasMise }) {
  const [shells, setShells] = useState({});
  const shell = shells[system] ?? SHELLS[system][0];
  const terminal = TERMINALS[system];
  const already = (
    <Option checked={hasMise} onChange={setHasMise} title="I already have mise.">
      {hasMise ? `It has to be ${OLDEST_MISE} or newer, and its settings stay as they are.` : ''}
    </Option>
  );
  if (hasMise) return already;
  return (
    <div>
      <Step title="First, get mise" lines={getMise(system, shell)} />
      <p className="mt-3 leading-snug text-dim">mise is the open-source program that installs the tools. You need it once per computer. Paste this line into {terminal} and press Enter.</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
        {already}
        {SHELLS[system].length > 1 && (
          <label>My shell is{' '}
            <select value={shell} onChange={(event) => setShells({ ...shells, [system]: event.target.value })} className="rounded border border-line px-1 py-0.5 font-semibold">
              {SHELLS[system].map((name) => <option key={name}>{name}</option>)}
            </select>
          </label>
        )}
        <a href={MISE_DOCS} target="_blank" rel="noreferrer">Other ways to get it</a>
      </div>
    </div>
  );
}

function download(name, text) {
  const address = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  Object.assign(document.createElement('a'), { href: address, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(address), 1000);
}

function Share({ address, tools, pinned, loading, known, dispatch }) {
  return (
    <section aria-label="Share it" className="mt-6 grid gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <CopyButton text={address} label="Copy link" done="Link copied" className="px-6 py-3" />
        <p className="flex-[1_1_14rem] leading-snug">The link holds the whole setup. Whoever opens it gets the lines for their own system.</p>
      </div>
      <Option checked={pinned.on} onChange={(on) => dispatch({ type: on ? 'pin' : 'unpin', tools: known })} disabled={loading || !pinned.able} title="Same versions for everybody.">
        Writes exact versions into the link, so people who open it next month get what you see today.
        {pinned.never.length > 0 && ` Not for ${new Intl.ListFormat('en').format(pinned.never)}: no single version is available for every system.`}
      </Option>
      {tools.length > 0 && (
        <p className="leading-snug">
          For a project, <button type="button" className="link py-0.5 font-semibold" onClick={() => download('mise.toml', projectFile(tools))}>download mise.toml</button> into its folder. <span className="text-dim">Everybody who runs <code translate="no" className="code whitespace-nowrap">mise install</code> there gets these tools.</span>
        </p>
      )}
    </section>
  );
}

function Later({ tools, system }) {
  return (
    <details className="mt-6 border-t border-line pt-4">
      <summary className="font-semibold">Update or remove the tools later</summary>
      <div data-system={system} className="mt-4 grid gap-6 rounded-md p-5">
        <Step title="Update everything" lines={updateTools()} />
        <Step title="Remove these tools" lines={removeTools(tools)} />
        <div>
          <Step title="Remove mise and every tool it installed" lines={removeMise()} />
          <p className="mt-3 leading-snug text-dim">It asks before it deletes anything. Afterwards, <a href={`${MISE_DOCS}#uninstalling`} target="_blank" rel="noreferrer">take the mise line out of your shell’s startup file</a>.</p>
        </div>
      </div>
    </details>
  );
}

/** The yellow side of the page: the setup, as the lines that install it. */
export default function Setup({ setup, resolved, known, dispatch, system, setSystem, now, address, pointed, setPointed, turns }) {
  const [hasMise, setHasMise] = useState(false);
  const [newest, setNewest] = useState(false);
  const tools = readyTools(resolved);
  const loading = resolved.some(({ state }) => state === 'loading');
  return (
    <section id="setup" tabIndex={-1} aria-label="Your setup" className="case outline-none">
      <div className="pane">
        <div className="gutter pt-7 pb-10">
          <Name setup={setup} dispatch={dispatch} />
          <div className="mt-7"><SystemTabs name="system" label="Commands for" system={system} setSystem={setSystem} /></div>
          <div data-system={system} className={`grid gap-6 rounded-md p-5 ${cornerUnder(system)}`}>
            <GetMise {...{ system, hasMise, setHasMise }} />
            <hr className="border-line" />
            <div>
              <Install {...{ resolved, system, hasMise, newest, now, dispatch, pointed, setPointed, turns }} />
              {tools.length > 0 && (
                <div className="mt-4 grid gap-3 leading-snug">
                  <Option checked={newest} onChange={setNewest} title="Skip the 3-day wait.">Hijacked releases are usually found within days, so skip it only for a repair you need today.</Option>
                  <p className="text-dim">Your terminal may ask whether you really want to paste several lines.</p>
                </div>
              )}
            </div>
          </div>
          {setup.tools.length > 0 && <Share {...{ address, tools, loading, known, dispatch }} pinned={pinning(setup, known)} />}
          {tools.length > 0 && <Later tools={tools} system={system} />}
        </div>
      </div>
    </section>
  );
}
