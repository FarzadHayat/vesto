import '@fontsource/alegreya-sans/400.css'
import '@fontsource/alegreya-sans/500.css'
import '@fontsource/alegreya-sans/700.css'
import '@fontsource/marcellus/400.css'
import '@fontsource/oleo-script/400.css'
import './styles/tokens.css'
import './styles/materials.css'
import './styles/shell.css'
import './styles/garments.css'
import './styles/rooms.css'
import './styles/sheet.css'
import './styles/setup.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
