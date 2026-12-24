import { useCallback, useMemo, useState } from "react";
import { getKeyHistory } from "../api/keys.js";
import { createKeyDirectory } from "../crypto/chat.js";
import { unlockOrCreate } from "./keySetup.js";
import { KeyringContext } from "./useKeyring.js";

export default function KeyringProvider({ children }) {
  const [ring, setRing] = useState(null);

  const directory = useMemo(
    () => createKeyDirectory(async (userId) => (await getKeyHistory(userId)).keys),
    []
  );

  const unlock = useCallback(async (passphrase) => {
    const result = await unlockOrCreate(passphrase);
    setRing(result.ring);
    return result.created;
  }, []);

  const lock = useCallback(() => setRing(null), []);

  const replaceRing = useCallback((next) => setRing(next), []);

  const value = useMemo(
    () => ({
      ring,
      unlocked: ring !== null,
      directory,
      unlock,
      lock,
      replaceRing
    }),
    [ring, directory, unlock, lock, replaceRing]
  );

  return <KeyringContext.Provider value={value}>{children}</KeyringContext.Provider>;
}
