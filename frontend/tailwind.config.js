/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        display: ['"Bricolage Grotesque"', '"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
      },
      colors: {
        ink: { DEFAULT: '#151A3D', soft: '#2B315E' },
        brand: { DEFAULT: '#3A46F5', 50: '#EEF0FF', 100: '#DDE1FF', 200: '#BFC6FF', 600: '#2E39D6', 700: '#2630B0' },
        sun: { DEFAULT: '#FFB020', 100: '#FFF1D1', 600: '#E59500' },
        mint: { DEFAULT: '#12B886', 100: '#D7F5EA', 700: '#0B8A64' },
        coral: { DEFAULT: '#F2545B', 100: '#FDE3E4', 700: '#C23038' },
        paper: '#F5F6FB',
        line: '#E4E6F2',
        mute: '#6B7194',
      },
      boxShadow: {
        sheet: '0 -10px 40px -12px rgba(21,26,61,.28)',
        lift: '0 10px 30px -12px rgba(21,26,61,.25)',
        pop: '0 4px 14px -4px rgba(58,70,245,.45)',
      },
      keyframes: {
        rise: { from: { transform: 'translateY(100%)' }, to: { transform: 'translateY(0)' } },
        fade: { from: { opacity: 0 }, to: { opacity: 1 } },
        toast: { from: { opacity: 0, transform: 'translateY(-12px) scale(.98)' }, to: { opacity: 1, transform: 'none' } },
        pulseRing: { '0%': { transform: 'scale(.6)', opacity: .7 }, '100%': { transform: 'scale(2.4)', opacity: 0 } },
      },
      animation: {
        rise: 'rise .35s cubic-bezier(.2,.8,.2,1)',
        fade: 'fade .25s ease-out',
        toast: 'toast .3s cubic-bezier(.2,.8,.2,1)',
        ring: 'pulseRing 1.8s ease-out infinite',
      },
    },
  },
  plugins: [],
}
