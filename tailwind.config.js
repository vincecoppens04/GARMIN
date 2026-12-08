/** Built locally (npm run build:css) instead of the runtime CDN compiler. */
module.exports = {
  content: ['./index.html', './js/**/*.js'],
  ...{
      darkMode: 'class',
      theme: {
        extend: {
          fontFamily: {
            sans: ['-apple-system', 'BlinkMacSystemFont', '"SF Pro Display"', '"SF Pro Text"', 'Inter', 'sans-serif'],
            mono: ['"SF Mono"', 'Menlo', 'Monaco', 'monospace'],
          },
          colors: {
            augur: {
              bg: '#07080B',
              card: '#0E1016',
              cardInner: '#141720',
              border: '#1A1D27',
              borderLight: '#242938',
              green: '#00E599',
              greenGlow: 'rgba(0, 229, 153, 0.25)',
              yellow: '#FFB800',
              red: '#FF3B30',
              blue: '#3B82F6',
              cyan: '#00F0FF',
              textMuted: '#6B7280',
            }
          }
        }
      }
    }
};
