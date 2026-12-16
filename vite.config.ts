import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  base: '/',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    globals: true,
    include: ['src/**/*.test.ts'],
  },
  build: {
    rolldownOptions: {
      treeshake: {
        manualPureFunctions: mode === 'production'
          ? ['console.log', 'console.info', 'console.debug', 'console.trace']
          : [],
      },
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|react-router|react-router-dom)[\\/]/,
            },
            {
              name: 'vendor-dexie',
              test: /node_modules[\\/](dexie|dexie-react-hooks)[\\/]/,
            },
            {
              name: 'vendor-i18n',
              test: /node_modules[\\/](i18next|react-i18next|i18next-browser-languagedetector)[\\/]/,
            },
          ],
        },
      },
    },
  },
  server: {
    allowedHosts: ['localhost-vite.mobulum.space','my-purchases.mobulum.com', 'my-purchases.github.io'],
  },
}))