/** @app-kit/api/react: `useApi`, a GET with loading and error state for React 19. */
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "./client.js";

export interface ApiState<T> {
  data: T | undefined;
  error: Error | undefined;
  loading: boolean;
  /** Refetch keeping the data; the screen shows its loading state. */
  reload: () => void;
  /** Refetch in the background (a periodic refresh, or after a write): no loading state. */
  refresh: () => void;
}

/**
 * GET `path` (`null` = don't fetch) and track loading/error. `reload()` keeps the previous data,
 * so a screen can show it under the loading indicator or the error; a new `path` is another
 * resource and starts empty.
 */
export function useApi<T>(path: string | null): ApiState<T> {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: Error; loading: boolean }>({
    path,
    loading: path !== null,
  });
  const [attempt, setAttempt] = useState(0);
  const silent = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const quiet = silent.current;
    silent.current = false;
    setState((s) => ({
      path,
      data: s.path === path ? s.data : undefined,
      error: quiet && s.path === path ? s.error : undefined,
      // Quiet only when there is data to show: the first load keeps the loading state.
      loading: path !== null && !(quiet && s.path === path && s.data !== undefined),
    }));
    if (path === null) return;
    apiFetch<T>(path)
      .then((data) => {
        if (!cancelled) setState({ path, data, loading: false });
      })
      .catch((e: unknown) => {
        if (!cancelled) setState((s) => ({ ...s, error: e instanceof Error ? e : new Error(String(e)), loading: false }));
      });
    return () => {
      cancelled = true;
    };
  }, [path, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const refresh = useCallback(() => {
    silent.current = true;
    setAttempt((n) => n + 1);
  }, []);
  // Same render as a path change: don't hand out the old path's data.
  const current = state.path === path;
  return {
    data: current ? state.data : undefined,
    error: current ? state.error : undefined,
    loading: current ? state.loading : path !== null,
    reload,
    refresh,
  };
}
