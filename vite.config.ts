import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Served from https://trgreiss.github.io/day-trip-planner/
export default defineConfig({
  base: '/day-trip-planner/',
  plugins: [react()],
})
