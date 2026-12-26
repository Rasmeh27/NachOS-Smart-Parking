import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './index.css'

const CarLab = lazy(() => import('./lab/CarLab').then((module) => ({ default: module.CarLab })))
const lab = import.meta.env.DEV && new URLSearchParams(window.location.search).get('lab') === 'cars'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense>{lab ? <CarLab /> : <App />}</Suspense>
  </StrictMode>,
)
