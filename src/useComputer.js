import { useEffect, useState } from 'react';
import { CHIPS, computerWith } from './core/list.js';
import { read, write } from './storage.js';
import { guessChip, guessSystem } from './text.js';

const OWN_FOLDER = 'toolbatcher-own-folder';

/**
 * Whose commands are shown: a system, and which chip the computer has. Browsers tell the system. Only some of them
 * tell the chip, a moment later, so until then and in all others it is the usual one. Whether mise got a folder of its
 * own is remembered, because the lines that remove it depend on that much later.
 */
export function useComputer() {
  const [own] = useState(() => guessSystem(window.navigator));
  const [system, setSystem] = useState(own);
  const [chips, setChips] = useState({});
  const [ownFolder, setOwn] = useState(() => read(OWN_FOLDER) === 'yes');

  useEffect(() => {
    guessChip(window.navigator).then((chip) => CHIPS[own].includes(chip) && setChips((before) => ({ [own]: chip, ...before })));
  }, [own]);

  const chip = chips[system] ?? CHIPS[system][0];
  const setChip = (other) => setChips((before) => ({ ...before, [system]: other }));
  const setOwnFolder = (yes) => {
    setOwn(yes);
    write(OWN_FOLDER, yes ? 'yes' : '');
  };
  return { system, setSystem, chip, setChip, ownFolder, setOwnFolder, computer: computerWith(system, chip) };
}
