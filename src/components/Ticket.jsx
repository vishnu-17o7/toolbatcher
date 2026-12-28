import { useState } from 'react';
import { MISE_DOCS, OLDEST_MISE, SHELLS, getMise, getTools, projectFile, removeMise, removeTools, updateTools } from '../core/commands.js';
import { SYSTEMS } from '../core/list.js';
import { pinning, readyTools } from '../core/setup.js';
import { LONGEST_NAME } from '../core/share.js';
import { SYSTEM_NAMES, count } from '../text.js';
import CopyButton from './CopyButton.jsx';
import Terminal from './Terminal.jsx';
import TicketRow from './TicketRow.jsx';

const TERMINALS = { windows: 'PowerShell', macos: 'Terminal', linux: 'Terminal' };
const link = 'underline underline-offset-2 hover:text-rust';

function Check({ checked, onChange, disabled, title, children }) {
  return (
    <label className={`flex gap-2.5 text-sm ${disabled ? 'opacity-60' : ''}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-ink" />
      <span><span className="font-medium">{title}</span> <span className="text-ink-dim">{children}</span></span>
    </label>
  );
}

function Systems({ system, setSystem }) {
  return (
    <fieldset className="grid grid-cols-3 overflow-hidden rounded-lg border border-ink">
      <legend className="sr-only">Commands for</legend>
      {[...SYSTEMS].reverse().map((id) => (
        <label key={id} className="relative text-center text-sm font-medium has-checked:bg-ink has-checked:text-paper has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-rust">
          <input type="radio" name="system" value={id} checked={id === system} onChange={() => setSystem(id)} className="sr-only" />
          <span className="block py-2">{SYSTEM_NAMES[id]}</span>
        </label>
      ))}
    </fieldset>
  );
}

function Step({ number, title, children }) {
  return (
    <section className="grid gap-2">
      <h3 className="flex items-baseline gap-2.5 font-display text-lg leading-snug">
        {number && <span className="font-mono text-sm text-rust">{number}</span>}{title}
      </h3>
      {children}
    </section>
  );
}

function Commands({ tools, system }) {
  const [hasMise, setHasMise] = useState(false);
  const [newest, setNewest] = useState(false);
  const [shells, setShells] = useState({});
  const shell = shells[system] ?? SHELLS[system][0];
  const terminal = TERMINALS[system];
  return (
    <>
      {!hasMise && (
        <Step number="1" title="Once per computer: get mise">
          <p className="text-sm text-ink-dim">mise is the open-source program that installs the tools. Paste this into {terminal} and press Enter. When it is done, open a new window.</p>
          <Terminal label={terminal} lines={getMise(system, shell)} />
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-dim">
            {SHELLS[system].length > 1 && (
              <label>My shell is{' '}
                <select value={shell} onChange={(event) => setShells({ ...shells, [system]: event.target.value })} className="rounded border border-crease bg-transparent px-1 font-mono text-ink">
                  {SHELLS[system].map((name) => <option key={name}>{name}</option>)}
                </select>
              </label>
            )}
            <a className={link} href={MISE_DOCS} target="_blank" rel="noreferrer">Other ways to get mise</a>
          </p>
        </Step>
      )}
      <Step number={hasMise ? '1' : '2'} title="Install the tools">
        <p className="text-sm text-ink-dim">
          {hasMise ? 'Your mise settings stay as they are.' : 'The first two lines switch on a 3-day wait for new releases and limit where tools may come from.'}{' '}
          Your terminal may ask whether you really want to paste several lines.
        </p>
        <Terminal label={`New ${terminal} window`} lines={getTools(tools, { hasMise, newest })} />
        <div className="mt-1 grid gap-2">
          <Check checked={hasMise} onChange={setHasMise} title="I already use mise.">Leaves out step 1. Needs mise {OLDEST_MISE} or newer.</Check>
          <Check checked={newest} onChange={setNewest} title="Skip the 3-day wait.">Hijacked releases are usually found within days, so skip this only for a repair you need today.</Check>
        </div>
      </Step>
    </>
  );
}

function download(name, text) {
  const address = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  Object.assign(document.createElement('a'), { href: address, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(address), 1000);
}

function Later({ tools }) {
  return (
    <details className="text-sm">
      <summary className="font-medium">Update, remove or use in a project</summary>
      <div className="mt-3 grid gap-3">
        <Terminal label="Update everything" lines={updateTools()} />
        <Terminal label="Remove these tools" lines={removeTools(tools)} />
        <Terminal label="Remove mise and every tool it installed" lines={removeMise()} />
        <p className="text-ink-dim">
          That last one asks before it deletes anything. Afterwards, <a className={link} href={`${MISE_DOCS}#uninstalling`} target="_blank" rel="noreferrer">take the mise line out of your shell’s startup file</a>.
        </p>
        <p className="border-t border-crease pt-3 text-ink-dim">
          For a project, <button type="button" className={link} onClick={() => download('mise.toml', projectFile(tools))}>download mise.toml</button> into its folder. Everybody who runs <code className="font-mono">mise install</code> there gets these tools.
        </p>
      </div>
    </details>
  );
}

export default function Ticket({ setup, resolved, known, dispatch, system, setSystem, now, address }) {
  const tools = readyTools(resolved);
  const pinned = pinning(setup, known);
  const loading = resolved.some(({ state }) => state === 'loading');
  return (
    <section id="ticket" aria-label="Your setup" className="ticket rounded-2xl">
      <header className="flex items-end gap-3">
        <div className="min-w-0 flex-1">
          <label htmlFor="name" className="kicker block text-rust">Your setup</label>
          <input id="name" value={setup.name} maxLength={LONGEST_NAME} autoComplete="off" placeholder="Give it a name" onChange={(event) => dispatch({ type: 'name', name: event.target.value })}
            className="w-full border-b border-transparent bg-transparent font-display text-2xl placeholder:text-ink-dim/70 hover:border-crease focus:border-rust focus:outline-none" />
        </div>
        {setup.tools.length > 0 && <span className="pb-1.5 font-mono text-sm whitespace-nowrap">{count(setup.tools.length, 'tool')}</span>}
      </header>

      {!setup.tools.length && (
        <p className="mt-4 text-ink-dim">Nothing here yet. Choose tools from the list, or start from a kit. The commands for your computer appear here.</p>
      )}

      {setup.tools.length > 0 && (
        <>
          <ul className="mt-3">{resolved.map((item) => <TicketRow key={item.entry.id} {...{ item, system, now, dispatch }} />)}</ul>
          <div className="mt-1 flex justify-between gap-4 text-sm text-ink-dim">
            <button type="button" onClick={() => dispatch({ type: 'clear' })} className={link}>Remove all</button>
          </div>

          <div className="perforation my-6" />
          <div id="commands" className="grid scroll-mt-6 gap-5">
            <Systems system={system} setSystem={setSystem} />
            {tools.length > 0 && <Commands tools={tools} system={system} />}
            {!tools.length && <p className="text-sm text-ink-dim">{loading ? 'Looking up the tools…' : `Nothing in this setup can be installed on ${SYSTEM_NAMES[system]} with a command.`}</p>}
            {tools.length > 0 && <Later tools={tools} />}
          </div>

          <div className="perforation my-6" />
          <Step title="Share it">
            <p className="text-sm text-ink-dim">The link holds the whole setup. Whoever opens it gets the commands for their own system.</p>
            <CopyButton look="paper" text={address} label="Copy link" done="Link copied" className="py-2.5" />
            <Check checked={pinned.on} onChange={(on) => dispatch({ type: on ? 'pin' : 'unpin', tools: known })} disabled={loading || !pinned.able} title="Same versions for everybody.">
              Writes exact versions into the link, so people who open it next month get what you see today.
              {pinned.never.length > 0 && ` Not for ${new Intl.ListFormat('en').format(pinned.never)}: no single version is available for every system.`}
            </Check>
          </Step>
        </>
      )}
    </section>
  );
}
