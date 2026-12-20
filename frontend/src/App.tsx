import { wardless } from './lib/api';
import { useState, useEffect, Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactLenis, useLenis } from 'lenis/react';
import { ClerkProvider } from '@clerk/clerk-react';
import { dark } from '@clerk/themes';
import { ThemeProvider, useTheme } from './hooks/useTheme';
import { AuthRoleProvider } from './hooks/useAuthRole';
import { BoardInteractionProvider } from './hooks/useBoardInteraction';
import { CityScene } from './scene/CityScene';
import { Navbar } from './components/Navbar';
import { RouteGuard } from './components/RouteGuard';
import { Landing } from './pages/Landing';
import { BinState } from './lib/constants';

const CitizenReport = lazy(() =>
  import('./pages/CitizenReport').then((m) => ({ default: m.CitizenReport }))
);
const AdminPortal = lazy(() =>
  import('./pages/AdminPortal').then((m) => ({ default: m.AdminPortal }))
);
const AuthPage = lazy(() =>
  import('./pages/Auth').then((m) => ({ default: m.AuthPage }))
);

function RouteLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="min-h-[60vh] flex items-center justify-center px-6 pt-28 text-sm text-muted"
    >
      Loading view…
    </div>
  );
}

const CLERK_PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 30,
      refetchOnWindowFocus: false,
    },
  },
});

function ScrollResetOnNavigate() {
  const { pathname } = useLocation();
  const lenis = useLenis();

  useEffect(() => {
    if (lenis) {
      lenis.scrollTo(0, { immediate: true });
    } else {
      window.scrollTo(0, 0);
    }
  }, [pathname, lenis]);

  return null;
}

function ClerkWrapper({ children }: { children: React.ReactNode }) {
  const { theme } = useTheme();

  if(!CLERK_PUBLISHABLE_KEY)return <main className="p-8" role="alert">Sign-in is not configured. Set VITE_CLERK_PUBLISHABLE_KEY in frontend/.env and restart Vite or rebuild.</main>;
  return (
    <ClerkProvider
      publishableKey={CLERK_PUBLISHABLE_KEY}
      appearance={{
        baseTheme: theme === 'dark' ? dark : undefined,
        variables: {
          colorPrimary: '#14b88a',
          colorBackground: theme === 'dark' ? '#0d3425' : '#ffffff',
          colorText: theme === 'dark' ? '#e6f6ec' : '#0b2b1f',
        },
      }}
    >
      {children}
    </ClerkProvider>
  );
}

export function App() {
  // Shared state: when user centers/interacts with stages on the landing page, 3D bins synchronize!
  const [forcedState, setForcedState] = useState<BinState | null>(null);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ClerkWrapper>
          <AuthRoleProvider>
            <BoardInteractionProvider>
              <BrowserRouter>
                <ReactLenis
                  root
                  options={{
                    lerp: prefersReducedMotion ? 1 : 0.08,
                    duration: prefersReducedMotion ? 0 : 1.2,
                    smoothWheel: !prefersReducedMotion,
                    syncTouch: false,
                  }}
                >
                  <ScrollResetOnNavigate />
                  <a href="#main-content" className="skip-link">
                    Skip to main content
                  </a>
                  <div className="relative min-h-screen min-h-[100dvh] bg-bg text-ink font-body selection:bg-accent selection:text-ink">
                    {/* Persistent 3D Hero City Canvas behind all pages */}
                    <CityScene forcedState={forcedState} />

                    {/* Floating Glass Pill Navbar with Clerk user controls */}
                    <Navbar />

                    {/* Main Content Area */}
                    <main id="main-content" tabIndex={-1} className="relative z-10 pointer-events-none focus:outline-none">
                      <Suspense fallback={<RouteLoadingFallback />}>
                        <Routes>
                          <Route
                            path="/"
                            element={<Landing onStageChange={setForcedState} />}
                          />
                          <Route
                            path="/report"
                            element={wardless ? <CitizenReport /> : <RouteGuard allowedRoles={['citizen']}><CitizenReport /></RouteGuard>}
                          />
                          <Route
                            path="/driver"
                            element={<Navigate to="/admin" replace />}
                          />
                          <Route
                            path="/supervisor"
                            element={<Navigate to="/admin" replace />}
                          />
                          <Route
                            path="/admin"
                            element={
                              <RouteGuard allowedRoles={['admin']}>
                                <AdminPortal />
                              </RouteGuard>
                            }
                          />
                          <Route
                            path="/sign-in"
                            element={<AuthPage mode="sign-in" />}
                          />
                          <Route
                            path="/sign-up"
                            element={<AuthPage mode="sign-up" />}
                          />
                          <Route
                            path="*"
                            element={<Landing onStageChange={setForcedState} />}
                          />
                        </Routes>
                      </Suspense>
                    </main>
                  </div>
                </ReactLenis>
              </BrowserRouter>
            </BoardInteractionProvider>
          </AuthRoleProvider>
        </ClerkWrapper>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
