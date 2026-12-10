import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // הפונקציות תחת /api רצות רק ב-Vercel: בפיתוח מקומי מפנים אותן לאתר הפרוסס
    proxy: {
      '/api': { target: 'https://family-planner-xi-sage.vercel.app', changeOrigin: true },
    },
  },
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
