import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // VITE_API_PROXY_TARGET (ב-.env): כתובת אחרת לפונקציות /api, למשל פריסת תצוגה מקדימה או vercel dev
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
  plugins: [react()],
  server: {
    // הפונקציות תחת /api רצות רק ב-Vercel: בפיתוח מקומי מפנים אותן לאתר הפרוסס
    proxy: {
      '/api': { target: env.VITE_API_PROXY_TARGET || 'https://family-planner-xi-sage.vercel.app', changeOrigin: true },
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
  }
})
