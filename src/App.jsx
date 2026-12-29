import { useEffect, useMemo, useState } from 'react';
import Explained from './components/Explained.jsx';
import ImportDialog from './components/ImportDialog.jsx';
import Picker from './components/Picker.jsx';
import Setup from './components/Setup.jsx';
import { Mark } from './components/icons.jsx';
import { resolve } from './core/setup.js';
import { writeLink } from './core/share.js';
import { REPOSITORY, count } from './text.js';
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
    <header className="gutter flex items-center justify-between gap-6 pt-7 [grid-area:head]">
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

function Failed({ packages }) {
  return (
    <p role="alert" className="mt-6 rounded-md border-2 border-alarm px-4 py-3">
      {packages.popular.length ? 'The full package list could not be loaded, so only well-known tools are shown.' : 'The package list could not be loaded.'}{' '}
      <button type="button" onClick={packages.retry} className="link font-semibold">Try again</button>
    </p>
  );
}

/** In a narrow window the setup is below all the tools. This stays in reach until the setup itself comes up. */
function Bar({ number, pointed }) {
  const about = pointed?.tool ?? pointed?.kit;
  return (
    <div className="case gutter sticky bottom-0 z-10 flex items-center justify-between gap-4 border-t-2 border-ink pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
      <p className="min-w-0 leading-snug">
        <b className="font-semibold">{number ? count(number, 'tool') : 'Pick a tool to start'}</b>
        {about && <span aria-hidden="true" className="block truncate text-sm">{about.name}: {about.about}</span>}
      </p>
      <Jump to="setup" className="button shrink-0 no-underline">See the lines</Jump>
    </div>
  );
}

export default function App() {
  const { system, setSystem, chip, setChip, computer } = useComputer();
  const packages = usePackages(computer);
  const { setup, dispatch, notice, accept, open } = useSetup();
  const kept = useKept();
  const [pointed, setPointed] = useState();
  const [turns, setTurns] = useState(NOBODY);
  const [importing, setImporting] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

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
                  <span>Pick your <span className="whitespace-nowrap">command-line</span> tools.</span> <span>Get the lines that install them.</span>
                </h1>
                <p className="mt-3 text-lg leading-snug text-dim">On Windows, macOS and Linux. Share the link and everybody gets the same setup.</p>
                {packages.failed && <Failed packages={packages} />}
                <Picker {...shared} {...{ kept, open, setTurns }} openImport={() => setImporting(true)} />
              </div>
            </div>
            <Bar number={setup.tools.length} pointed={pointed} />
          </div>
          <Setup {...shared} {...{ resolved, known, system, setSystem, chip, setChip, address }} />
          <Explained system={system} />
        </main>
        <footer className="gutter pb-8 text-[0.9375rem] text-dim [grid-area:foot]">
          <p className="border-t border-line pt-4">Made from the open data of conda-forge, mise and OSV.</p>
        </footer>
      </div>
      {importing && <ImportDialog close={() => setImporting(false)} packages={packages} dispatch={dispatch} system={system} />}
    </>
  );
}
