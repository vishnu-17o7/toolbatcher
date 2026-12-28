import { useEffect, useMemo, useState } from 'react';
import written from '../data/tools.json';
import { allTools, byId, popularTools } from './core/catalog.js';

async function getList(name, signal) {
  const response = await fetch(new URL(`data/${name}`, document.baseURI), { signal });
  if (!response.ok) throw new Error(`${name} answered with ${response.status}`);
  return response.json();
}

const NOTHING = { popular: [], tools: [], complete: false, failed: false };

/** The well-known tools first, from a small file, and then everything else. */
export function usePackages() {
  const [state, setState] = useState(NOTHING);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const stop = new AbortController();
    async function load() {
      const first = await getList('popular.json', stop.signal);
      const popular = popularTools(written, first);
      const about = { popular, made: first.made * 1000, total: first.total, failed: false };
      setState({ ...about, tools: popular, complete: false });
      const rest = await getList('packages.json', stop.signal);
      setState({ ...about, tools: allTools(popular, rest), complete: true });
    }
    load().catch(() => {
      if (!stop.signal.aborted) setState((before) => ({ ...before, failed: true }));
    });
    return () => stop.abort();
  }, [attempt]);

  const known = useMemo(() => byId(state.tools), [state.tools]);
  return { ...state, known, retry: () => setAttempt((number) => number + 1) };
}
