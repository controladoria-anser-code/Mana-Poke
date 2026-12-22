import { describe, expect, it } from 'vitest'
import type { Ficha, FichaItem, Protein } from '../types'
import { cmvStatus, convert, fichaCost, type CostContext } from './costs'

function item(partial: Partial<Protein> & Pick<Protein, 'id' | 'name'>): Protein {
  return {
    slug: partial.id,
    category: 'proteinas',
    unit: 'kg',
    cost: null,
    target_yield: null,
    min_stock_kg: null,
    active: true,
    created_at: '',
    kind: 'insumo',
    purchase_unit: null,
    purchase_factor: 1,
    correction_factor: 1,
    default_location_id: null,
    stock_controlled: true,
    notes: null,
    ...partial,
  }
}

function ficha(partial: Partial<Ficha> & Pick<Ficha, 'id' | 'name'>): Ficha {
  return {
    kind: 'prato',
    category: null,
    sizes: ['Único'],
    prices: [null],
    yield_qty: null,
    yield_unit: 'g',
    shelf_life: null,
    storage: null,
    notes: null,
    active: true,
    created_at: '',
    updated_at: '',
    updated_by_name: null,
    target_markup: 3,
    ...partial,
  }
}

const line = (recipe: string, partial: Partial<FichaItem>): FichaItem => ({
  id: Math.random().toString(),
  recipe_id: recipe,
  protein_id: null,
  sub_recipe_id: null,
  protein_name: '',
  quantities: [],
  unit: 'g',
  correction_factor: 1,
  position: 0,
  ...partial,
})

describe('custo das fichas', () => {
  const items = [
    item({ id: 'arroz', name: 'Arroz', cost: 10, unit: 'kg' }),
    item({ id: 'cenoura', name: 'Cenoura', cost: 5.9, unit: 'kg', correction_factor: 1.1, category: 'hortifruti' }),
    item({ id: 'bowl', name: 'Bowl', cost: 2, unit: 'un', category: 'embalagens' }),
    item({ id: 'shoyu', name: 'Shoyu', cost: 8, unit: 'l' }),
    item({ id: 'salmao-cortado', name: 'Salmão cortado', kind: 'subproduto', cost: null }),
  ]
  const preparo = ficha({ id: 'base', name: 'Arroz temperado', kind: 'preparo', yield_qty: 1000, yield_unit: 'g' })
  const prato = ficha({ id: 'poke', name: 'Poke', sizes: ['P', 'G'], prices: [40, 50] })
  const ctx: CostContext = {
    items: new Map(items.map((i) => [i.id, i])),
    fichas: new Map([preparo, prato].map((f) => [f.id, f])),
    fichaItems: new Map([
      ['base', [line('base', { protein_id: 'arroz', quantities: [800], unit: 'g' })]],
      [
        'poke',
        [
          line('poke', { sub_recipe_id: 'base', quantities: [100, 200], unit: 'g' }),
          line('poke', { protein_id: 'cenoura', quantities: [20, 40], unit: 'g' }),
          line('poke', { protein_id: 'shoyu', quantities: [30, 30], unit: 'ml' }),
          line('poke', { protein_id: 'bowl', quantities: [1, 1], unit: 'un' }),
          line('poke', { protein_id: 'salmao-cortado', quantities: [80, null], unit: 'g' }),
        ],
      ],
    ]),
    estimateSubproduct: (id) => (id === 'salmao-cortado' ? 100 : null),
  }

  it('converte g/kg e ml/L e recusa unidades incompatíveis', () => {
    expect(convert(500, 'g', 'kg')).toBe(0.5)
    expect(convert(2, 'l', 'ml')).toBe(2000)
    expect(convert(1, 'un', 'kg')).toBeNaN()
  })

  it('soma ingredientes, aplica FC do insumo, preparo pelo rendimento e separa embalagem', () => {
    const small = fichaCost(ctx, prato, 0)
    // preparo: 0,8 kg × 10 = 8,00 por 1000 g → 0,008/g × 100 g = 0,80
    // cenoura: 0,02 kg × 5,90 × 1,1 = 0,1298 · shoyu: 0,03 L × 8 = 0,24 · bowl 2 · salmão (estimado) 0,08 × 100 = 8
    expect(small.total).toBeCloseTo(0.8 + 0.1298 + 0.24 + 2 + 8, 4)
    expect(small.packaging).toBeCloseTo(2)
    expect(small.ingredients).toBeCloseTo(small.total - 2)
    expect(small.estimated).toBe(true)

    const big = fichaCost(ctx, prato, 1)
    expect(big.total).toBeCloseTo(1.6 + 0.2596 + 0.24 + 2, 4)
  })

  it('CMV dentro ou acima da meta', () => {
    expect(cmvStatus(10, 40, 32).tone).toBe('ok')
    expect(cmvStatus(14, 40, 32).tone).toBe('zero')
    expect(cmvStatus(14, null, 32).tone).toBe('none')
  })

  it('preparo que usa a si mesmo não entra em loop', () => {
    const loop: CostContext = {
      ...ctx,
      fichaItems: new Map([['base', [line('base', { sub_recipe_id: 'base', quantities: [10] })]]]),
    }
    expect(fichaCost(loop, preparo, 0).bad).toBe(true)
  })
})
