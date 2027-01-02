import { NOT_THERE, checkTools, getTools, toInstall } from '../core/commands.js';
import { isFromStore } from '../core/names.js';
import { addUp, readyItems } from '../core/setup.js';
import { isExact } from '../core/versions.js';
import { STORE_NAMES, SYSTEM_NAMES, count, listed, shortVersion, sizeText, versionText } from '../text.js';
import CrossButton from './CrossButton.jsx';
import { Notes, Reason } from './Notes.jsx';
import Step, { Line, SharedLine } from './Step.jsx';

function VersionChoice({ tool, entry, get, computer, onChange }) {
  const exact = isExact(tool, entry.version) && `${versionText(entry.version)} exactly`;
  const version = get.early ? get.version : tool.on[computer].version;
  const newest = version && (isFromStore(get.id) ? shortVersion : versionText)(version);
  if (!tool.lines.length) return <span className="tabular-nums select-none">{exact || newest || 'newest'}</span>;
  return (
    <select aria-label={`Version of ${tool.name}`} value={entry.version ?? ''} onChange={(event) => onChange(event.target.value)} className="choice min-w-0 tabular-nums">
      <option value="">Newest{newest && ` (${newest})`}</option>
      {tool.lines.filter(({ on }) => on[computer]).map(({ line, on }) => (
        <option key={line} value={line}>{line}{line === tool.recommended && ' LTS'}{on[computer].version !== line && ` (${versionText(on[computer].version)})`}</option>
      ))}
      {exact && <option value={entry.version}>{exact}</option>}
    </select>
  );
}

const Remove = ({ name, id, dispatch }) => <CrossButton label={`Remove ${name}`} onClick={() => dispatch({ type: 'remove', ids: [id] })} className="-me-2" />;

/**
 * A chosen tool is its line. What can be changed about it stands beside it, and what to know about it below. One that
 * nobody chose says which other tool needs it.
 */
function ToolLine({ item, line, computer, system, now, dispatch, pointed, setPointed, turns }) {
  const { entry, tool, get, neededBy } = item;
  return (
    <li style={{ '--turn': turns.get(tool.id) }} onPointerEnter={(event) => event.pointerType === 'mouse' && setPointed({ tool })} onPointerLeave={() => setPointed(undefined)}
      className={`typed -mx-2 rounded px-2 ${pointed?.tool?.id === tool.id ? 'bg-hover' : ''}`}>
      <div className="flex flex-wrap items-end justify-end gap-x-3 text-[0.9375rem]">
        <SharedLine>{line}</SharedLine>
        {/* Where it gets a row of its own, it is closer to its line than to the next one. */}
        <span className="-mt-2 flex min-h-8 max-w-full items-center gap-1.5 leading-[1.375rem]">
          {neededBy ? <span className="whitespace-nowrap text-dim select-none">{neededBy} needs it</span> : (
            <>
              <VersionChoice {...{ tool, entry, get, computer }} onChange={(version) => dispatch({ type: 'version', id: entry.id, version })} />
              <Remove name={tool.name} id={entry.id} dispatch={dispatch} />
            </>
          )}
        </span>
      </div>
      <div className="grid gap-0.5 pe-8 pb-1.5 text-sm leading-snug text-dim empty:hidden"><Notes {...{ item, system, now, dispatch }} /></div>
    </li>
  );
}

const MOST_NAMED = 3;

/** The end of the list, and of what the terminal says: people see there whether it worked. */
function Checks({ lines, items }) {
  const isApp = ({ get }) => isFromStore(get.id);
  const signs = [!items.every(isApp) && `a tool says “${NOT_THERE.tool}”`, items.some(isApp) && `an app says “${NOT_THERE.app}”`].filter(Boolean);
  const hidden = items.filter(({ get }) => get.hidden).map(({ tool }) => tool.name);
  return lines.map((line, i) => (
    <li key={line}>
      <Line className="py-[0.3125rem]">{line}</Line>
      {i === lines.length - 1 && (
        <p className="pe-8 pb-1.5 text-sm leading-snug text-dim">
          {lines.length > 1 ? 'These only check' : 'This only checks'} that everything is there. If {signs.join(' or ')}, paste its line again.
          {hidden.length > 0 && ` An old version of winget calls ${hidden.length > MOST_NAMED ? `${hidden.length} of these` : listed(hidden)} “${NOT_THERE.app}” even when ${hidden.length === 1 ? 'it is' : 'they are'} there.`}
        </p>
      )}
    </li>
  ));
}

function LeftOut({ items, computer, system, dispatch }) {
  return (
    <section aria-label="Without a line" className="mt-3 border-t border-line pt-2 text-[0.9375rem]">
      <ul>
        {items.map((item) => (
          <li key={item.entry.id} className="flex items-center justify-between gap-3">
            <p className="min-w-0 break-words text-dim"><b translate="no" className="font-semibold text-ink">{item.tool?.name ?? item.entry.id}</b> <Reason {...{ item, computer, system }} /></p>
            <Remove name={item.tool?.name ?? item.entry.id} id={item.entry.id} dispatch={dispatch} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What all of it comes to, to know before pasting it. Of apps nobody knows the size, and AboutApps says the rest. */
export function Sum({ items }) {
  const { tools, others, size, unchecked, unknown } = addUp(items);
  const all = tools + others;
  return (
    <p className="empty:hidden">
      {others > 0 && <><b className="font-semibold">{count(others, 'other package')}</b> {others === 1 ? 'comes' : 'come'} along. </>}
      {size > 0 && <>{unknown > 0 ? 'More than' : 'Up to'} <b className="font-semibold">{sizeText(size)}</b> to download. </>}
      {unchecked > 0 && all > 1 && <>For {unchecked} of these {all} there is no vulnerability data.</>}
    </p>
  );
}

const FLATPAK = 'https://flatpak.org/setup/';

/** What is different about apps. They come from elsewhere, so nothing of what the page promises for tools holds for them. */
export function AboutApps({ items, system }) {
  const names = items.filter(({ get }) => isFromStore(get.id)).map(({ tool }) => tool.name);
  if (!names.length) return null;
  const isOne = names.length === 1;
  return (
    <p>
      <b className="font-semibold">{names.length > MOST_NAMED ? count(names.length, 'app') : listed(names)}</b> {isOne ? 'comes' : 'come'} from {STORE_NAMES[system]}: always the newest version, with no 3 days of waiting and no vulnerability check.
      {system === 'windows' && ` Windows may ask for permission, and the ${isOne ? 'licence is' : 'licences are'} accepted for you.`}
      {system === 'macos' && ' Your Mac may ask for your password.'}
      {system === 'linux' && <> You need <a href={FLATPAK} target="_blank" rel="noreferrer">Flatpak</a> first.</>}
    </p>
  );
}

export default function Install({ resolved, computer, system, hasMise, automatic, ...row }) {
  const ready = readyItems(resolved);
  const others = resolved.filter(({ state }) => state !== 'ready');
  const tools = ready.map(toInstall);
  const lines = getTools(tools, { hasMise, automatic });
  const settings = lines.slice(0, lines.length - ready.length);
  const checks = checkTools(tools, { hasMise });
  return (
    <Step title={hasMise ? 'Install your tools' : 'Then, in a new window, install your tools'} lines={[...lines, ...checks]}>
      {ready.length > 0 && (
        <ul>
          {settings.map((line) => <li key={line}><Line className="py-[0.3125rem]">{line}</Line></li>)}
          {ready.map((item, i) => <ToolLine key={item.entry.id} {...{ item, computer, system }} line={lines[settings.length + i]} {...row} />)}
          <Checks lines={checks} items={ready} />
        </ul>
      )}
      {!ready.length && others.length > 0 && !others.some(({ state }) => state === 'loading' || state === 'there') && <p className="leading-snug text-dim">Nothing in this setup can be installed on {SYSTEM_NAMES[system]} with a command.</p>}
      {!resolved.length && (
        <><p className="leading-snug">Pick a tool and its line appears here. Node.js, for example, adds this one:</p><Line className="mt-2 opacity-75">mise use -g node@26</Line></>
      )}
      {others.length > 0 && <LeftOut items={others} {...{ computer, system }} dispatch={row.dispatch} />}
    </Step>
  );
}
