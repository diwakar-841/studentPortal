import { useEffect, useState, useCallback } from "react";

import { refreshAccessToken, setSessionLostHandler, setAccessToken } from "../api/client.js";

import * as authApi from "../api/auth.js";
import { AuthContext } from "./useAuth.js";

export const AuthProvider = ({ children }) => {
  const [status, setStatus] = useState("loading");

  useEffect(() => {
    setSessionLostHandler(() => setStatus("out"));

    refreshAccessToken().then((ok) => {
      setStatus(ok ? "in" : "out");
    });
  }, []);

  const login = useCallback(async (email, password) => {
    const result = await authApi.login(email, password);

    if (result.step === "done") {
      setStatus("in");
    }

    return result;
  }, []);

  const completeMfa = useCallback(async (challengeToken, code) => {
    await authApi.verifyMfa(challengeToken, code);
    setStatus("in");
  }, []);

  const completePasskey = useCallback(async (challengeToken) => {
    await authApi.verifyWithPasskey(challengeToken);
    setStatus("in");
  }, []);

  const passwordless = useCallback(async () => {
    await authApi.loginWithPasskey();
    setStatus("in");
  }, []);

  const logout = useCallback(async () => {
    await authApi.logout().catch(() => {});

    setAccessToken(null);
    setStatus("out");
  }, []);

  return (
    <AuthContext.Provider
      value={{ status, login, completeMfa, completePasskey, passwordless, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
};
