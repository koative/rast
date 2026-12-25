import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/archivo/standard.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/controls.css'
import './styles/about.css'
import App from './App'
import { startPro, takeArrival } from './pro/pro'
import { restoreSession } from './state/session'
import { countVisit } from './visit'

const arrival = takeArrival()
// Only now: the purchase or licence is out of the address.
countVisit()

void startPro(arrival)
void restoreSession()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Offline after first use (production builds only; dev keeps hot reload uncached).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .catch((error: unknown) => console.warn('Offline mode unavailable', error))
  })
}
