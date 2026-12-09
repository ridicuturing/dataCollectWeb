import React from 'react'
import { createRoot } from 'react-dom/client'
import LogsPage from './LogsPage'
import '../ui/theme.css'
import './logs.css'

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LogsPage />
  </React.StrictMode>,
)
