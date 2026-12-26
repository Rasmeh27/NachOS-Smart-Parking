/**
 * Refraccion de borde para los paneles de vidrio. Un filtro SVG desplaza el fondo segun un mapa con la forma
 * del panel, como el canto curvo de una lente. Solo Chromium admite filtros SVG en backdrop-filter; en otros
 * navegadores, y en niveles graficos inferiores, queda el desenfoque o un relleno casi opaco (ver index.css).
 */
const NS = 'http://www.w3.org/2000/svg'
const BEZEL = 20
const STRENGTH = 58
const BLUR = 13
/** Tamanos redondeados: paneles casi iguales comparten filtro. */
const GRID = 4

const supported = () =>
  typeof CSS !== 'undefined' && /Chrom(e|ium)|Edg\//.test(navigator.userAgent) && CSS.supports('backdrop-filter', 'url(#a)')

/** Rojo y verde codifican el desplazamiento horizontal y vertical; 128 es "sin desplazar". */
export function displacementMap(width: number, height: number, radius: number, bezel = BEZEL): Uint8ClampedArray<ArrayBuffer> {
  const data = new Uint8ClampedArray(width * height * 4)
  const r = Math.min(radius, width / 2, height / 2)
  const band = Math.min(bezel, width / 2, height / 2)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = x + 0.5 - width / 2
      const py = y + 0.5 - height / 2
      const qx = Math.abs(px) - (width / 2 - r)
      const qy = Math.abs(py) - (height / 2 - r)
      let nx: number
      let ny: number
      let inside: number
      if (qx > 0 && qy > 0) {
        const length = Math.hypot(qx, qy)
        nx = (qx / length) * Math.sign(px)
        ny = (qy / length) * Math.sign(py)
        inside = r - length
      } else if (qx > qy) {
        nx = Math.sign(px)
        ny = 0
        inside = r - qx
      } else {
        nx = 0
        ny = Math.sign(py)
        inside = r - qy
      }
      const t = 1 - Math.min(1, Math.max(0, inside) / band)
      const bend = t * t * t
      const i = (y * width + x) * 4
      data[i] = 128 - nx * bend * 127
      data[i + 1] = 128 - ny * bend * 127
      data[i + 2] = 128
      data[i + 3] = 255
    }
  }
  return data
}

const node = (name: string, attributes: Record<string, string | number>) => {
  const element = document.createElementNS(NS, name)
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value))
  return element
}

export function startGlass(): () => void {
  if (!supported()) return () => {}
  const svg = node('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' })
  document.body.append(svg)
  const filters = new Map<string, number>()
  const timers = new Map<Element, number>()

  const filterFor = (width: number, height: number, radius: number): string => {
    const id = `glass-${width}-${height}-${radius}`
    if (!filters.has(id)) {
      // A media resolucion basta: el mapa es suave y el navegador lo interpola
      const w = Math.max(2, Math.round(width / 2))
      const h = Math.max(2, Math.round(height / 2))
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
      canvas.getContext('2d')!.putImageData(new ImageData(displacementMap(w, h, radius / 2, BEZEL / 2), w, h), 0, 0)
      const area = { x: 0, y: 0, width, height }
      const filter = node('filter', { id, ...area, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })
      filter.append(
        node('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: BLUR, result: 'soft' }),
        node('feImage', { href: canvas.toDataURL(), ...area, preserveAspectRatio: 'none', result: 'map' }),
        node('feDisplacementMap', { in: 'soft', in2: 'map', scale: STRENGTH, xChannelSelector: 'R', yChannelSelector: 'G' }),
      )
      svg.append(filter)
    }
    filters.set(id, performance.now())
    // Los tamanos intermedios de una animacion no deben acumularse
    if (filters.size > 24) {
      const [oldest] = [...filters].sort((a, b) => a[1] - b[1])[0]!
      filters.delete(oldest)
      svg.querySelector(`#${CSS.escape(oldest)}`)?.remove()
    }
    return id
  }

  const apply = (element: HTMLElement) => {
    const snap = (value: number) => Math.round(value / GRID) * GRID
    const width = snap(element.offsetWidth)
    const height = snap(element.offsetHeight)
    if (width < 24 || height < 24) return
    const radius = Math.round(parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0)
    element.style.setProperty('--glass-lens', `url(#${filterFor(width, height, radius)})`)
  }

  const resize = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      // Mientras cambia de tamano se usa solo el desenfoque: regenerar el mapa en cada cuadro seria caro
      ;(target as HTMLElement).style.removeProperty('--glass-lens')
      window.clearTimeout(timers.get(target))
      timers.set(target, window.setTimeout(() => target.isConnected && apply(target as HTMLElement), 140))
    }
  })
  const known = new WeakSet<Element>()
  const scan = (root: ParentNode) => {
    for (const element of root.querySelectorAll('.panel')) {
      if (known.has(element)) continue
      known.add(element)
      resize.observe(element)
    }
  }
  scan(document)
  const mutations = new MutationObserver((records) => {
    for (const record of records) {
      for (const added of record.addedNodes) if (added instanceof HTMLElement) scan(added.parentElement ?? document)
      for (const removed of record.removedNodes) {
        if (!(removed instanceof HTMLElement)) continue
        for (const element of [removed, ...removed.querySelectorAll('.panel')]) {
          resize.unobserve(element)
          window.clearTimeout(timers.get(element))
          timers.delete(element)
        }
      }
    }
  })
  mutations.observe(document.body, { childList: true, subtree: true })
  return () => {
    mutations.disconnect()
    resize.disconnect()
    for (const timer of timers.values()) window.clearTimeout(timer)
    svg.remove()
  }
}
