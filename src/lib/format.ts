import { BUSINESS_TIME_ZONE } from './metrics'

const brlFormatter = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export const brl = (value: number | null | undefined) => brlFormatter.format(Number(value) || 0)

export const num = (value: number | null | undefined, digits = 2) =>
  (Number(value) || 0).toLocaleString('pt-BR', { maximumFractionDigits: digits, minimumFractionDigits: 0 })

export const pct = (value: number | null | undefined) =>
  value == null || !Number.isFinite(value) ? '-' : `${value.toFixed(1).replace('.', ',')}%`

export const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

const dateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: BUSINESS_TIME_ZONE,
})

export const dateTime = (iso: string | null | undefined) => (iso ? dateTimeFormatter.format(new Date(iso)) : '-')

const timeFormatter = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: BUSINESS_TIME_ZONE })
export const timeOnly = (iso: string | null | undefined) => (iso ? timeFormatter.format(new Date(iso)) : '-')

export function duration(minutes: number | null | undefined) {
  if (minutes == null || !Number.isFinite(minutes)) return '-'
  const total = Math.max(0, Math.round(minutes))
  const hours = Math.floor(total / 60)
  const rest = total % 60
  return hours ? `${hours}h${rest ? ` ${String(rest).padStart(2, '0')}min` : ''}` : `${rest} min`
}

// "aaaa-mm-ddThh:mm" no fuso do navegador, para <input type="datetime-local">
export function toLocalInput(ms: number) {
  const t = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}T${pad(t.getHours())}:${pad(t.getMinutes())}`
}

export function shiftFromHour(date = new Date()) {
  const hour = Number(
    new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', hour12: false, timeZone: BUSINESS_TIME_ZONE }).format(date),
  )
  return hour < 15 ? 'manha' : hour < 19 ? 'tarde' : 'noite'
}

export const SHIFT_LABEL: Record<string, string> = { manha: 'Manhã', tarde: 'Tarde', noite: 'Noite' }

export function slugify(text: string) {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
}

export const byName = <T extends { name: string }>(a: T, b: T) =>
  a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })
