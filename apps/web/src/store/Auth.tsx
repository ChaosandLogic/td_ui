import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AuthStatus, Role } from "@handoff/shared";
import { api } from "../api";

type AuthState = {
  role: Role;
  pinSet: boolean;
  loading: boolean;
  login: (pin: string) => Promise<void>;
  setPin: (pin: string, currentPin?: string) => Promise<void>;
  logout: () => Promise<void>;
};

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["auth"],
    queryFn: api.authMe,
    staleTime: Infinity,
  });

  // Every other query depends on the role, so refetch them all on a change.
  const apply = useCallback(
    (status: AuthStatus) => {
      qc.setQueryData(["auth"], status);
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "auth" });
    },
    [qc],
  );

  const login = useCallback(async (pin: string) => apply(await api.login(pin)), [apply]);
  const setPin = useCallback(
    async (pin: string, currentPin?: string) => apply(await api.setPin(pin, currentPin)),
    [apply],
  );
  const logout = useCallback(async () => apply(await api.logout()), [apply]);

  const value = useMemo(
    () => ({
      role: data?.role ?? "user",
      pinSet: data?.pinSet ?? true,
      loading: isLoading,
      login,
      setPin,
      logout,
    }),
    [data, isLoading, login, setPin, logout],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth outside provider");
  return ctx;
}
