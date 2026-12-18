import React from 'react';
import { Link } from 'react-router-dom';
import { useAuthRole } from '../hooks/useAuthRole';
import { UserRole } from '../lib/constants';

interface RouteGuardProps {
  allowedRoles: UserRole[];
  children: React.ReactNode;
}

export function RouteGuard({ allowedRoles, children }: RouteGuardProps) {
  const { role, isAuthenticated, isLoaded, userName } = useAuthRole();

  if (!isLoaded) {
    return (
      <div className="min-h-screen min-h-[100dvh] flex items-center justify-center text-muted text-xs">
        Verifying authorization...
      </div>
    );
  }

  // Admins possess universal access across all operational routes
  if (!isAuthenticated || (role !== 'admin' && !allowedRoles.includes(role))) {
    return (
      <div className="min-h-[calc(100dvh-4rem)] flex items-center justify-center pt-20 xs:pt-24 sm:pt-28 pb-[max(4rem,calc(env(safe-area-inset-bottom)+2rem))] p-4 sm:p-6 relative z-10 pointer-events-auto">
        <div className="max-w-md w-full p-6 sm:p-8 rounded-panel border border-line glass-panel space-y-4">
          <div className="w-10 h-10 rounded-full bg-accent/15 flex items-center justify-center text-accent mb-2">
            <span className="font-headline font-bold text-lg">!</span>
          </div>
          <h2 className="font-headline font-bold text-xl text-ink">
            Access Restricted
          </h2>
          <p className="text-sm text-muted leading-relaxed">
            This operational area is restricted to authorized <strong className="text-ink">{allowedRoles.join(' or ')}</strong> personnel.
            {isAuthenticated ? (
              <> You are signed in as <strong className="text-ink">{userName}</strong> ({role}), which does not have permission to access this area.</>
            ) : (
              <> Please sign in with an authorized account to continue.</>
            )}
          </p>
          <div className="flex flex-col gap-2 pt-2">
            {!isAuthenticated ? (
              <Link
                to="/sign-in"
                className="w-full py-2.5 px-5 rounded-full btn-accent font-semibold text-xs text-center hover:opacity-90 transition-opacity shadow-sm"
              >
                Sign In with Clerk
              </Link>
            ) : null}
            <Link
              to="/"
              className="w-full py-2 px-5 rounded-full border border-line bg-glass text-center text-xs text-muted hover:text-ink hover:border-accent transition-colors"
            >
              Return to overview
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
