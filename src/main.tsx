import { createRoot } from 'react-dom/client'
import '@fontsource-variable/host-grotesk'
import './styles.css'
import { App } from './App.tsx'
createRoot(document.getElementById('racine')!).render(<App />)
