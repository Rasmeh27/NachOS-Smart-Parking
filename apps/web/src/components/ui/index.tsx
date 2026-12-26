import { animate, motion } from 'motion/react'
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { LOGO, type VectorArt } from '@/config/brand'
import { STATUS } from '@/config/status'
import type { SpotStatus } from '@/types/domain'
import { prefersReducedMotion } from '@/hooks/useReducedMotion'

export const cx = (...values: (string | false | null | undefined)[]) => values.filter(Boolean).join(' ')

type Side = 'top' | 'right' | 'bottom' | 'left'
const TIP_POSITION: Record<Side, string> = {
  top: 'bottom-full left-1/2 mb-2 -translate-x-1/2',
  bottom: 'top-full left-1/2 mt-2 -translate-x-1/2',
  right: 'left-full top-1/2 ml-3 -translate-y-1/2',
  left: 'right-full top-1/2 mr-3 -translate-y-1/2',
}

export function Tip({ label, side = 'top' }: { label: string; side?: Side }) {
  return (
    <span
      aria-hidden
      className={cx(
        'pointer-events-none absolute z-50 rounded-lg bg-ink px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover/tip:opacity-100 group-focus-visible/tip:opacity-100 max-md:hidden',
        TIP_POSITION[side],
      )}
    >
      {label}
    </span>
  )
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  active?: boolean
  tip?: Side | false
  size?: number
  children: ReactNode
}

export function IconButton({ label, active, tip = 'top', size = 40, className, children, ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={tip ? undefined : label}
      style={{ width: size, height: size }}
      className={cx(
        'group/tip relative grid shrink-0 place-items-center rounded-xl transition-[background-color,transform] duration-150 active:scale-[0.93] disabled:opacity-40',
        active ? 'tint' : 'text-[#2f2f36] hover:bg-white/65',
        className,
      )}
      {...rest}
    >
      {children}
      {tip && <Tip label={label} side={tip} />}
    </button>
  )
}

type Variant = 'primary' | 'secondary' | 'dark' | 'quiet' | 'danger'
const VARIANTS: Record<Variant, string> = {
  primary: 'tint hover:brightness-110',
  secondary: 'tile text-ink hover:brightness-[1.04]',
  dark: 'bg-[#34343a] text-white hover:bg-[#45454d]',
  quiet: 'text-[#2f2f36] hover:bg-white/65',
  danger: 'tile text-[#a82c2c] hover:brightness-[1.04]',
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  small?: boolean
}

export function Button({ variant = 'secondary', small, className, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-medium whitespace-nowrap transition-[filter,transform,background-color] duration-150 active:scale-[0.97] disabled:opacity-45',
        small ? 'h-8 px-3 text-[13px]' : 'h-10 px-4 text-sm',
        VARIANTS[variant],
        className,
      )}
      {...rest}
    />
  )
}

interface SegmentedProps<T extends string> {
  value: T
  options: { value: T; label: string; icon?: ReactNode }[]
  onChange: (value: T) => void
  label: string
  small?: boolean
  className?: string
}

export function Segmented<T extends string>({ value, options, onChange, label, small, className }: SegmentedProps<T>) {
  const group = useId()
  return (
    <div role="radiogroup" aria-label={label} className={cx('well flex rounded-xl p-1', className)}>
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cx(
              'relative flex flex-1 items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-colors duration-150',
              small ? 'h-7 px-2.5 text-[13px]' : 'h-8 px-3 text-[13px]',
              active ? 'text-ink' : 'text-muted hover:text-ink',
            )}
          >
            {active && (
              <motion.span
                layoutId={group}
                transition={{ type: 'spring', stiffness: 480, damping: 38 }}
                className="absolute inset-0 rounded-lg bg-white/90 shadow-[inset_0_1px_0_#fff,0_1px_3px_rgb(30_12_60/0.18),0_4px_10px_-6px_rgb(30_12_60/0.3)]"
              />
            )}
            <span className="relative flex items-center gap-1.5">
              {option.icon}
              {option.label}
            </span>
          </button>
        )
      })}
    </div>
  )
}

export function StatusBadge({ status, className }: { status: SpotStatus; className?: string }) {
  const { label, icon: Icon, color, soft } = STATUS[status]
  return (
    <span
      className={cx('inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap', className)}
      style={{ color, background: soft }}
    >
      <Icon size={13} strokeWidth={2.4} aria-hidden />
      {label}
    </span>
  )
}

/** Cuenta hasta el nuevo valor sin renderizar React en cada paso. */
export function AnimatedNumber({ value, suffix = '' }: { value: number; suffix?: string }) {
  const node = useRef<HTMLSpanElement>(null)
  const shown = useRef(value)
  useEffect(() => {
    const element = node.current
    if (!element) return
    if (prefersReducedMotion() || shown.current === value) {
      shown.current = value
      element.textContent = `${value}${suffix}`
      return
    }
    const controls = animate(shown.current, value, {
      duration: 0.7,
      ease: [0.22, 0.8, 0.26, 1],
      onUpdate: (current) => {
        shown.current = current
        element.textContent = `${Math.round(current)}${suffix}`
      },
    })
    return () => controls.stop()
  }, [value, suffix])
  return (
    <span ref={node} className="tabular">
      {value}
      {suffix}
    </span>
  )
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx('relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200', checked ? 'tint' : 'well')}
    >
      <span className={cx('absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform duration-200', checked && 'translate-x-4')} />
    </button>
  )
}

export function SimulatedTag({ className }: { className?: string }) {
  return (
    <span className={cx('inline-flex h-6 items-center rounded-full border border-dashed border-primary/50 bg-white/85 px-2.5 text-xs font-medium text-primary-dark whitespace-nowrap', className)}>
      Datos simulados
    </span>
  )
}

function Art({ art, height, label, className }: { art: VectorArt; height: number; label?: string; className?: string }) {
  return (
    <svg
      width={(art.width / art.height) * height}
      height={height}
      viewBox={`0 0 ${art.width} ${art.height}`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cx('shrink-0', className)}
    >
      {art.paths.map(({ color, d }) => (
        <path key={color} d={d} fill={color} fillRule="evenodd" />
      ))}
    </svg>
  )
}

export const LogoMark = ({ height = 30, className }: { height?: number; className?: string }) => (
  <Art art={LOGO.mark} height={height} label="NachOS" className={className} />
)

/** Logotipo con el nombre del producto. */
export function ProductName({ height = 15, className }: { height?: number; className?: string }) {
  return (
    <span className={cx('flex items-baseline gap-[0.45em] whitespace-nowrap', className)} style={{ fontSize: height * 1.12 }}>
      <Art art={LOGO.wordmark} height={height} label="NachOS" />
      <span className="leading-none font-medium tracking-tight">Smart Parking</span>
    </span>
  )
}
