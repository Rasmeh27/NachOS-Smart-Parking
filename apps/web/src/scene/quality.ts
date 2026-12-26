import type { Quality } from '@/stores/sceneStore'

/**
 * Decide el nivel grafico con cuadros realmente consecutivos. La escena dibuja solo cuando algo cambia, asi
 * que una pausa entre cuadros es reposo, no lentitud: contarla haria bajar la calidad sin motivo.
 */
const SAMPLE = 50
const WARMUP = 12
/** Mas que esto no es un cuadro lento: es una pausa, una pestana oculta o un paron puntual. */
const GAP_MS = 180
const SLOW_MS = 21
const FAST_MS = 17.4
const STABLE_SAMPLES = 8

const ORDER: Quality[] = ['low', 'medium', 'high']

export class QualityGovernor {
  private last = -Infinity
  private streak = 0
  private total = 0
  private count = 0
  private stable = 0
  private slow = 0
  private promotions = 0

  /** Devuelve el nuevo nivel, o null si no hay que cambiar. */
  frame(now: number, current: Quality): Quality | null {
    const delta = now - this.last
    this.last = now
    if (delta > GAP_MS || delta <= 0) {
      this.restart()
      return null
    }
    // Los primeros cuadros tras una pausa incluyen el arranque del dibujo
    if (++this.streak <= WARMUP) return null
    this.total += delta
    if (++this.count < SAMPLE) return null
    const mean = this.total / this.count
    this.total = this.count = 0
    const level = ORDER.indexOf(current)

    if (mean > SLOW_MS) {
      this.stable = 0
      // Dos muestras seguidas: un tiron aislado no basta
      if (++this.slow < 2 || level === 0) return null
      this.reset()
      return ORDER[level - 1]!
    }
    this.slow = 0
    if (mean < FAST_MS && level < 2 && this.promotions < 1 && ++this.stable >= STABLE_SAMPLES) {
      // Una sola oportunidad de subir, para no oscilar entre dos niveles
      this.promotions++
      this.reset()
      return ORDER[level + 1]!
    }
    return null
  }

  private restart() {
    this.streak = this.total = this.count = 0
  }

  private reset() {
    this.restart()
    this.slow = this.stable = 0
  }
}
