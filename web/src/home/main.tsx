import React from 'react'
import { createRoot } from 'react-dom/client'
import HomePage from './HomePage'
import '../ui/theme.css'
import './home.css'

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HomePage />
  </React.StrictMode>,
)
