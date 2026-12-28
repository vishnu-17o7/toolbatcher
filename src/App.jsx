import { useEffect, useMemo, useState } from 'react';
import ImportDialog from './components/ImportDialog.jsx';
import Picker from './components/Picker.jsx';
import Ticket from './components/Ticket.jsx';
import { DAY } from './core/list.js';
import { resolve } from './core/setup.js';
import { writeLink } from './core/share.js';
import { REPOSITORY, ago, count, guessSystem } from './text.js';
import { usePackages } from './usePackages.js';
import { useSetup } from './useSetup.js';

function Header() {
  return (
    <header className="flex items-center justify-between gap-4 border-b border-line py-4">
      <a href="./" className="flex items-center gap-3">
        <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg border border-amber font-display text-amber">TB</span>
        <span className="leading-tight">
          <span className="block font-semibold tracking-wide">ToolBatcher</span>
          <span className="hidden text-xs tracking-wider text-dim min-[24rem]:block">trusted install plans</span>
        </span>
      </a>
      <nav className="flex gap-4 text-sm whitespace-nowrap text-dim sm:gap-6">
        <a href="#how" onClick={(event) => { event.preventDefault(); document.getElementById('how').scrollIntoView(); }} className="hidden hover:text-amber min-[24rem]:inline">How it works</a>
        <a href={REPOSITORY} target="_blank" rel="noreferrer" className="hover:text-amber">Source code</a>
      </nav>
    </header>
  );
}

function Notice({ notice, accept }) {
  const { name, count: number, refused } = notice;
  return (
    <aside className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-amber bg-dusk px-5 py-4">
      <p className="min-w-60 flex-1">
        <strong className="font-semibold">You opened a setup{name && <> called “{name}”</>} with {count(number, 'tool')}.</strong>{' '}
        <span className="text-dim">
          Anybody can make such a link, so look through the list before you run the commands.
          {refused > 0 && ` ${count(refused, 'entry was', 'entries were')} not a tool name and ${refused === 1 ? 'was' : 'were'} left out.`}
        </span>
      </p>
      <button type="button" onClick={accept} className="rounded-md border border-amber px-4 py-2 text-sm font-medium text-amber hover:bg-amber hover:text-night">I have looked</button>
    </aside>
  );
}

function Failed({ packages }) {
  return (
    <p role="alert" className="rounded-xl border border-danger bg-dusk px-5 py-4">
      {packages.popular.length ? 'The full package list could not be loaded, so only well-known tools are shown.' : 'The package list could not be loaded.'}{' '}
      <button type="button" onClick={packages.retry} className="text-amber underline underline-offset-4">Try again</button>
    </p>
  );
}

const ANSWERS = [
  ['What runs on your computer', 'Only the lines you see. They tell mise, an open-source installer, which tools to fetch. ToolBatcher has no script, no account and no server of its own.'],
  ['Where the tools come from', 'From conda-forge, a public collection where volunteers review each new package, and from the projects’ own releases as mise lists them. Sources where anybody can publish an install script, such as npm, are switched off.'],
  ['What is checked', 'Every hour the page takes in new versions and looks them up in OSV, a public list of known vulnerabilities. “Not checked” means that OSV has nothing about a package, not that it is safe.'],
  ['What it cannot do', 'It installs command-line tools, not apps with windows. On Windows, a program that was already installed for all users keeps running instead of the one from here until you remove it.'],
  ['Which computers', 'The versions shown are for 64-bit Intel and AMD computers with Windows or Linux, and for Macs with Apple silicon.'],
];

function HowItWorks() {
  return (
    <section id="how" aria-labelledby="how-title" className="grid gap-6 border-t border-line pt-10 lg:col-span-2 lg:grid-cols-[15rem_1fr]">
      <h2 id="how-title" className="font-display text-3xl leading-tight">How it <span className="text-amber">works</span></h2>
      <dl className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
        {ANSWERS.map(([title, text]) => (
          <div key={title}>
            <dt className="font-medium">{title}</dt>
            <dd className="mt-1 text-dim">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function ListAge({ made, now }) {
  if (!made) return null;
  const old = now - made > DAY;
  return <p className={old ? 'text-warning' : ''}>Versions checked {ago(made, now)}.{old && ' Newer ones may be out.'}</p>;
}

export default function App() {
  const packages = usePackages();
  const { setup, dispatch, notice, accept } = useSetup();
  const [system, setSystem] = useState(() => guessSystem(window.navigator));
  const [importing, setImporting] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const resolved = useMemo(() => resolve(setup, packages.known, system, packages.complete), [setup, packages.known, packages.complete, system]);
  const address = new URL(writeLink(setup) || '#', window.location.href).href;
  const number = setup.tools.length;

  return (
    <div className="mx-auto max-w-[80rem] px-4 pb-28 sm:px-8 lg:pb-12">
      <Header />
      <main className="grid gap-x-12 gap-y-12 pt-8 lg:grid-cols-[minmax(0,1fr)_26rem] lg:pt-12">
        <div className="grid min-w-0 content-start gap-8 lg:gap-10">
          <div>
            <h1 className="font-display text-4xl leading-[1.08] tracking-tight sm:text-5xl xl:text-[3.4rem]">Pick your tools once. <span className="block text-amber">Install them on any computer.</span></h1>
            <p className="mt-4 max-w-2xl text-lg text-dim">Choose command-line tools, then paste the commands on Windows, macOS or Linux. Share the link and everybody else gets the same setup.</p>
          </div>
          {notice && <Notice notice={notice} accept={accept} />}
          {packages.failed && <Failed packages={packages} />}
          <Picker {...{ packages, setup, dispatch, system, now }} openImport={() => setImporting(true)} />
        </div>
        <div className="scroll-dark min-w-0 self-start lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto lg:rounded-2xl">
          <Ticket {...{ setup, resolved, dispatch, system, setSystem, now, address }} known={packages.known} />
        </div>
        <HowItWorks />
      </main>
      <footer className="mt-12 flex flex-wrap justify-between gap-x-8 gap-y-2 border-t border-line pt-5 text-sm text-dim">
        <p>Made from the open data of conda-forge, mise and OSV.</p>
        <ListAge made={packages.made} now={now} />
      </footer>
      {number > 0 && (
        <div className="fixed inset-x-0 bottom-0 flex items-center justify-between gap-4 border-t border-crease bg-paper px-4 py-3 text-ink lg:hidden">
          <span className="font-medium">{count(number, 'tool')}</span>
          <button type="button" onClick={() => document.getElementById('commands').scrollIntoView()} className="rounded-md bg-ink px-4 py-2 text-sm font-medium text-paper">See the commands</button>
        </div>
      )}
      {importing && <ImportDialog close={() => setImporting(false)} packages={packages} dispatch={dispatch} system={system} />}
    </div>
  );
}
