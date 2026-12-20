import React, { createContext, useContext, useEffect, useState } from 'react';
import { useUser, useAuth, useClerk } from '@clerk/clerk-react';
import { api } from '../lib/api';
import { UserRole } from '../lib/constants';
type Identity = {
  role: UserRole;
  userId: string;
  userName: string;
  userEmail?: string;
  isLoaded: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  logout: () => Promise<void>;
};
const Context = createContext<Identity | null>(null);
import { clearDrafts } from '../lib/drafts';
export function AuthRoleProvider({ children }: { children: React.ReactNode }) {
  const { user, isLoaded } = useUser();
  const { getToken, sessionId } = useAuth();
  const currentToken = React.useRef(getToken);
  currentToken.current = getToken;
  const { signOut } = useClerk();
  const [session, setSession] = useState<{ id: string; profile: Awaited<ReturnType<typeof api.connect>> }>();
  const profile = session && session.id === sessionId ? session.profile : undefined;
  const [failure, setFailure] = useState('');
  const [warning, setWarning] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setFailure('');
    setSession(undefined);
    setWarning('');
    const update = (event: Event) => setWarning((event as CustomEvent).detail);
    window.addEventListener('portal-status', update);
    let expected: typeof profile;
    function revoke() {
      if (!active) return;
      expected = undefined;
      api.disconnect();
      clearDrafts();
      setSession(undefined);
      setFailure('Your access has changed. Sign in again.');
    }
    async function check() {
      if (!expected || !active) return;
      clearDrafts(expected.id);
      try {
        const live = await api.checkSession();
        if (active && expected && (expected.id !== live.id || expected.role !== live.role)) revoke();
      } catch {
        if (active && expected) setWarning('Unable to refresh session. Retrying…');
      }
    }
    if (isLoaded && !user) clearDrafts();
    const timer = window.setInterval(check, 60000);
    window.addEventListener('focus', check);
    window.addEventListener('portal-revoked', revoke);
    if (user && sessionId)
      api
        .connect(() => currentToken.current(), user.fullName || '')
        .then((p) => {
          if (active) {
            expected = p;
            clearDrafts(p.id);
            setSession({ id: sessionId, profile: p });
          }
        })
        .catch((e) => {
          if (active) setFailure(e.message);
        });
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      window.removeEventListener('portal-revoked', revoke);
      api.disconnect();
      window.removeEventListener('portal-status', update);
    };
  }, [sessionId, user?.id, user?.fullName, user?.primaryEmailAddress?.emailAddress, retry, isLoaded]);
  if (failure)
    return (
      <div className="p-8 text-center" role="alert">
        {failure}
        <button className="m-4 underline" onClick={() => setRetry((n) => n + 1)}>
          Retry
        </button>
        <button
          onClick={() => {
            clearDrafts();
            void signOut();
          }}
        >
          Sign out
        </button>
      </div>
    );
  if (!isLoaded || (user && !profile)) return <p className="p-8">Loading your profile…</p>;
  return (
    <Context.Provider
      key={sessionId || 'guest'}
      value={{
        role: profile?.role || 'citizen',
        userId: profile?.id || '',
        userName: profile?.full_name || 'Guest',
        userEmail: user?.primaryEmailAddress?.emailAddress,
        isAuthenticated: !!profile,
        isLoaded: true,
        isAdmin: profile?.role === 'admin',
        logout: async () => {
          clearDrafts();
          api.disconnect();
          await signOut();
        },
      }}
    >
      {warning && (
        <div role="alert" className="fixed bottom-2 left-2 z-[200] bg-amber-100 text-black p-3 rounded-xl">
          {warning}
        </div>
      )}
      {children}
    </Context.Provider>
  );
}
export function useAuthRole() {
  const value = useContext(Context);
  if (!value) throw new Error('Missing authentication provider');
  return value;
}
