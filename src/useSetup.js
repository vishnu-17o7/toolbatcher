import { useCallback, useEffect, useReducer, useState } from 'react';
import { forget, keep, withoutTwins } from './core/kept.js';
import { change } from './core/setup.js';
import { readLink, writeLink } from './core/share.js';
import { changeKept } from './useKept.js';

/** A link from somebody else deserves a second look. One that this browser remembers does not. */
function readAddress() {
  const { refused, ...setup } = readLink(window.location.hash);
  const known = changeKept(withoutTwins).find(({ link }) => link === writeLink(setup));
  if (known && !refused) return { setup: { ...setup, id: known.id } };
  const isForeign = setup.tools.length > 0 || refused > 0;
  return { setup, notice: isForeign ? { refused, name: setup.name, count: setup.tools.length } : undefined };
}

/** The setup lives in the address, so copying the address is all it takes to share it. */
export function useSetup() {
  const [start] = useState(readAddress);
  const [setup, act] = useReducer(change, start.setup);
  const [notice, setNotice] = useState(start.notice);
  const dispatch = useCallback((action) => act({ ...action, at: Date.now() }), []);

  useEffect(() => {
    const link = writeLink(setup);
    if (link !== window.location.hash) window.history.replaceState(null, '', link || window.location.pathname + window.location.search);
    if (notice || setup.id === undefined) return;
    changeKept((kept) => (setup.tools.length ? keep(kept, setup, Date.now()) : forget(kept, setup.id)));
  }, [setup, notice]);

  const open = useCallback(({ setup: other, notice: about }) => {
    dispatch({ type: 'open', setup: other });
    setNotice(about);
  }, [dispatch]);

  useEffect(() => {
    const follow = () => open(readAddress());
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, [open]);

  const accept = () => {
    dispatch({ type: 'accept' });
    setNotice(undefined);
  };
  return { setup, dispatch, notice, accept, open };
}
