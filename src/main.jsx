import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// גופן Heebo מקומי (משקלים 100-900): בלעדיו הטלפון משתמש בגופן המערכת, ומשקל "מודגש" לא תמיד נראה
import '@fontsource-variable/heebo'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
