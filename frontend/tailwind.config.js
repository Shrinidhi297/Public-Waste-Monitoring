/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      screens: {
        xs: '380px',
        '3xl': '1920px',
        '4k': '2560px',
      },
      colors: {
        bg: 'var(--bg)',
        background: 'var(--bg)',
        primary: 'var(--accent)',
        'primary-foreground': 'var(--accent-contrast)',
        border: 'var(--line)',
        ink: 'var(--ink)',
        muted: 'var(--muted)',
        accent: 'var(--accent)',
        'accent-contrast': 'var(--accent-contrast)',
        ground: 'var(--ground)',
        road: 'var(--road)',
        glass: 'var(--glass)',
        line: 'var(--line)',
        state: {
          reported: 'var(--state-reported)',
          assigned: 'var(--state-assigned)',
          proof: 'var(--state-proof)',
          verified: 'var(--state-verified)',
        },
      },
      fontFamily: {
        headline: ['Unbounded', '"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        body: ['"Plus Jakarta Sans"', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      letterSpacing: {
        headline: '-0.03em',
        eyebrow: '0.2em',
      },
      borderRadius: {
        panel: '26px',
        card: '20px',
      },
      maxWidth: {
        column: '36rem',
      },
    },
  },
  plugins: [],
};
