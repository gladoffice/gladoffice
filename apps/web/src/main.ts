import './i18n/dict'
import './index.css'
import '@artboard/editor/styles.css'
import { mount } from 'svelte'
import App from './App.svelte'

mount(App, { target: document.getElementById('root')! })
