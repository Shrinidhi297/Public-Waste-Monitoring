import { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTheme } from '../hooks/useTheme';
import { useAuthRole } from '../hooks/useAuthRole';
import {
  Sun,
  Moon,
  LogIn,
  Menu,
  X,
  User,
  ShieldAlert,
} from 'lucide-react';
import { NotificationBell } from './NotificationBell';
import { SignedIn, SignedOut, UserButton } from '@clerk/clerk-react';
import { UserRole } from '../lib/constants';

const ROLE_CONFIGS: Record<
  UserRole,
  { label: string; icon: any; color: string; bg: string; border: string; desc: string }
> = {
  citizen: {
    label: 'Citizen',
    icon: User,
    color: 'text-accent',
    bg: 'bg-accent/15',
    border: 'border-accent/40',
    desc: 'Report & track waste',
  },
  admin: {
    label: 'Admin',
    icon: ShieldAlert,
    color: 'text-amber-400',
    bg: 'bg-amber-500/15',
    border: 'border-amber-500/40',
    desc: 'Master municipal control & fleet',
  },
};

export function Navbar() {
  const { theme, toggleTheme } = useTheme();
  const { role } = useAuthRole();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Close menus on navigation or Escape key
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const activeRoleConfig = ROLE_CONFIGS[role] || ROLE_CONFIGS.citizen;
  const ActiveRoleIcon = activeRoleConfig.icon;

  // Senior Web Dev RBAC: Strict Role-Filtered Navigation
  // - Citizen: Overview, Report Bin
  // - Admin: All routes + Admin Operations Portal
  const navLinks = [
    { to: '/', label: 'Overview', activeColor: 'btn-accent font-bold shadow-md scale-[1.02]' },
  ];
  if (role === 'citizen' || role === 'admin') {
    navLinks.push({ to: '/report', label: 'Report Bin', activeColor: 'btn-accent font-bold shadow-md scale-[1.02]' });
  }
  if (role === 'admin') {
    navLinks.push({ to: '/admin', label: 'Admin Portal', activeColor: 'bg-amber-400 text-[#06140f] font-bold shadow-md scale-[1.02]' });
  }

  return (
    <header className="sticky top-[max(0.75rem,env(safe-area-inset-top))] z-30 max-w-6xl 3xl:max-w-[1440px] mx-auto px-3 xs:px-4 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pointer-events-auto transition-all">
      <div className="w-full rounded-full p-1 bg-white/[0.035] border border-white/[0.08] shadow-[0_20px_50px_rgba(0,0,0,0.45)] ring-1 ring-white/[0.05]">
        <div className="w-full glass-panel rounded-full px-3 xs:px-3.5 sm:px-6 min-h-[3.25rem] sm:min-h-[3.5rem] py-1.5 flex items-center justify-between gap-1.5 xs:gap-2 sm:gap-4 border-0">
          {/* Left-aligned brand */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0 min-w-0">
            <Link
              to="/"
              className="flex items-center gap-2 xs:gap-2.5 group focus-visible:ring-2 focus-visible:ring-accent rounded-full min-w-0"
            >
              <div className="w-8 h-8 rounded-full bg-accent/20 border border-accent/40 flex items-center justify-center text-accent group-hover:scale-105 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] shadow-inner shrink-0">
                <span className="w-2.5 h-2.5 rounded-sm bg-accent rotate-45" />
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-headline font-bold text-[11px] xs:text-xs tracking-headline text-ink leading-tight truncate max-w-[100px] xs:max-w-[150px] sm:max-w-none">
                  Public Waste Monitoring
                </span>
                <span className="text-[10px] text-muted tracking-tight hidden sm:inline">
                  Municipal Control Board
                </span>
              </div>
            </Link>
          </div>

          {/* Navigation Links with Floating Pill Styling & Single-Line No-Wrap Typography */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-1 text-xs font-semibold">
            {navLinks.map((item) => {
              const isActive = location.pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={isActive ? 'page' : undefined}
                  className={`px-3.5 py-1.5 rounded-full whitespace-nowrap transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                    isActive ? item.activeColor : 'text-muted hover:text-ink hover:bg-glass'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

        {/* Right side controls: Notifications, Clerk Auth, Theme, Mobile Menu */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Notification Bell with Badge & Dropdown */}
          <NotificationBell />

          {/* Clerk Auth Controls */}
          <div className="flex items-center">
            <SignedIn>
              <div className="flex items-center gap-2 pl-1">
                <span
                  className={`hidden sm:inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border capitalize ${activeRoleConfig.bg} ${activeRoleConfig.color} ${activeRoleConfig.border}`}
                >
                  {role}
                </span>
                <UserButton
                  appearance={{
                    elements: {
                      userButtonAvatarBox: 'w-7 h-7 ring-2 ring-accent/40 hover:ring-accent transition-all',
                    },
                  }}
                />
              </div>
            </SignedIn>
            <SignedOut>
              <Link
                to="/sign-in"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full btn-accent font-bold text-xs shadow-sm hover:opacity-95 transition-opacity"
                title="Sign in with Clerk"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign In</span>
              </Link>
            </SignedOut>
          </div>

          {/* Theme toggle */}
          <button
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
            className="p-2.5 sm:p-2 rounded-full glass-card text-muted hover:text-ink transition-colors flex items-center justify-center"
          >
            {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5 text-accent" />}
          </button>

          {/* Mobile navigation toggle */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((o) => !o)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-navigation-drawer"
            className="md:hidden p-2.5 min-w-[44px] min-h-[44px] rounded-full glass-card text-muted hover:text-ink transition-colors flex items-center justify-center"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>

    {/* Mobile Navigation Dropdown Drawer with Dynamic RBAC Links */}
    {mobileMenuOpen && (
      <nav
        id="mobile-navigation-drawer"
        aria-label="Mobile navigation"
        className="md:hidden mt-2 p-2.5 rounded-2xl glass-panel border border-line bg-panel/95 backdrop-blur-2xl shadow-2xl flex flex-col gap-1 max-h-[calc(100dvh-6rem)] overflow-y-auto animate-in fade-in slide-in-from-top-2 duration-200"
      >
        {navLinks.map((item) => {
          const isActive = location.pathname === item.to;
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setMobileMenuOpen(false)}
              className={`px-4 py-3 min-h-[44px] rounded-xl text-xs font-semibold flex items-center justify-between transition-all ${
                isActive ? item.activeColor : 'text-muted hover:text-ink hover:bg-glass'
              }`}
            >
              <span>{item.label}</span>
              <span className="text-[10px] opacity-70">
                {item.to === '/'
                  ? '3D Board'
                  : item.to === '/report'
                  ? 'Citizen'
                  : 'Master'}
              </span>
            </Link>
          );
        })}
      </nav>
    )}
  </header>
  );
}
