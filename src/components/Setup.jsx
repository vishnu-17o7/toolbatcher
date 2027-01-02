import { useState } from 'react';
import { MISE_DOCS, OLDEST_MISE, OWN_FOLDER, SHELLS, environmentFile, getMise, projectFile, removeMise, removeTools, toInstall, updateTools } from '../core/commands.js';
import { CHIPS } from '../core/list.js';
import { isFromStore } from '../core/names.js';
import { pinning, readyItems } from '../core/setup.js';
import { LONGEST_NAME, MOST_TOOLS } from '../core/share.js';
import { CHIP_NAMES, count, listed } from '../text.js';
import CopyButton from './CopyButton.jsx';
import Install, { AboutApps, Sum } from './Install.jsx';
import Step from './Step.jsx';
import SystemTabs, { cornerUnder } from './SystemTabs.jsx';

const TERMINALS = { windows: 'PowerShell', macos: 'Terminal', linux: 'Terminal' };
const PASTE_BLOCKED = 'https://support.apple.com/127377';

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
  const placeholder = number ? 'Name this setup' : 'Your setup';

  function onKeyDown(event) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.target.blur();
  }

  // A long name goes on in a second line. Not every browser lets a text area grow with its text, so an invisible copy of
  // the name behind it makes the room. It has a little less room itself: browsers differ in where they start a new line,
  // and a line too many is better than one that nobody sees.
  return (
    <div className="flex flex-wrap items-end gap-x-4 sm:ruled">
      <h2 className="sr-only">Your setup</h2>
      <label htmlFor="name" className="sr-only">Name of this setup</label>
      <div className="grid min-w-0 flex-[1_1_100%] grid-cols-1 text-3xl leading-tight font-bold tracking-tight *:[grid-area:1/1] max-sm:ruled sm:flex-[1_1_0]">
        <span aria-hidden="true" className="invisible pe-2 whitespace-pre-wrap">{setup.name || placeholder}</span>
        <textarea id="name" name="setup" rows={1} value={setup.name} maxLength={LONGEST_NAME} autoComplete="off" spellCheck="false" enterKeyHint="done" placeholder={placeholder}
          onChange={(event) => dispatch({ type: 'name', name: event.target.value.replace(/\s*[\r\n]+\s*/g, ' ') })} onKeyDown={onKeyDown}
          className="size-full resize-none overflow-hidden bg-transparent outline-none [line-break:auto] placeholder:text-dim placeholder:opacity-100" />
      </div>
      <p className="flex items-end whitespace-nowrap max-sm:pt-2 sm:pb-0.5 empty:hidden">
        <span role="status">{number > 0 && count(number, 'tool')}</span>
        {number > 0 && <button type="button" onClick={() => dispatch({ type: 'clear' })} className="link ms-3">Remove all</button>}
        {setup.removed && <button type="button" onClick={() => dispatch({ type: 'restore' })} className="link">Put {count(setup.removed.tools.length, 'tool')} back</button>}
      </p>
    </div>
  );
}

/** "My chip is [Apple silicon]" */
function Choice({ label, value, onChange, names }) {
  return (
    <label>{label}{' '}
      <select value={value} onChange={(event) => onChange(event.target.value)} className="choice font-semibold">
        {names.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  );
}

function GetMise({ system, chip, setChip, ownFolder, setOwnFolder, hasMise, setHasMise }) {
  const [shells, setShells] = useState({});
  const shell = shells[system] ?? SHELLS[system][0];
  const lines = getMise(system, { shell, isArm: chip === 'arm64', ownFolder });
  return (
    <div>
      {!hasMise && (
        <div className="mb-3">
          <Step title="First, get mise" lines={lines} />
          <p className="mt-3 leading-snug text-dim">mise is the open-source program that installs the tools. You need it once per computer. Paste {lines.length > 1 ? 'these lines' : 'this line'} into {TERMINALS[system]} and press Enter.</p>
          {system === 'macos' && (
            <p className="mt-2 leading-snug text-dim">
              If you rarely use Terminal, your Mac may say <b className="font-semibold text-ink">“Possible malware, Paste blocked”</b>. It says so about anything copied from a website. Choose “Paste Anyway”, compare the line with the one above, and only then press Enter.{' '}
              <a href={PASTE_BLOCKED} target="_blank" rel="noreferrer">What Apple says about it</a>
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <Choice label="My chip is" value={chip} onChange={setChip} names={CHIPS[system].map((id) => [id, CHIP_NAMES[system][id]])} />
        {!hasMise && SHELLS[system].length > 1 && <Choice label="My shell is" value={shell} onChange={(name) => setShells({ ...shells, [system]: name })} names={SHELLS[system].map((name) => [name, name])} />}
        <Option checked={hasMise} onChange={setHasMise} title="I already have mise.">
          {hasMise ? `It has to be ${OLDEST_MISE} or newer, and its settings stay as they are.` : ''}
        </Option>
        {!hasMise && system === 'windows' && (
          <Option checked={ownFolder} onChange={setOwnFolder} title="My folder has a space or a letter like é in its name.">
            {ownFolder ? `The tools go to ${OWN_FOLDER} then, which only you can change.` : 'PowerShell shows it, as in PS C:\\Users\\Zoë>. Some tools do not start from there.'}
          </Option>
        )}
        {!hasMise && <a href={MISE_DOCS} target="_blank" rel="noreferrer">Other ways to get it</a>}
      </div>
    </div>
  );
}

function download(name, text) {
  const address = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  Object.assign(document.createElement('a'), { href: address, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(address), 1000);
}

const Download = ({ name, make }) => <button type="button" className="link py-0.5 font-semibold" onClick={() => download(name, make())}>download {name}</button>;

function Share({ address, name, resolved, items, computer, pinned, loading, known, dispatch }) {
  const programs = items.filter(({ get }) => !isFromStore(get.id));
  const hasApps = programs.length < items.length;
  return (
    <section aria-label="Share it" className="mt-6 grid gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <CopyButton text={address} label="Copy link" done="Link copied" className="px-6 py-3" />
        <p className="flex-[1_1_14rem] leading-snug">The link holds the whole setup. Whoever opens it gets the lines for their own system.</p>
      </div>
      <Option checked={pinned.on} onChange={(on) => dispatch({ type: on ? 'pin' : 'unpin', tools: known })} disabled={loading || !pinned.able} title="Same versions for everybody.">
        Writes exact versions into the link, so people who open it next month get what you see today.
        {pinned.never.length > 0 && ` Not for ${listed(pinned.never)}: no single version is available for every computer.`}
        {hasApps && ' Apps always come in their newest version.'}
      </Option>
      {programs.length > 0 && (
        <>
          <p className="leading-snug">
            For a project, <Download name="mise.toml" make={() => projectFile(resolved)} /> into its folder. <span className="text-dim">Everybody who runs <code translate="no" className="code whitespace-nowrap">mise install</code> there gets these tools{hasApps && ', but not the apps'}.</span>
          </p>
          <p className="leading-snug">
            To do without mise, <Download name="environment.yml" make={() => environmentFile(items, name, computer)} /> for conda, mamba or pixi. <span className="text-dim">New releases do not wait 3 days there.</span>
          </p>
        </>
      )}
    </section>
  );
}

function Later({ items, system, ownFolder, hasMise, automatic }) {
  const tools = items.map(toInstall);
  const staying = items.filter(({ tool }) => tool.stays).map(({ tool }) => tool.name);
  const lines = removeTools(tools);
  const hasApps = tools.some(({ id }) => isFromStore(id));
  const removesApps = tools.some(({ id, stays }) => isFromStore(id) && !stays);
  return (
    <details className="mt-6 border-t border-line pt-4">
      <summary className="font-semibold">Update or remove the tools later</summary>
      <div data-system={system} className="mt-4 grid grid-cols-1 gap-6 rounded-md p-5">
        <Step title={automatic ? 'Update everything at once' : 'Update everything'} lines={updateTools(tools, { hasMise })} />
        <div>
          <Step title="Remove these tools" lines={lines} />
          {removesApps && system === 'macos' && <p className="mt-3 leading-snug text-dim">Apps with an installer of their own, such as Zoom, stay. Their makers say how to remove them.</p>}
          {removesApps && system === 'windows' && <p className="mt-3 leading-snug text-dim">Some apps, such as VLC, open a window of their own and wait for you to click through it. If winget does not find an app, remove it in the Windows settings under Apps. You can ignore winget’s advice to review your Path.</p>}
          {staying.length > 0 && <p className={`leading-snug text-dim ${lines.length ? 'mt-3' : ''}`}>{listed(staying)} stays, because other programs may need it by now.</p>}
        </div>
        <div>
          <Step title="Remove mise and every tool it installed" lines={removeMise(system, { ownFolder })} />
          <p className="mt-3 leading-snug text-dim">
            It asks before it deletes anything{hasApps && ', and leaves the apps where they are'}.{' '}
            {system === 'windows' ? `Some folders stay listed in your Path, which does no harm.${ownFolder ? ` An empty ${OWN_FOLDER} stays too, so that nobody else can put programs there.` : ''}` : <>Afterwards, <a href={`${MISE_DOCS}#uninstalling`} target="_blank" rel="noreferrer">take the mise line out of your shell’s startup file</a>.</>}
          </p>
        </div>
      </div>
    </details>
  );
}

/** The yellow side of the page: the setup, as the lines that install it. */
export default function Setup({ setup, resolved, known, dispatch, computer, system, setSystem, chip, setChip, ownFolder, setOwnFolder, now, address, pointed, setPointed, turns }) {
  const [hasMise, setHasMise] = useState(false);
  const [wantsUpdates, setWantsUpdates] = useState(false);
  const automatic = wantsUpdates && !hasMise;
  const items = readyItems(resolved);
  const hasTools = items.some(({ get }) => !isFromStore(get.id));
  const loading = resolved.some(({ state }) => state === 'loading');
  return (
    <section id="setup" tabIndex={-1} aria-label="Your setup" className="case outline-none">
      <div className="pane">
        <div className="gutter pt-7 pb-10">
          <Name setup={setup} dispatch={dispatch} />
          <p role="status" className="leading-snug not-empty:mt-3">{setup.tools.length >= MOST_TOOLS && `A setup holds up to ${MOST_TOOLS} tools, so nothing more can be added.`}</p>
          <div className="mt-7"><SystemTabs name="system" label="Commands for" system={system} setSystem={setSystem} /></div>
          <div data-system={system} className={`grid grid-cols-1 gap-6 rounded-md p-5 ${cornerUnder(system)}`}>
            <GetMise {...{ system, chip, setChip, ownFolder, setOwnFolder, hasMise, setHasMise }} />
            <hr className="border-line" />
            <div>
              <Install {...{ resolved, computer, system, hasMise, automatic, now, dispatch, pointed, setPointed, turns }} />
              {items.length > 0 && (
                <div className="mt-4 grid gap-3 leading-snug">
                  <Sum items={items} />
                  <AboutApps items={items} system={system} />
                  {!hasMise && hasTools && <Option checked={automatic} onChange={setWantsUpdates} title="Keep the tools up to date.">mise then looks for new versions once a day and installs them in the background, after the same 3 days.</Option>}
                  <p className="text-dim">Your terminal may ask whether you really want to paste several lines. If the last one just stands there, press Enter.</p>
                </div>
              )}
            </div>
          </div>
          {setup.tools.length > 0 && <Share {...{ address, resolved, items, computer, loading, known, dispatch }} name={setup.name} pinned={pinning(setup, known)} />}
          {items.length > 0 && <Later {...{ items, system, ownFolder, hasMise, automatic }} />}
        </div>
      </div>
    </section>
  );
}
