import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Safari öneki derlemede eklenir; elle yazılınca öneksiz satır siliniyordu.
  build: { cssTarget: ['chrome107', 'safari16', 'firefox104'], chunkSizeWarningLimit: 1200 },
})
