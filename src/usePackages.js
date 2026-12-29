import { useEffect, useMemo, useState } from 'react';
import written from '../data/tools.json';
import { allTools, byId, checkFormat, popularTools } from './core/catalog.js';

async function getList(name, signal) {
  const response = await fetch(new URL(`data/${name}.json`, document.baseURI), { signal });
  if (!response.ok) throw new Error(`${name} answered with ${response.status}`);
  return checkFormat(await response.json());
}

const NOTHING = { popular: [], tools: [], complete: false, failed: false };

/**
 * The well-known tools first, from a small file, and then everything else. What comes along with everything else is
 * in one more file for each kind of computer. Without it the page still works, and says that this part is not known.
 */
export function usePackages(computer) {
  const [state, setState] = useState(NOTHING);
  const [along, setAlong] = useState({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const stop = new AbortController();
    async function load() {
      const first = await getList('popular', stop.signal);
      const popular = popularTools(written, first);
      const about = { popular, made: first.made * 1000, total: first.total, failed: false };
      setState({ ...about, tools: popular, complete: false });
      const [rest, apps] = await Promise.all([getList('packages', stop.signal), getList('apps', stop.signal)]);
      setState({ ...about, tools: allTools(popular, rest, apps), complete: true });
    }
    load().catch(() => {
      if (!stop.signal.aborted) setState((before) => ({ ...before, failed: true }));
    });
    return () => stop.abort();
  }, [attempt]);

  useEffect(() => {
    if (!state.complete || along[computer]) return undefined;
    const stop = new AbortController();
    getList(`along-${computer}`, stop.signal).then((list) => setAlong((before) => ({ ...before, [computer]: list })), () => {});
    return () => stop.abort();
  }, [state.complete, along, computer]);

  const known = useMemo(() => byId(state.tools), [state.tools]);
  return { ...state, along, known, retry: () => setAttempt((number) => number + 1) };
}
