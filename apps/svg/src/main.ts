import { mount } from 'svelte'
import App from './App.svelte'
import { initLocale } from './i18n'
import './styles/theme.css'
import './styles/global.css'

initLocale()

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('Root element not found')
}

mount(App, { target: rootElement })
