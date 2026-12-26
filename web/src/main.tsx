import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// Apply the persisted theme before the first React paint so there is no flash.
// Kept here (not as an inline <script>) so the Content-Security-Policy can stay
// strict with script-src 'self' and no inline-script exceptions.
try {
  const stored = localStorage.getItem('relapse.theme')
  const theme =
    stored === 'light' || stored === 'dark'
      ? stored
      : window.matchMedia('(prefers-color-scheme: light)').matches
        ? 'light'
        : 'dark'
  document.documentElement.setAttribute('data-theme', theme)
  document.documentElement.classList.toggle('dark', theme === 'dark')
} catch {
  /* localStorage can be unavailable in private modes; the dark default stands. */
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
