import { buildAlerts, startOfMetricWindow } from '../lib/metrics'
import type { Batch, Protein } from '../types'
import type { useWs } from './context'

type Ws = ReturnType<typeof useWs>

export const CATEGORY_LABEL: Record<string, string> = {
  proteinas: 'Proteínas',
  carboidrato: 'Carboidrato',
  hortifruti: 'Hortifruti',
  secos_graos: 'Secos e grãos',
  laticinios: 'Laticínios',
  bebidas_insumos: 'Bebidas',
  embalagens: 'Embalagens',
  outros: 'Outros',
}

export const CATEGORY_ORDER = [
  'proteinas',
  'secos_graos',
  'carboidrato',
  'bebidas_insumos',
  'hortifruti',
  'laticinios',
  'embalagens',
  'outros',
] as const

export const MOVEMENT_LABEL: Record<string, string> = {
  entrada: 'Entrada',
  saida: 'Saída',
  producao: 'Produção',
  transferencia: 'Transferência',
  ajuste: 'Ajuste',
  saldo_inicial: 'Saldo inicial',
}

export const MOVEMENT_PILL: Record<string, string> = {
  entrada: 'p-ok',
  producao: 'p-info',
  saida: 'p-low',
  transferencia: 'p-new',
}

export const categoryName = (item: Protein) => (item.kind === 'subproduto' ? 'Subproduto' : CATEGORY_LABEL[item.category] ?? 'Outros')

// itens que entram no controle de estoque
export function controlled(ws: Ws) {
  return ws.items.filter((i) => i.active && i.stock_controlled)
}

// insumo que passa pela produção (tem subproduto vinculado)
export const goesToProduction = (ws: Ws, item: Protein) => item.kind === 'insumo' && ws.subsOf(item.id).length > 0

export type StockState = { label: string; pill: string; tone: 'zero' | 'low' | 'good' | '' }

export function stockStatus(total: number, min: number | null): StockState {
  if (total < -1e-9) return { label: 'Negativo', pill: 'p-zero', tone: 'zero' }
  if (Math.abs(total) < 1e-9) return { label: 'Zerado', pill: 'p-zero', tone: 'zero' }
  if (min == null) return { label: 'Sem mínimo', pill: 'p-none', tone: '' }
  if (total < min) return { label: 'Abaixo do mínimo', pill: 'p-low', tone: 'low' }
  return { label: 'OK', pill: 'p-ok', tone: 'good' }
}

export function metricBatches(ws: Ws) {
  const start = startOfMetricWindow(ws.yieldWindowDays).getTime()
  return ws.doneBatches.filter((b) => !b.voided_at && new Date(b.recorded_at).getTime() >= start)
}

export function latestBatches(ws: Ws) {
  const latest = new Map<string, Batch>()
  for (const b of ws.doneBatches) {
    if (b.voided_at) continue
    const current = latest.get(b.protein_id)
    if (!current || current.recorded_at < b.recorded_at) latest.set(b.protein_id, b)
  }
  return [...latest.values()]
}

export function productionAlerts(ws: Ws) {
  const proteins = ws.items.filter((i) => i.active && i.kind === 'insumo')
  return buildAlerts(proteins, metricBatches(ws), latestBatches(ws), ws.alertThreshold, ws.showCosts)
}

export function stockAlerts(ws: Ws) {
  if (!ws.opened) return []
  return controlled(ws).filter((i) => {
    const total = ws.balance(i.id)
    return total < -1e-9 || (i.min_stock_kg != null && total < i.min_stock_kg)
  })
}

export function subStats(ws: Ws, subId: string, insumoId?: string) {
  let gross = 0
  let net = 0
  let count = 0
  for (const b of ws.doneBatches) {
    if (b.voided_at || b.subproduct_id !== subId || (insumoId && b.protein_id !== insumoId)) continue
    gross += b.gross_qty
    net += b.net_qty
    count += 1
  }
  return { count, gross, net, yieldPct: gross > 0 ? (net / gross) * 100 : null }
}

export function yieldOf(batches: Batch[]) {
  let gross = 0
  let net = 0
  for (const b of batches) {
    gross += b.gross_qty
    net += b.net_qty
  }
  return { gross, net, yieldPct: gross > 0 ? (net / gross) * 100 : null }
}

export const minutesBetween = (a: string | null, b: string | null) =>
  a && b ? (new Date(b).getTime() - new Date(a).getTime()) / 60000 : null
