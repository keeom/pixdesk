import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { setProjectOwner } from '../lib/projects';

/**
 * status: 'loading' | 'local' (no accounts) | 'signedOut' | 'signedIn' | 'error'
 * The session is an HttpOnly cookie: the page only knows who is signed in.
 */
const AuthContext = createContext({ status: 'loading', user: null, accountUrl: '' });

export function AuthProvider({ children }) {
  const [session, setSession] = useState({ status: 'loading', user: null, accountUrl: '' });

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/me');
      const data = await res.json();
      if (res.status === 401) setSession({ status: 'signedOut', user: null, accountUrl: '' });
      else if (!res.ok) throw new Error(data.error);
      else if (data.local) setSession({ status: 'local', user: null, accountUrl: '' });
      else {
        // People who share a browser do not see each other's projects.
        setProjectOwner(data.user.id);
        setSession({ status: 'signedIn', user: data.user, accountUrl: data.accountUrl });
      }
    } catch {
      setSession({ status: 'error', user: null, accountUrl: '' });
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const signOut = useCallback(async () => {
    const res = await fetch('/api/logout', { method: 'POST' }).catch(() => null);
    if (!res?.ok) return false;
    window.location.assign('/'); // a clean page, without the projects in memory
    return true;
  }, []);

  const value = useMemo(() => ({ ...session, refresh, signOut }), [session, refresh, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
