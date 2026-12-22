import type { Ficha, FichaItem, Protein } from '../types'

// ---------------------------------------------------------------------------
// Custo das fichas técnicas
//
// - Insumo: custo médio atual × fator de correção (FC) do cadastro.
// - Subproduto: custo médio da produção; sem produção ainda, estimado por
//   custo do insumo ÷ rendimento (marcado como estimado).
// - Preparo: custo total da ficha ÷ rendimento, por unidade do rendimento.
// - CMV (regra da franquia) = ingredientes sem embalagem ÷ preço de venda.
// ---------------------------------------------------------------------------

const UNIT_GROUP: Record<string, string[]> = { g: ['g', 'kg'], kg: ['g', 'kg'], ml: ['ml', 'l'], l: ['ml', 'l'] }
const UNIT_FACTOR: Record<string, number> = { g: 0.001, kg: 1, ml: 0.001, l: 1 }

export function unitsFor(unit: string): string[] {
  return UNIT_GROUP[unit] ?? [unit]
}

export function convert(quantity: number, from: string, to: string) {
  if (from === to) return quantity
  if (UNIT_FACTOR[from] != null && UNIT_FACTOR[to] != null && (UNIT_GROUP[from] ?? []).includes(to)) {
    return (quantity * UNIT_FACTOR[from]) / UNIT_FACTOR[to]
  }
  return NaN
}

export const unitLabel = (unit: string) => (unit === 'l' ? 'L' : unit)

// unidade "grande" do rendimento de um preparo (g → kg, ml → L)
export const bigUnit = (unit: string) => (unit === 'g' ? 'kg' : unit === 'ml' ? 'l' : unit)

export type CostContext = {
  items: Map<string, Protein>
  fichas: Map<string, Ficha>
  fichaItems: Map<string, FichaItem[]>
  // custo estimado de subproduto ainda sem custo médio (custo do insumo ÷ rendimento)
  estimateSubproduct: (subproductId: string) => number | null
}

export type UnitCost = { cost: number; unit: string; estimated: boolean; correction: number }

export function unitCost(ctx: CostContext, line: Pick<FichaItem, 'protein_id' | 'sub_recipe_id'>, seen = new Set<string>()): UnitCost {
  if (line.sub_recipe_id) {
    const ficha = ctx.fichas.get(line.sub_recipe_id)
    if (!ficha || seen.has(ficha.id)) return { cost: NaN, unit: ficha?.yield_unit ?? 'g', estimated: false, correction: 1 }
    const nextSeen = new Set(seen).add(ficha.id)
    const total = fichaCost(ctx, ficha, 0, nextSeen)
    const yieldQty = Number(ficha.yield_qty)
    return {
      cost: yieldQty > 0 ? total.total / yieldQty : NaN,
      unit: ficha.yield_unit,
      estimated: total.estimated,
      correction: 1,
    }
  }

  const item = line.protein_id ? ctx.items.get(line.protein_id) : undefined
  if (!item) return { cost: NaN, unit: 'un', estimated: false, correction: 1 }
  if (item.kind === 'subproduto') {
    if (item.cost != null && item.cost > 0) return { cost: item.cost, unit: item.unit, estimated: false, correction: 1 }
    const estimate = ctx.estimateSubproduct(item.id)
    return { cost: estimate ?? NaN, unit: item.unit, estimated: true, correction: 1 }
  }
  const correction = Number(item.correction_factor) || 1
  return { cost: item.cost == null ? NaN : item.cost * correction, unit: item.unit, estimated: false, correction }
}

export type LineCost = { cost: number; estimated: boolean; bad: boolean }

export function lineCost(
  ctx: CostContext,
  line: Pick<FichaItem, 'protein_id' | 'sub_recipe_id' | 'unit' | 'quantities' | 'correction_factor'>,
  sizeIndex: number,
  seen?: Set<string>,
): LineCost {
  const qty = Number(line.quantities[sizeIndex]) || 0
  if (!qty || (!line.protein_id && !line.sub_recipe_id)) return { cost: 0, estimated: false, bad: false }
  const uc = unitCost(ctx, line, seen)
  const value = convert(qty, line.unit, uc.unit) * (Number(line.correction_factor) || 1) * uc.cost
  return { cost: value, estimated: uc.estimated, bad: !Number.isFinite(value) }
}

export function isPackaging(ctx: CostContext, line: Pick<FichaItem, 'protein_id'>) {
  const item = line.protein_id ? ctx.items.get(line.protein_id) : undefined
  return item?.category === 'embalagens'
}

export type FichaCost = { total: number; ingredients: number; packaging: number; estimated: boolean; bad: boolean }

export function fichaCost(
  ctx: CostContext,
  ficha: Pick<Ficha, 'id'>,
  sizeIndex: number,
  seen = new Set<string>([ficha.id]),
  lines?: FichaItem[],
): FichaCost {
  let total = 0
  let packaging = 0
  let estimated = false
  let bad = false
  for (const line of lines ?? ctx.fichaItems.get(ficha.id) ?? []) {
    const result = lineCost(ctx, line, sizeIndex, seen)
    if (result.bad) bad = true
    else {
      total += result.cost
      if (isPackaging(ctx, line)) packaging += result.cost
    }
    if (result.estimated) estimated = true
  }
  return { total, ingredients: total - packaging, packaging, estimated, bad }
}

export type CmvStatus = { label: string; tone: 'ok' | 'zero' | 'none' }

export function cmvStatus(ingredients: number, price: number | null | undefined, target: number): CmvStatus {
  if (!(Number(price) > 0)) return { label: 'Sem preço', tone: 'none' }
  const value = Math.round((ingredients / Number(price)) * 1000) / 10
  return value <= target ? { label: 'Dentro da meta', tone: 'ok' } : { label: 'Acima da meta', tone: 'zero' }
}

// pior CMV entre os tamanhos (para ordenar cards)
export function worstCmv(ctx: CostContext, ficha: Ficha) {
  return Math.max(
    -1,
    ...ficha.sizes.map((_, index) => {
      const price = Number(ficha.prices[index]) || 0
      if (!price) return -1
      const cost = fichaCost(ctx, ficha, index)
      return cost.bad ? -1 : (cost.ingredients / price) * 100
    }),
  )
}

export function usedIn(ctx: CostContext, fichaId: string) {
  const users: Ficha[] = []
  for (const [recipeId, lines] of ctx.fichaItems) {
    if (lines.some((line) => line.sub_recipe_id === fichaId)) {
      const ficha = ctx.fichas.get(recipeId)
      if (ficha) users.push(ficha)
    }
  }
  return users
}
