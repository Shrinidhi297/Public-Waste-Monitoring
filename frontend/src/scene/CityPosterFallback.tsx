import { useTheme } from '../hooks/useTheme';

export function CityPosterFallback() {
  const { theme } = useTheme();

  return (
    <div
      role="img"
      aria-label="Static isometric poster of the municipal ward platform"
      className="fixed inset-0 z-0 pointer-events-none flex items-center justify-center md:justify-end pr-0 md:pr-12 overflow-hidden opacity-40"
    >
      <svg
        width="800"
        height="600"
        viewBox="0 0 800 600"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full max-w-2xl transform md:translate-x-12 translate-y-8"
      >
        <ellipse cx="400" cy="380" rx="360" ry="180" fill={theme === 'dark' ? '#14303a' : '#c6d4d8'} />
        <ellipse cx="400" cy="380" rx="270" ry="135" stroke={theme === 'dark' ? '#0d2028' : '#9db1b7'} strokeWidth="24" fill="none" />
        <ellipse cx="400" cy="380" rx="362" ry="182" stroke="#ff7a4d" strokeWidth="2.5" fill="none" />
        {/* Low-poly isometric silhouette shapes */}
        <path d="M380 260 L420 240 L460 260 L420 280 Z" fill={theme === 'dark' ? '#26525e' : '#f1f5f6'} />
        <path d="M380 260 L380 340 L420 360 L420 280 Z" fill={theme === 'dark' ? '#1c3e47' : '#dde6e8'} />
        <path d="M460 260 L460 340 L420 360 L420 280 Z" fill={theme === 'dark' ? '#14303a' : '#c6d4d8'} />
        <path d="M450 290 L480 275 L510 290 L480 305 Z" fill={theme === 'dark' ? '#26525e' : '#f1f5f6'} />
        <path d="M450 290 L450 350 L480 365 L480 305 Z" fill={theme === 'dark' ? '#1c3e47' : '#dde6e8'} />
        <path d="M510 290 L510 350 L480 365 L480 305 Z" fill={theme === 'dark' ? '#14303a' : '#c6d4d8'} />
      </svg>
    </div>
  );
}
