import './i18n/dict'
import React from 'react'
import ReactDOM from 'react-dom/client'
import { createHashRouter, RouterProvider } from 'react-router-dom'
import { OverlayHost } from '@artboard/editor'
import './index.css'
import '@artboard/editor/styles.css'
import HomePage from './pages/HomePage'
import EditorPage from './pages/EditorPage'
import TemplatesPage from './pages/TemplatesPage'
import DesignsPage from './pages/DesignsPage'

// Hash router so the static build works on any host (and inside Tauri) without
// server-side rewrites.
const router = createHashRouter([
  { path: '/', element: <HomePage /> },
  { path: '/templates', element: <TemplatesPage /> },
  { path: '/templates/:category', element: <TemplatesPage /> },
  { path: '/designs', element: <DesignsPage /> },
  { path: '/editor/:docId', element: <EditorPage /> },
])

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RouterProvider router={router} />
    {/* toasts & dialogs for the site pages (the editor reuses the same host) */}
    <OverlayHost />
  </React.StrictMode>,
)
