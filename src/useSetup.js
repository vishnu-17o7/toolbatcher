import { useEffect, useReducer, useState } from 'react';
import { change } from './core/setup.js';
import { readLink, writeLink } from './core/share.js';

const MINE = 'toolbatcher-link';

/** Remembers which link this tab made. Some browsers forbid storing anything, and then nothing is remembered. */
const mine = {
  is(link) {
    try {
      return window.sessionStorage.getItem(MINE) === link;
    } catch {
      return false;
    }
  },
  set(link) {
    try {
      window.sessionStorage.setItem(MINE, link);
    } catch {
      // The notice about links from other people shows once more after a reload.
    }
  },
};

/** A link from somebody else deserves a second look. Reloading your own page does not. */
function readAddress() {
  const { refused, ...setup } = readLink(window.location.hash);
  const foreign = (setup.tools.length || refused) && !mine.is(window.location.hash);
  return { setup, notice: foreign ? { refused, name: setup.name, count: setup.tools.length } : undefined };
}

/** The setup lives in the address, so copying the address is all it takes to share it. */
export function useSetup() {
  const [start] = useState(readAddress);
  const [setup, dispatch] = useReducer(change, start.setup);
  const [notice, setNotice] = useState(start.notice);

  useEffect(() => {
    const link = writeLink(setup);
    if (link === window.location.hash) return;
    if (!notice) mine.set(link);
    window.history.replaceState(null, '', link || window.location.pathname + window.location.search);
  }, [setup, notice]);

  useEffect(() => {
    const open = () => {
      const { setup: other, notice: about } = readAddress();
      dispatch({ type: 'open', setup: other });
      setNotice(about);
    };
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, []);

  const accept = () => {
    mine.set(writeLink(setup));
    setNotice(undefined);
  };
  return { setup, dispatch, notice, accept };
}
