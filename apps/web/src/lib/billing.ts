import type { Settings } from '@/types/domain'

/** Importe proporcional al tiempo, descontada la cortesia. Devuelve null si la facturacion esta apagada. */
export function estimateAmount(seconds: number, billing: Settings['billing']): number | null {
  if (!billing.enabled) return null
  const billable = Math.max(0, seconds - billing.graceMinutes * 60)
  return Math.round((billable / 3600) * billing.ratePerHour * 100) / 100
}

const money = new Intl.NumberFormat('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const formatMoney = (amount: number) => `RD$ ${money.format(amount)}`
