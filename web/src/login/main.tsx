import React from 'react'
import { createRoot } from 'react-dom/client'
import LoginPage from './LoginPage'
import '../ui/theme.css'
import './login.css'

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LoginPage />
  </React.StrictMode>,
)
