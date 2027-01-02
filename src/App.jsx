import { useEffect, useMemo, useState } from 'react';
import Explained from './components/Explained.jsx';
import Failed from './components/Failed.jsx';
import ImportDialog from './components/ImportDialog.jsx';
import Picker from './components/Picker.jsx';
import Setup from './components/Setup.jsx';
import { Mark } from './components/icons.jsx';
import { resolve } from './core/setup.js';
import { MOST_TOOLS, writeLink } from './core/share.js';
import { REPOSITORY, afterName, count } from './text.js';
import { useComputer } from './useComputer.js';
import { useKept } from './useKept.js';
import { usePackages } from './usePackages.js';
import { useSetup } from './useSetup.js';

const NOBODY = new Map();

/** A link to a part of the page. The address after the # holds the setup, so the browser must not change it. */
function Jump({ to, ...more }) {
  const go = (event) => {
    event.preventDefault();
    const part = document.getElementById(to);
    part.focus({ preventScroll: true });
    part.scrollIntoView();
  };
  return <a href={`#${to}`} onClick={go} {...more} />;
}

function Header() {
  return (
    <header className="gutter flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pt-7 [grid-area:head]">
      <a href="./" translate="no" className="flex items-center gap-2.5 text-xl font-extrabold no-underline [font-stretch:108%]"><Mark className="size-8" />ToolBatcher</a>
      <nav className="flex gap-6 text-dim">
        <Jump to="how" className="hidden hover:text-ink min-[26rem]:inline">How it works</Jump>
        <a href={REPOSITORY} target="_blank" rel="noreferrer" className="hover:text-ink">Source code</a>
      </nav>
    </header>
  );
}

function Notice({ notice: { name, count: number, refused }, accept }) {
  return (
    <aside aria-label="About this link" className="gutter flex flex-wrap items-center gap-x-8 gap-y-3 bg-black py-4 text-white [--color-ink:#fff]">
      <p className="flex-[1_1_20rem] leading-snug">
        <strong className="font-semibold">You opened a setup{name && <> called “{name}”</>} with {count(number, 'tool')}.</strong>{' '}
        Anybody can make such a link, so look through the list before you run the commands.
        {refused > 0 && ` ${count(refused, 'entry was', 'entries were')} not a tool name and ${refused === 1 ? 'was' : 'were'} left out.`}
      </p>
      <button type="button" onClick={accept} className="button [--color-ground:#000] [--color-ink:var(--color-case)]">I have looked</button>
    </aside>
  );
}

/** In a narrow window the setup is below all the tools. This stays in reach until the setup itself comes up. */
function Bar({ number, pointed }) {
  const about = number < MOST_TOOLS ? pointed?.tool ?? pointed?.kit : undefined;
  return (
    <div className="floor z-10 lg:hidden">
      <div className="case gutter flex items-center justify-between gap-4 border-t-2 border-ink pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {/* As high as two lines, so that the bar does not grow when the name of a tool comes in. */}
        <p className="flex min-h-11 min-w-0 flex-col justify-center leading-snug">
          <b className="font-semibold">{number ? count(number, 'tool') : 'Pick a tool'}</b>
          {about && <span aria-hidden="true" className="block truncate text-sm">{about.name}{afterName(about, ': ')}</span>}
          {number >= MOST_TOOLS && <span aria-hidden="true" className="block text-sm">The setup is full.</span>}
        </p>
        <Jump to="setup" className="button shrink-0 no-underline">See the lines</Jump>
      </div>
    </div>
  );
}

export default function App({ first }) {
  const { computer, ...own } = useComputer();
  const { system, ownFolder } = own;
  const { setup, dispatch, notice, accept, open } = useSetup();
  const kept = useKept();
  const names = useMemo(() => [setup, ...kept].flatMap(({ tools }) => tools.map(({ id }) => id)), [setup, kept]);
  const [wantsAll, setWantsAll] = useState(false);
  const packages = usePackages(computer, { first, wantsAll, names });
  const [pointed, setPointed] = useState();
  const [turns, setTurns] = useState(NOBODY);
  const [importing, setImporting] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  function openImport() {
    setWantsAll(true);
    setImporting(true);
  }

  const { known, complete, along } = packages;
  const resolved = useMemo(() => resolve(setup, known, computer, { complete, along, now }), [setup, known, computer, complete, along, now]);
  const address = new URL(writeLink(setup) || '#', window.location.href).href;
  const shared = { packages, setup, dispatch, computer, now, pointed, setPointed, turns };

  return (
    <>
      <Jump to="setup" className="button absolute top-2 left-2 z-20 -translate-y-20 focus:translate-y-0">Skip to your setup</Jump>
      {notice && <Notice notice={notice} accept={accept} />}
      <div className="panes">
        <Header />
        <main className="contents">
          <div className="pick">
            <div className="gutter">
              <div className="column">
                <h1 className="headline mt-10 leading-[1.04] font-bold tracking-[-0.022em] lg:mt-12">
                  <span>Pick your tools.</span> <span>Get the lines that install them.</span>
                </h1>
                <p className="mt-3 text-lg leading-snug text-dim">Command-line tools and apps, on Windows, macOS and Linux. Share the link and everybody gets the same setup.</p>
                {packages.failed && <Failed packages={packages} className="mt-6" />}
                <Picker {...shared} {...{ kept, open, setTurns, openImport }} loadAll={() => setWantsAll(true)} />
              </div>
            </div>
            <Bar number={setup.tools.length} pointed={pointed} />
          </div>
          <Setup {...shared} {...own} {...{ resolved, known, address }} />
          <Explained {...{ system, ownFolder }} />
        </main>
        <footer className="gutter pb-8 text-[0.9375rem] text-dim [grid-area:foot]">
          <p className="border-t border-line pt-4">Made from the open data of conda-forge, mise, winget, Homebrew, Flathub and OSV.</p>
        </footer>
      </div>
      {importing && <ImportDialog close={() => setImporting(false)} {...{ packages, setup, dispatch, system }} />}
    </>
  );
}
