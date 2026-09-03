import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { initLocale } from './i18n'
import './styles/theme.css'
import './styles/global.css'

initLocale()

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('Root element not found')
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)

