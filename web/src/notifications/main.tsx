import React from 'react'
import { createRoot } from 'react-dom/client'
import NotificationsPage from './NotificationsPage'
import '../ui/theme.css'
import './notifications.css'

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <NotificationsPage />
  </React.StrictMode>,
)
