import { createContext, useContext } from "react";

export const KeyringContext = createContext(null);

export const useKeyring = () => {
  const value = useContext(KeyringContext);
  if (!value) throw new Error("useKeyring must be used inside KeyringProvider");
  return value;
};
