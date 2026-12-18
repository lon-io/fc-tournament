/// <reference types="vitest" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Relative base, so the build works at https://<user>.github.io/<repo>/ with no extra config.
export default defineConfig({
  base: './',
  plugins: [react()],
  test: { environment: 'node' },
})
