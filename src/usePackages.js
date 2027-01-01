import { useEffect, useState } from 'react';
import written from '../data/tools.json';
import { OutdatedPage, allTools, byId, checkFormat, popularTools } from './core/catalog.js';
import { prepare } from './core/search.js';

async function getList(name, signal) {
  // index.html asks for the small list ahead of time. A browser only uses that answer if this asks in the same way, and
  // Safari not even then if index.html says "crossorigin". For files of our own, asking like this changes nothing else.
  const response = await fetch(new URL(`data/${name}.json`, document.baseURI), { signal, mode: 'no-cors', credentials: 'include' });
  if (!response.ok) throw new Error(`${name} answered with ${response.status}`);
  return checkFormat(await response.json());
}

/** People type while the big lists arrive. Between two steps that take a moment, the page can answer them. */
const pause = () => new Promise((resolve) => { setTimeout(resolve); });

/** The tools, and what it takes to find them by one of their names or with the search. */
async function ready(tools) {
  const known = byId(tools);
  await pause();
  return { tools, known, prepared: prepare(tools) };
}

export async function getPopular(signal) {
  const list = await getList('popular', signal);
  const popular = popularTools(written, list);
  return { ...(await ready(popular)), popular, made: list.made * 1000, total: list.total };
}

async function getAll(popular, signal) {
  const lists = await Promise.all(['packages', 'apps'].map((name) => getList(name, signal)));
  await pause();
  const tools = allTools(popular, ...lists);
  await pause();
  return ready(tools);
}

const NOTHING_YET = { popular: [], tools: [], known: new Map(), prepared: [] };

/**
 * The well-known tools come at once, in a small file. Everything else is ten times as much to load as the rest of the
 * page, so it only comes when somebody needs it: "wantsAll" says that they search or import, and "names" are the tools
 * in their setups. What comes along with everything else is in one more file for each kind of computer. Without it the
 * page still works, and says that this part is not known.
 *
 * The small list is on its way before the page is drawn: "first" has it, or at least the promise of it.
 */
export function usePackages(computer, { first, wantsAll, names }) {
  const [start, setStart] = useState(first.list ?? NOTHING_YET);
  const [all, setAll] = useState();
  const [along, setAlong] = useState({});
  const [problem, setProblem] = useState();
  const [attempt, setAttempt] = useState(0);

  const { popular } = start;
  const complete = Boolean(all);
  const started = popular.length > 0;
  const needsAll = started && !complete && (wantsAll || names.some((id) => !start.known.has(id)));

  useEffect(() => {
    if (started) return undefined;
    const stop = new AbortController();
    (attempt ? getPopular(stop.signal) : first.coming).then(setStart, (error) => stop.signal.aborted || setProblem(error));
    return () => stop.abort();
  }, [started, attempt, first]);

  useEffect(() => {
    if (!needsAll) return undefined;
    const stop = new AbortController();
    getAll(popular, stop.signal).then(setAll, (error) => stop.signal.aborted || setProblem(error));
    return () => stop.abort();
  }, [needsAll, popular, attempt]);

  useEffect(() => {
    if (!complete || along[computer]) return undefined;
    const stop = new AbortController();
    getList(`along-${computer}`, stop.signal).then((list) => setAlong((before) => ({ ...before, [computer]: list })), () => {});
    return () => stop.abort();
  }, [complete, along, computer]);

  function retry() {
    if (problem instanceof OutdatedPage) window.location.reload();
    setProblem(undefined);
    setAttempt((number) => number + 1);
  }

  return { ...start, ...all, complete, along, failed: Boolean(problem), retry };
}
