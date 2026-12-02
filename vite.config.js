import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // ספריות חיצוניות בקבצים נפרדים: מורידים במקביל, ונשארים במטמון של הדפדפן גם כשקוד האפליקציה משתנה
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (id.includes('firebase') || id.includes('@firebase')) return 'firebase'
          if (id.includes('react')) return 'react'
          return undefined
        },
      },
    },
  },
})
