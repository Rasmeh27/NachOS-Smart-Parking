/** Reloj de la simulacion: se puede pausar y acelerar sin tocar la hora real mostrada al usuario. */
export class SimClock {
  private base = 0
  private anchor = performance.now()
  private rate = 1
  private running = true
  private timers = new Set<{ at: number; run: () => void }>()
  private frame = 0
  private manual = false

  now(): number {
    return this.running && !this.manual ? this.base + ((performance.now() - this.anchor) / 1000) * this.rate : this.base
  }

  get paused() {
    return !this.running
  }

  pause() {
    if (!this.running) return
    this.base = this.now()
    this.running = false
  }

  resume() {
    if (this.running) return
    this.anchor = performance.now()
    this.running = true
    this.loop()
  }

  setRate(rate: number) {
    this.base = this.now()
    this.anchor = performance.now()
    this.rate = rate
  }

  /** En modo manual el tiempo solo avanza con step(): asi se exporta video a cadencia exacta. */
  setManual(manual: boolean) {
    this.base = this.now()
    this.anchor = performance.now()
    this.manual = manual
    this.loop()
  }

  step(seconds: number) {
    if (!this.manual || !this.running) return
    this.base += seconds * this.rate
    this.runDue()
  }

  /** Ejecuta `run` cuando el reloj de la simulacion llegue a `now + seconds`. */
  after(seconds: number, run: () => void): () => void {
    const timer = { at: this.now() + seconds, run }
    this.timers.add(timer)
    this.loop()
    return () => this.timers.delete(timer)
  }

  sleep(seconds: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new DOMException('Cancelado', 'AbortError'))
      const cancel = this.after(seconds, () => {
        signal?.removeEventListener('abort', abort)
        resolve()
      })
      const abort = () => {
        cancel()
        reject(new DOMException('Cancelado', 'AbortError'))
      }
      signal?.addEventListener('abort', abort, { once: true })
    })
  }

  clear() {
    this.timers.clear()
  }

  private runDue() {
    const now = this.now()
    for (const timer of [...this.timers].sort((a, b) => a.at - b.at)) {
      if (timer.at <= now && this.timers.delete(timer)) timer.run()
    }
  }

  private loop() {
    if (this.frame || this.timers.size === 0 || !this.running || this.manual) return
    this.frame = window.setTimeout(() => {
      this.frame = 0
      if (!this.manual) this.runDue()
      this.loop()
    }, 32)
  }
}

export const simClock = new SimClock()
