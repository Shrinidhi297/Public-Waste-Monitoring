import React, { createContext, useContext, useState, useEffect } from 'react';
import { useUser, useAuth, useClerk } from '@clerk/clerk-react';
import { UserRole } from '../lib/constants';

interface AuthRoleContextType {
  role: UserRole;
  setRole: (role: UserRole) => void;
  activeWardId: string;
  setActiveWardId: (wardId: string) => void;
  userId: string;
  userName: string;
  userEmail?: string;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isLoaded: boolean;
  clerkUser: any;
  loginAs: (role: UserRole, wardId?: string) => void;
  logout: () => Promise<void>;
  getToken: () => Promise<string | null>;
}

const GUEST_ID_STORAGE_KEY = 'pwm_guest_user_id';

function getOrCreateGuestUserId(): string {
  try {
    const existing = localStorage.getItem(GUEST_ID_STORAGE_KEY);
    if (existing && existing.trim().length > 0) {
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `guest_${crypto.randomUUID()}`
        : `guest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(GUEST_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return 'guest_session';
  }
}

const AuthRoleContext = createContext<AuthRoleContextType | undefined>(undefined);

// Super administrator emails with automatic, immutable Admin privilege in Clerk
const SUPER_ADMIN_EMAILS = ['sngangur123@gmail.com'];

export function AuthRoleProvider({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn, user } = useUser();
  const { getToken } = useAuth();
  const { signOut } = useClerk();

  // Role comes strictly from authenticated Clerk user metadata; defaults to 'citizen'
  const [role, setRoleState] = useState<UserRole>('citizen');
  const [activeWardId, setActiveWardIdState] = useState<string>('ward-01');

  // Sync role strictly with Clerk user metadata when signed in
  useEffect(() => {
    if (user && isSignedIn) {
      const email = user.primaryEmailAddress?.emailAddress?.toLowerCase();
      const isSuperAdminEmail = Boolean(email && SUPER_ADMIN_EMAILS.includes(email));

      const clerkRole = (user.publicMetadata?.role || user.unsafeMetadata?.role) as UserRole | undefined;
      const clerkWard = (user.publicMetadata?.ward_id || user.unsafeMetadata?.ward_id) as string | undefined;

      if (isSuperAdminEmail) {
        // Automatically assign and persist Admin role in Clerk for designated administrator
        setRoleState('admin');
        if (user.unsafeMetadata?.role !== 'admin') {
          user
            .update({
              unsafeMetadata: {
                ...user.unsafeMetadata,
                role: 'admin',
              },
            })
            .catch((e) => console.warn('Could not sync admin role to Clerk metadata', e));
        }
      } else if (
        clerkRole &&
        (clerkRole === 'citizen' || clerkRole === 'admin')
      ) {
        setRoleState(clerkRole);
      } else {
        setRoleState('citizen');
      }

      if (clerkWard) {
        setActiveWardIdState(clerkWard);
      }
    } else {
      setRoleState('citizen');
      setActiveWardIdState('ward-01');
    }
  }, [user, isSignedIn]);

  const setRole = (newRole: UserRole) => {
    setRoleState(newRole);
    if (user) {
      user.update({
        unsafeMetadata: {
          ...user.unsafeMetadata,
          role: newRole,
        },
      }).catch((e) => console.warn('Could not update Clerk role metadata', e));
    }
  };

  const setActiveWardId = (wardId: string) => {
    setActiveWardIdState(wardId);
    if (user) {
      user.update({
        unsafeMetadata: {
          ...user.unsafeMetadata,
          ward_id: wardId,
        },
      }).catch((e) => console.warn('Could not update Clerk ward metadata', e));
    }
  };

  const loginAs = (newRole: UserRole, wardId: string = 'ward-01') => {
    setRole(newRole);
    setActiveWardId(wardId);
  };

  const logout = async () => {
    try {
      await signOut();
    } catch (e) {
      // ignore
    }
    setRoleState('citizen');
    setActiveWardIdState('ward-01');
  };

  const getUserName = () => {
    if (user?.fullName) {
      return user.fullName;
    }
    if (user?.firstName) {
      return user.firstName;
    }
    if (user?.primaryEmailAddress?.emailAddress) {
      return user.primaryEmailAddress.emailAddress.split('@')[0];
    }
    if (role === 'admin') {
      return 'Municipal Administrator';
    }
    return 'Citizen';
  };

  const userId = isSignedIn && user?.id ? user.id : getOrCreateGuestUserId();

  return (
    <AuthRoleContext.Provider
      value={{
        role,
        setRole,
        activeWardId,
        setActiveWardId,
        userId,
        userName: getUserName(),
        userEmail: user?.primaryEmailAddress?.emailAddress,
        isAuthenticated: Boolean(isSignedIn),
        isAdmin: role === 'admin',
        isLoaded,
        clerkUser: user,
        loginAs,
        logout,
        getToken,
      }}
    >
      {children}
    </AuthRoleContext.Provider>
  );
}

export function useAuthRole() {
  const context = useContext(AuthRoleContext);
  if (!context) throw new Error('useAuthRole must be used within an AuthRoleProvider');
  return context;
}
