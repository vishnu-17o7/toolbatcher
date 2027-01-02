import { useMemo, useState } from 'react';
import { lookAt } from '../core/catalog.js';
import { CONDA_FORGE, isFromStore } from '../core/names.js';
import { entryFor } from '../core/setup.js';
import { count, daysAgo } from '../text.js';
import Check, { KindLabel, SizeLabel, SystemsLabel } from './Check.jsx';
import { Version } from './Word.jsx';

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

/** The name of an app in its registry says who made it: "Microsoft.PowerToys". */
const sourceOf = ({ id }) => (isFromStore(id) ? id.slice(id.indexOf(':') + 1) : id.startsWith(CONDA_FORGE) ? 'From conda-forge' : 'From mise');

function Row({ tool, entry, source, toggle, computer, along, now }) {
  const get = lookAt(tool, entry ?? entryFor(tool), computer, along, now);
  return (
    <li>
      <button type="button" aria-pressed={Boolean(entry)} onClick={() => toggle(tool, !entry)} className="grid w-full items-baseline gap-x-6 gap-y-1 border-t border-line py-3 text-start sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_15rem]">
        <span className={`word -ms-2 justify-self-start break-words ${entry ? 'on' : ''}`}><span translate="no">{tool.name}</span><Version {...get} /></span>
        <span className="leading-snug">
          {tool.about}
          <span className="flex flex-wrap gap-x-3 text-[0.9375rem] text-dim empty:hidden"><KindLabel kind={tool.kind} />{source && <span className="break-all">{source}</span>}<SystemsLabel on={tool.on} /></span>
        </span>
        <span className="flex flex-wrap gap-x-3 text-[0.9375rem] leading-snug empty:hidden sm:col-start-2 xl:col-start-3 xl:flex-col">
          {!get.missing && <Check {...get} />}
          {get.day !== undefined && <span className="text-dim">Released {daysAgo(get.day, now)}</span>}
          <SizeLabel along={get.along} />
        </span>
      </button>
    </li>
  );
}

export default function Results({ found, query, complete, failed, suggestion, setQuery, tools, chosen, ...row }) {
  const [more, setMore] = useState({ query, pages: 1 });
  const shown = PAGE * (more.query === query ? more.pages : 1);
  const shared = useMemo(() => sharedNames(tools), [tools]);
  const rest = found.length - shown;
  return (
    <section aria-label="Search results">
      <p role="status" className="pb-3 text-dim">
        {found.length ? `${count(found.length, 'result')} for “${query}”.` : `Nothing found for “${query}”.`}
        {!complete && !failed && ' Still loading the full list…'}
      </p>
      {!found.length && complete && (
        <p>
          {suggestion
            ? <>Did you mean <button type="button" onClick={() => setQuery(suggestion.name)} translate="no" className="link font-semibold">{suggestion.name}</button>?</>
            : 'ToolBatcher knows what is in mise, conda-forge, winget and Homebrew’s list of Mac apps.'}
        </p>
      )}
      <ul>
        {found.slice(0, shown).map((tool) => <Row key={tool.id} tool={tool} entry={chosen.get(tool.id)} source={shared.has(tool.name.toLowerCase()) && sourceOf(tool)} {...row} />)}
      </ul>
      {rest > 0 && <button type="button" onClick={() => setMore({ query, pages: shown / PAGE + 1 })} className="button quiet mt-3 mb-6">Show {Math.min(rest, PAGE)} more</button>}
    </section>
  );
}
