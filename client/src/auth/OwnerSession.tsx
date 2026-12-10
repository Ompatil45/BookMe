import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, statusOf, type Availability, type DateRange, type Owner } from "../api";

type SessionState = "loading" | "signed-in" | "signed-out" | "unavailable";
type Credentials = { email: string; password: string; name?: string };

function withCookieLock<T>(request: () => Promise<T>) {
  // The rotating cookie is shared by owner tabs. Wait for each response before using it again.
  return navigator.locks
    ? navigator.locks.request("bookme-owner-session", { signal: AbortSignal.timeout(25_000) }, request)
    : request();
}

function useSessionState(restoreOnLoad: boolean) {
  const [state, setState] = useState<SessionState>(restoreOnLoad ? "loading" : "signed-out");
  const token = useRef<string | null>(null);
  const refreshing = useRef<Promise<string | null> | null>(null);

  const refresh = useCallback(() => {
    if (refreshing.current) return refreshing.current;
    refreshing.current = withCookieLock(() =>
      api.post<{ accessToken: string }>("/auth/refresh", undefined, { withCredentials: true }),
    ).then(({ data }) => {
      token.current = data.accessToken;
      setState("signed-in");
      return data.accessToken;
    }).catch((error: unknown) => {
      token.current = null;
      setState(statusOf(error) === 401 ? "signed-out" : "unavailable");
      return null;
    }).finally(() => {
      refreshing.current = null;
    });
    return refreshing.current;
  }, []);

  useEffect(() => {
    if (restoreOnLoad && !token.current) void refresh();
  }, [refresh, restoreOnLoad]);

  const authenticate = useCallback(async (mode: "login" | "signup", credentials: Credentials) => {
    const { data } = await withCookieLock(() =>
      api.post<{ accessToken: string }>(`/auth/${mode}`, credentials, { withCredentials: true }),
    );
    token.current = data.accessToken;
    setState("signed-in");
  }, []);

  const signOut = useCallback(async () => {
    await withCookieLock(() => api.post("/auth/logout", undefined, { withCredentials: true }));
    token.current = null;
    setState("signed-out");
  }, []);

  const request = useCallback(async <T,>(
    method: "GET" | "PUT" | "POST",
    url: "/me" | "/availability" | "/slots/generate",
    data?: Availability | DateRange,
    signal?: AbortSignal,
  ) => {
    const firstToken = token.current;
    const send = async (accessToken: string) => {
      const response = await api.request<T>({
        method, url, data, signal, headers: { Authorization: `Bearer ${accessToken}` },
      });
      return response.data;
    };
    if (!firstToken) throw new Error("Session unavailable");
    try {
      return await send(firstToken);
    } catch (error) {
      if (statusOf(error) !== 401) throw error;
      const nextToken = token.current === firstToken ? await refresh() : token.current;
      if (!nextToken) throw error;
      try {
        return await send(nextToken);
      } catch (retryError) {
        if (statusOf(retryError) === 401 && token.current === nextToken) {
          token.current = null;
          setState("signed-out");
        }
        throw retryError;
      }
    }
  }, [refresh]);

  return useMemo(() => ({
    state,
    authenticate,
    signOut,
    retry: async () => { setState("loading"); await refresh(); },
    getOwner: (signal?: AbortSignal) => request<Owner>("GET", "/me", undefined, signal),
    getAvailability: (signal?: AbortSignal) => request<Availability>("GET", "/availability", undefined, signal),
    saveAvailability: (data: Availability) => request<Availability>("PUT", "/availability", data),
    generateSlots: (range: DateRange) => request<{ created: number }>("POST", "/slots/generate", range),
  }), [state, authenticate, signOut, refresh, request]);
}

const SessionContext = createContext<ReturnType<typeof useSessionState> | null>(null);

export function OwnerSession({ children, restoreOnLoad }: { children: ReactNode; restoreOnLoad: boolean }) {
  const session = useSessionState(restoreOnLoad);
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export function useOwnerSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error("Owner session provider is missing");
  return session;
}
