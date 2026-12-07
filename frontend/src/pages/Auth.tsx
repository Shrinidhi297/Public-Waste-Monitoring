import React, { useState } from 'react';
import { SignIn, SignUp } from '@clerk/clerk-react';
import { useTheme } from '../hooks/useTheme';
import { dark } from '@clerk/themes';
import { KeyRound } from 'lucide-react';

interface AuthPageProps {
  mode: 'sign-in' | 'sign-up';
}

export function AuthPage({ mode: initialMode }: AuthPageProps) {
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>(initialMode);
  const { theme } = useTheme();

  return (
    <div className="relative z-10 min-h-[calc(100dvh-4rem)] flex items-center justify-center pt-20 xs:pt-24 sm:pt-28 pb-[max(4rem,calc(env(safe-area-inset-bottom)+2rem))] p-4 sm:p-6 pointer-events-auto">
      <div className="max-w-md w-full space-y-6">
        {/* Header Branding */}
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-accent/20 border border-accent/40 text-accent flex items-center justify-center mx-auto shadow-lg">
            <KeyRound className="w-6 h-6" />
          </div>
          <h1 className="font-headline font-extrabold text-2xl sm:text-3xl text-ink">
            {mode === 'sign-in' ? 'Municipal Portal Access' : 'Create Municipal Account'}
          </h1>
          <p className="text-xs text-muted max-w-sm mx-auto">
            Secure authentication powered by Clerk with role-based access control (Citizen and Admin).
          </p>
        </div>

        {/* Clerk Sign In / Sign Up Widget */}
        <div className="flex justify-center">
          {mode === 'sign-in' ? (
            <SignIn
              routing="virtual"
              signUpUrl="/sign-up"
              fallbackRedirectUrl="/"
              appearance={{
                baseTheme: theme === 'dark' ? dark : undefined,
                elements: {
                  rootBox: 'w-full',
                  card: 'rounded-2xl border border-line bg-panel shadow-2xl backdrop-blur-xl w-full',
                  formButtonPrimary: 'bg-accent text-[#06140f] hover:bg-accent/90 font-bold',
                  footerActionLink: 'text-accent hover:underline',
                },
              }}
            />
          ) : (
            <SignUp
              routing="virtual"
              signInUrl="/sign-in"
              fallbackRedirectUrl="/"
              appearance={{
                baseTheme: theme === 'dark' ? dark : undefined,
                elements: {
                  rootBox: 'w-full',
                  card: 'rounded-2xl border border-line bg-panel shadow-2xl backdrop-blur-xl w-full',
                  formButtonPrimary: 'bg-accent text-[#06140f] hover:bg-accent/90 font-bold',
                  footerActionLink: 'text-accent hover:underline',
                },
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
