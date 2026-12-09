import React from 'react'
import { createRoot } from 'react-dom/client'
import LolPage from './LolPage'
import '../ui/theme.css'
import './lol.css'

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LolPage />
  </React.StrictMode>,
)
