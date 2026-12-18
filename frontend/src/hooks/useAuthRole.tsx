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
    if (user && sessionId)
      api
        .connect(() => currentToken.current(), user.fullName || 'Citizen')
        .then((p) => {
          if (active) setSession({ id: sessionId, profile: p });
        })
        .catch((e) => {
          if (active) setFailure(e.message);
        });
    return () => {
      active = false;
      api.disconnect();
      window.removeEventListener('portal-status', update);
    };
  }, [sessionId, user?.id, retry]);
  if (failure)
    return (
      <div className="p-8 text-center" role="alert">
        {failure}
        <button className="m-4 underline" onClick={() => setRetry((n) => n + 1)}>
          Retry
        </button>
        <button onClick={() => signOut()}>Sign out</button>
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
