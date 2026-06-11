import './i18n/dict'
import React from 'react'
import ReactDOM from 'react-dom/client'
import { createHashRouter, RouterProvider } from 'react-router-dom'
import './index.css'
import 'artboard/styles.css'
import HomePage from './pages/HomePage'
import EditorPage from './pages/EditorPage'
import TemplatesPage from './pages/TemplatesPage'

// Hash router so the static build works on any host (and inside Tauri) without
// server-side rewrites.
const router = createHashRouter([
  { path: '/', element: <HomePage /> },
  { path: '/templates', element: <TemplatesPage /> },
  { path: '/templates/:category', element: <TemplatesPage /> },
  { path: '/editor/:docId', element: <EditorPage /> },
])

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
)
