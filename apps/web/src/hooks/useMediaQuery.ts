import { useCallback, useSyncExternalStore } from 'react'

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      const media = window.matchMedia(query)
      media.addEventListener('change', notify)
      return () => media.removeEventListener('change', notify)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}

/** Telefono o pantalla muy baja en horizontal: experiencia tactil propia. */
export const useIsMobile = () => useMediaQuery('(max-width: 767px), (max-height: 480px) and (pointer: coarse)')
export const useIsCompact = () => useMediaQuery('(max-width: 1179px)')

const onResize = (notify: () => void) => {
  window.addEventListener('resize', notify)
  return () => window.removeEventListener('resize', notify)
}
export const useWindowWidth = () => useSyncExternalStore(onResize, () => window.innerWidth)
