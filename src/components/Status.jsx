import { DAY } from '../core/list.js';
import { lookAt } from '../core/catalog.js';
import { entryFor } from '../core/setup.js';
import { COMPUTER_NAMES, afterName, ago, daysAgo } from '../text.js';
import Check, { SizeLabel, SystemsLabel } from './Check.jsx';
import { Alarm, Hint } from './icons.jsx';

/** What the page knows about the tool or kit that somebody is looking at. Screen readers get it with the word itself. */
function About({ pointed: { kit, tool }, packages, chosen, computer, now }) {
  const get = tool ? lookAt(tool, chosen.get(tool.id) ?? entryFor(tool), computer, packages.along, now) : {};
  return (
    <>
      <span className="block truncate"><b translate={tool && 'no'} className="font-semibold">{(kit ?? tool).name}</b>{afterName(kit ?? tool)}</span>
      {/* One line high: what does not fit on it is left out as a whole. */}
      <span className={`flex h-lh gap-x-5 overflow-hidden whitespace-nowrap text-dim ${tool ? 'flex-wrap' : ''}`}>
        {kit && <span className="truncate">{kit.tools.map((id) => packages.known.get(id)?.name ?? id).join(', ')}</span>}
        {tool && !get.missing && <Check {...get} />}
        <SizeLabel along={get.along} />
        {tool && <SystemsLabel on={tool.on} />}
        {get.day !== undefined && <span>Released {daysAgo(get.day, now)}</span>}
      </span>
    </>
  );
}

/**
 * The bar at the bottom of the window, as editors have one. It says how old the list is until something is pointed at.
 * Both texts lie in the same place, so that the bar keeps its height when one takes the place of the other.
 */
export default function Status({ pointed, packages, chosen, computer, now }) {
  const { made, popular } = packages;
  const old = made && now - made > DAY;
  const missing = popular.some((tool) => tool.group && !tool.link && !tool.on[computer]);
  return (
    <div className="status -mx-3 mt-auto px-3 pt-6 lg:floor">
      <div className="grid min-h-[calc(2lh+1.5rem+1px)] grid-cols-1 border-t border-line bg-ground py-3 text-[0.9375rem] leading-snug *:[grid-area:1/1]">
        {pointed && <p aria-hidden="true" className="max-lg:hidden"><About {...{ pointed, packages, chosen, computer, now }} /></p>}
        <p className={`text-dim ${pointed ? 'lg:pointer-events-none lg:opacity-0' : ''}`}>
          {made && <span className={`block ${old ? 'font-semibold text-alarm' : ''}`}>Versions checked {ago(made, now)}.{old && ' Newer ones may be out.'}</span>}
          {' '}<span className="text-alarm"><Alarm /></span> Known vulnerabilities, or <Hint /> in something it brings along.{missing && ` Crossed out: not available for ${COMPUTER_NAMES[computer]}.`}
        </p>
      </div>
    </div>
  );
}
