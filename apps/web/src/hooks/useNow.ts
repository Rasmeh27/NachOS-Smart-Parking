import { useSyncExternalStore } from 'react'

let now = Date.now()
let timer = 0
const listeners = new Set<() => void>()

const subscribe = (notify: () => void) => {
  listeners.add(notify)
  if (listeners.size === 1) {
    now = Date.now()
    timer = window.setInterval(() => {
      now = Date.now()
      for (const listener of listeners) listener()
    }, 1000)
  }
  return () => {
    listeners.delete(notify)
    if (listeners.size === 0) window.clearInterval(timer)
  }
}

/** Un unico temporizador para todos los cronometros de la pantalla. */
export const useNow = () => useSyncExternalStore(subscribe, () => now)
