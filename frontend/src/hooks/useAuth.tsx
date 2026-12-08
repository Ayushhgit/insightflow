import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { authApi } from "@/api/endpoints";
import { onAuthChange, tokens } from "@/api/client";
import type { MeResponse } from "@/api/types";

interface AuthCtx {
  isAuthenticated: boolean;
  me: MeResponse | undefined;
  meLoading: boolean;
  meError: unknown;
  refetchMe: () => Promise<unknown>;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name: string) => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [authed, setAuthed] = useState<boolean>(() => !!tokens.access);

  useEffect(
    () =>
      onAuthChange((e) => {
        setAuthed(e === "login");
        if (e === "logout") qc.clear();
      }),
    [qc],
  );

  // Keep tabs in sync.
  useEffect(() => {
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === "if_access_token") setAuthed(!!ev.newValue);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const meQuery = useQuery({
    queryKey: ["me"],
    queryFn: authApi.me,
    enabled: authed,
    staleTime: 5 * 60_000,
  });

  const login = useCallback(async (email: string, password: string) => {
    const pair = await authApi.login(email, password);
    tokens.set(pair);
  }, []);

  const register = useCallback(async (email: string, password: string, name: string) => {
    const pair = await authApi.register(email, password, name);
    tokens.set(pair);
  }, []);

  const logout = useCallback(async () => {
    const rt = tokens.refresh;
    if (rt) {
      try {
        await authApi.logout(rt);
      } catch {
        /* token already invalid — local logout still proceeds */
      }
    }
    tokens.clear();
  }, []);

  const value = useMemo<AuthCtx>(
    () => ({
      isAuthenticated: authed,
      me: meQuery.data,
      meLoading: meQuery.isLoading,
      meError: meQuery.error,
      refetchMe: meQuery.refetch,
      login,
      register,
      logout,
    }),
    [authed, meQuery.data, meQuery.isLoading, meQuery.error, meQuery.refetch, login, register, logout],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}
