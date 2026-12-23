/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        primary: {
          50:  '#ecfeff',
          100: '#cffafe',
          200: '#a5f3fc',
          300: '#67e8f9',
          400: '#22d3ee',
          500: '#06b6d4',
          600: '#0891b2',
          700: '#0e7490',
          800: '#155e75',
          900: '#164e63',
          950: '#083344',
        },
        surface: {
          950: '#04070f',
          900: '#080c18',
          800: '#0d1526',
          700: '#111d35',
          600: '#172440',
        },
      },
      backgroundImage: {
        'electric-gradient': 'linear-gradient(135deg, #06b6d4 0%, #6366f1 100%)',
        'card-shine': 'linear-gradient(135deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0) 60%)',
      },
      animation: {
        'pulse-glow':      'pulse-glow 2.5s ease-in-out infinite',
        'pulse-glow-green':'pulse-glow-green 2.5s ease-in-out infinite',
        'float':           'float 4s ease-in-out infinite',
        'shimmer':         'shimmer 2.5s linear infinite',
        'slide-in-left':   'slide-in-left 0.35s cubic-bezier(0.16,1,0.3,1)',
        'slide-in-up':     'slide-in-up 0.4s cubic-bezier(0.16,1,0.3,1)',
        'fade-in':         'fade-in 0.5s ease-out',
        'border-travel':   'border-travel 3s linear infinite',
        'count-up':        'count-up 0.6s cubic-bezier(0.16,1,0.3,1) both',
        'ping-slow':       'ping 2.4s cubic-bezier(0,0,0.2,1) infinite',
        'spin-slow':       'spin 8s linear infinite',
        'gradient-x':      'gradient-x 4s ease infinite',
      },
      keyframes: {
        'pulse-glow': {
          '0%,100%': { boxShadow: '0 0 6px rgba(6,182,212,0.3),  0 0 12px rgba(6,182,212,0.1)' },
          '50%':      { boxShadow: '0 0 24px rgba(6,182,212,0.7), 0 0 48px rgba(6,182,212,0.25)' },
        },
        'pulse-glow-green': {
          '0%,100%': { boxShadow: '0 0 6px rgba(34,197,94,0.3),  0 0 12px rgba(34,197,94,0.1)' },
          '50%':     { boxShadow: '0 0 24px rgba(34,197,94,0.6), 0 0 48px rgba(34,197,94,0.2)' },
        },
        'float': {
          '0%,100%': { transform: 'translateY(0px)' },
          '50%':     { transform: 'translateY(-10px)' },
        },
        'shimmer': {
          '0%':   { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition:  '200% 0' },
        },
        'slide-in-left': {
          from: { transform: 'translateX(-24px)', opacity: '0' },
          to:   { transform: 'translateX(0)',     opacity: '1' },
        },
        'slide-in-up': {
          from: { transform: 'translateY(24px)', opacity: '0' },
          to:   { transform: 'translateY(0)',    opacity: '1' },
        },
        'fade-in': {
          from: { opacity: '0' },
          to:   { opacity: '1' },
        },
        'border-travel': {
          '0%':   { backgroundPosition: '0% 0' },
          '100%': { backgroundPosition: '300% 0' },
        },
        'count-up': {
          from: { opacity: '0', transform: 'translateY(12px)' },
          to:   { opacity: '1', transform: 'translateY(0)' },
        },
        'gradient-x': {
          '0%,100%': { backgroundPosition: '0% 50%' },
          '50%':     { backgroundPosition: '100% 50%' },
        },
        /* Keep the existing letterDrop for Login */
        letterDrop: {
          '0%':   { transform: 'translateY(-80px)', opacity: '0' },
          '60%':  { transform: 'translateY(8px)',   opacity: '1' },
          '80%':  { transform: 'translateY(-4px)' },
          '100%': { transform: 'translateY(0)',     opacity: '1' },
        },
        fadeIn: {
          from: { opacity: '0' },
          to:   { opacity: '1' },
        },
      },
      boxShadow: {
        'glow-cyan':  '0 0 20px rgba(6,182,212,0.45), 0 0 60px rgba(6,182,212,0.12)',
        'glow-green': '0 0 20px rgba(34,197,94,0.45), 0 0 60px rgba(34,197,94,0.12)',
        'glow-red':   '0 0 20px rgba(239,68,68,0.45), 0 0 60px rgba(239,68,68,0.12)',
        'card-dark':  '0 4px 32px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.04)',
        'card-hover': '0 8px 40px rgba(6,182,212,0.18)',
        'sidebar':    '-1px 0 32px rgba(0,0,0,0.8)',
      },
    },
  },
  plugins: [],
}
