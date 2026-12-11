import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { applyTheme, startingTheme } from './theme.ts'
import './styles.css'

applyTheme(startingTheme())
createRoot(document.getElementById('root')!).render(<App />)
