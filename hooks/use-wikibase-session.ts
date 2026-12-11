import { useCallback, useEffect, useState } from 'react';
import {
  fetchWikibaseSession,
  loginWikibase,
  logoutWikibase,
} from '@/lib/wikibase/client-api';
import type { WikibaseInstance } from '@/types/raw/wikibase';

type SessionState = { instance: WikibaseInstance; username: string | null };

/** MediaWiki login state of one Wikibase instance (server-side session, see api/wikibase/[instance]). */
export default function useWikibaseSession(instance: WikibaseInstance) {
  const [state, setState] = useState<SessionState | null>(null);

  // A state that belongs to the previously selected instance counts as unknown.
  const current = state?.instance === instance ? state : null;

  useEffect(() => {
    let cancelled = false;
    void fetchWikibaseSession(instance).then(({ data }) => {
      if (!cancelled) {
        setState({ instance, username: data?.username ?? null });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [instance]);

  const refresh = useCallback(async () => {
    const { data } = await fetchWikibaseSession(instance);
    const username = data?.username ?? null;
    setState({ instance, username });
    return username;
  }, [instance]);

  const login = useCallback(
    async (user: string, password: string) => {
      const { data, error } = await loginWikibase(instance, user, password);
      setState({ instance, username: data?.username ?? null });
      return error?.message;
    },
    [instance]
  );

  const logout = useCallback(async () => {
    await logoutWikibase(instance);
    setState({ instance, username: null });
  }, [instance]);

  return {
    username: current?.username ?? null,
    checking: current === null,
    refresh,
    login,
    logout,
  };
}

export type WikibaseSessionState = ReturnType<typeof useWikibaseSession>;
