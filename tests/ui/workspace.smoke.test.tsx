// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Profile } from '../../src/types'

// ---------------------------------------------------------------------------
// Supabase falso: cada tabela/view devolve linhas fixas; rpc e funções dão ok.

const ADMIN = 'u-admin'
const LOC_SECO = 'loc-seco'
const LOC_FRIO = 'loc-frio'
const now = Date.now()
const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString()

const item = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  slug: id,
  name,
  category: 'proteinas',
  unit: 'kg',
  cost: 50,
  target_yield: 80,
  min_stock_kg: 2,
  active: true,
  created_at: iso(10_000),
  kind: 'insumo',
  purchase_unit: null,
  purchase_factor: 1,
  correction_factor: 1,
  default_location_id: LOC_FRIO,
  stock_controlled: true,
  notes: null,
  ...extra,
})

const batch = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  protein_id: 'salmao',
  gross_qty: 10,
  net_qty: 8,
  yield_pct: 80,
  protein_cost_snapshot: 78.6,
  real_cost_kg: 98.25,
  shift: 'manha',
  responsible: 'Maria',
  notes: null,
  recorded_at: iso(300),
  created_by: ADMIN,
  voided_at: null,
  voided_by: null,
  void_reason: null,
  updated_at: iso(300),
  subproduct_id: 'salmao-cortado',
  status: 'done',
  started_at: iso(360),
  finished_at: iso(300),
  source_location_id: LOC_FRIO,
  dest_location_id: LOC_FRIO,
  moves_stock: true,
  ...extra,
})

const movement = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  item_id: 'arroz',
  item_name: 'Arroz japonês',
  category: 'secos_graos',
  unit: 'kg',
  kind: 'insumo',
  movement_type: 'entrada',
  quantity: 10,
  note: 'Atacadão · NF 1',
  created_by: ADMIN,
  created_at: iso(500),
  location_id: LOC_SECO,
  unit_cost: 14.8,
  supplier: 'Atacadão',
  invoice: '1',
  transfer_group: null,
  batch_id: null,
  audit_id: null,
  canceled_at: null,
  cancel_reason: null,
  canceled_by_name: null,
  created_by_name: 'Admin',
  edit_count: 0,
  ...extra,
})

const TABLES: Record<string, unknown[]> = {
  profiles: [],
  accounts: [{ id: 'acc', name: 'Mana Poke', slug: 'mana', trial_ends_at: null, created_at: iso(99_999) }],
  subscriptions: [],
  access_profiles: [
    { id: 'ap-admin', name: 'Administrador', is_admin: true, system_role: 'admin', permissions: ['inicio'], created_at: iso(9) },
    { id: 'ap-op', name: 'Operador', is_admin: false, system_role: 'operador', permissions: ['inicio', 'estoque', 'producao'], created_at: iso(8) },
  ],
  team_users_for_current_user: [
    { id: ADMIN, display_name: 'Admin', email: 'admin@x.com', enabled: true, access_profile_id: 'ap-admin', created_at: iso(9), has_records: true },
    { id: 'u-op', display_name: 'Cozinha', email: 'c@x.com', enabled: true, access_profile_id: 'ap-op', created_at: iso(9), has_records: false },
  ],
  proteins_for_current_user: [
    item('salmao', 'Salmão c/ pele', { cost: 78.6 }),
    item('frango', 'Frango', { cost: 16.58, purchase_unit: 'cx 12kg', purchase_factor: 12 }),
    item('atum', 'Atum', { cost: 67.7 }),
    item('arroz', 'Arroz japonês', { category: 'secos_graos', cost: 14.8, target_yield: null, default_location_id: LOC_SECO }),
    item('bowl', 'Bowl + tampa', { category: 'embalagens', unit: 'un', cost: 2, target_yield: null, default_location_id: LOC_SECO }),
    item('cenoura', 'Cenoura', { category: 'hortifruti', cost: 5.9, correction_factor: 1.1, stock_controlled: false, target_yield: null }),
    item('salmao-cortado', 'Salmão cortado', { kind: 'subproduto', cost: 98.25, target_yield: null }),
    item('frango-desfiado', 'Frango desfiado', { kind: 'subproduto', cost: null, target_yield: null }),
  ],
  subproduct_sources: [
    { subproduct_id: 'salmao-cortado', insumo_id: 'salmao' },
    { subproduct_id: 'frango-desfiado', insumo_id: 'frango' },
  ],
  stock_locations: [
    { id: LOC_SECO, name: 'Estoque seco', description: null, active: true, opened: true, created_at: iso(9_000) },
    { id: LOC_FRIO, name: 'Câmara fria', description: 'freezer do fundo', active: true, opened: false, created_at: iso(8_000) },
  ],
  stock_balances_for_current_user: [
    { item_id: 'arroz', location_id: LOC_SECO, on_hand: 12 },
    { item_id: 'salmao', location_id: LOC_FRIO, on_hand: 4 },
    { item_id: 'salmao-cortado', location_id: LOC_FRIO, on_hand: 8 },
    { item_id: 'bowl', location_id: LOC_SECO, on_hand: 1 },
  ],
  batches_for_current_user: [
    batch('b-open', { status: 'open', net_qty: null, yield_pct: null, real_cost_kg: null, started_at: iso(400), finished_at: null }),
    batch('b1'),
    batch('b2', { protein_id: 'frango', subproduct_id: 'frango-desfiado', gross_qty: 3, net_qty: 1.7, yield_pct: 56.7, recorded_at: iso(2_000) }),
    batch('b-legacy', { subproduct_id: null, moves_stock: false, started_at: null, finished_at: null, recorded_at: iso(20_000) }),
    batch('b-void', { voided_at: iso(100), void_reason: 'duplicado' }),
  ],
  stock_movements_for_current_user: [
    movement('m1'),
    movement('m2', { movement_type: 'saida', quantity: -2, note: 'Para o balcão', item_id: 'salmao-cortado', item_name: 'Salmão cortado', kind: 'subproduto', location_id: LOC_FRIO, created_at: iso(10) }),
    movement('m3', { movement_type: 'transferencia', quantity: -1, transfer_group: 'g1', note: 'Para Câmara fria' }),
    movement('m4', { movement_type: 'transferencia', quantity: 1, transfer_group: 'g1', location_id: LOC_FRIO, note: 'De Estoque seco' }),
    movement('m5', { movement_type: 'saldo_inicial', quantity: 3, audit_id: 'a1', note: 'Auditoria · contado 3 · sistema 0' }),
    movement('m6', { movement_type: 'producao', quantity: -10, batch_id: 'b1', item_id: 'salmao', item_name: 'Salmão c/ pele', location_id: LOC_FRIO }),
    movement('m7', { canceled_at: iso(5), cancel_reason: 'devolvido', edit_count: 1 }),
  ],
  stock_audits_for_current_user: [
    { id: 'a1', location_id: LOC_SECO, filter_label: 'Estoque inteiro', is_opening: true, created_at: iso(600), canceled_at: null, cancel_reason: null, created_by_name: 'Admin', canceled_by_name: null },
  ],
  stock_audit_items: [{ id: 'ai1', audit_id: 'a1', item_id: 'arroz', system_qty: 0, counted_qty: 3, unit_cost: 14.8 }],
  recipes_for_current_user: [
    {
      id: 'r-prep', name: 'Arroz temperado', kind: 'preparo', category: 'Bases', sizes: ['Único'], prices: [null], yield_qty: 1000, yield_unit: 'g',
      shelf_life: '2 dias', storage: 'Refrigeração', notes: null, active: true, created_at: iso(50), updated_at: iso(50), updated_by_name: 'Admin', target_markup: 3,
    },
    {
      id: 'r-poke', name: 'Poke Precinho', kind: 'prato', category: 'Pokes', sizes: ['Marola', 'Tsunami'], prices: [41.9, 47.9], yield_qty: null, yield_unit: 'g',
      shelf_life: null, storage: null, notes: 'Acompanha shoyu', active: true, created_at: iso(50), updated_at: iso(50), updated_by_name: 'Admin', target_markup: 3,
    },
    {
      id: 'r-old', name: 'Poke antigo', kind: 'prato', category: null, sizes: ['Único'], prices: [null], yield_qty: null, yield_unit: 'g',
      shelf_life: null, storage: null, notes: null, active: true, created_at: iso(50), updated_at: iso(50), updated_by_name: null, target_markup: 3.2,
    },
  ],
  recipe_items_for_current_user: [
    { id: 'ri1', recipe_id: 'r-prep', protein_id: 'arroz', sub_recipe_id: null, protein_name: 'Arroz japonês', quantities: [800], unit: 'g', correction_factor: 1, position: 1 },
    { id: 'ri2', recipe_id: 'r-poke', protein_id: null, sub_recipe_id: 'r-prep', protein_name: 'Arroz temperado', quantities: [150, 200], unit: 'g', correction_factor: 1, position: 1 },
    { id: 'ri3', recipe_id: 'r-poke', protein_id: 'salmao-cortado', sub_recipe_id: null, protein_name: 'Salmão cortado', quantities: [80, 120], unit: 'g', correction_factor: 1, position: 2 },
    { id: 'ri4', recipe_id: 'r-poke', protein_id: 'cenoura', sub_recipe_id: null, protein_name: 'Cenoura', quantities: [20, null], unit: 'g', correction_factor: 1, position: 3 },
    { id: 'ri5', recipe_id: 'r-poke', protein_id: 'bowl', sub_recipe_id: null, protein_name: 'Bowl + tampa', quantities: [1, 1], unit: 'un', correction_factor: 1, position: 4 },
    { id: 'ri6', recipe_id: 'r-old', protein_id: 'salmao', sub_recipe_id: null, protein_name: 'Salmão c/ pele', quantities: [0.12], unit: 'kg', correction_factor: 1, position: 0 },
  ],
  app_settings: [{ key: 'cmv_target', value: '32' }],
  production_responsibles: [
    { id: 't1', name: 'Maria', created_at: iso(9), active: true },
    { id: 't2', name: 'Joana', created_at: iso(9), active: false },
  ],
  batch_edit_logs_for_current_user: [],
  stock_movement_logs_for_current_user: [],
  stock_audit_logs_for_current_user: [],
}

const rpcCalls: Array<[string, unknown]> = []

function builder(table: string) {
  let single = false
  const rows = TABLES[table] ?? []
  const self: Record<string, unknown> = {}
  for (const method of ['select', 'order', 'range', 'eq', 'in', 'limit', 'is', 'gte', 'lte', 'upsert', 'update', 'insert', 'delete']) {
    self[method] = () => self
  }
  self.maybeSingle = () => {
    single = true
    return self
  }
  self.single = self.maybeSingle
  self.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
    Promise.resolve({ data: single ? (rows[0] ?? null) : rows, error: null }).then(resolve, reject)
  return self
}

vi.mock('../../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: (table: string) => builder(table),
    rpc: (fn: string, args: unknown) => {
      rpcCalls.push([fn, args])
      return Promise.resolve({ data: 1, error: null })
    },
    functions: { invoke: () => Promise.resolve({ data: {}, error: null }) },
    auth: { signOut: () => Promise.resolve({ error: null }) },
  },
}))

// ---------------------------------------------------------------------------

const profile: Profile = {
  id: ADMIN,
  account_id: 'acc',
  email: 'admin@x.com',
  full_name: 'Admin Mana',
  role: 'admin',
  enabled: true,
  created_at: iso(99_999),
  access_profile_id: 'ap-admin',
}

let container: HTMLDivElement
let root: Root
const errors: unknown[] = []

async function flush() {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
  }
}

function buttons(text: string | RegExp) {
  return [...container.querySelectorAll('button')].filter((b) =>
    typeof text === 'string' ? b.textContent?.trim() === text : text.test(b.textContent ?? ''),
  )
}

async function click(el: Element | undefined, label: string) {
  if (!el) throw new Error(`Não encontrei: ${label}`)
  await act(async () => {
    ;(el as HTMLElement).click()
  })
  await flush()
}

async function closeLayer() {
  const x = container.querySelector('.mdl .x, .drawer .x') as HTMLElement | null
  if (x) await click(x, 'fechar')
}

beforeAll(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const original = console.error
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    errors.push(args)
    original(...args)
  })
  const { WorkspaceProvider } = await import('../../src/workspace/context')
  const { WorkspaceRoot } = await import('../../src/workspace/WorkspaceRoot')
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <WorkspaceProvider profile={profile}>
        <WorkspaceRoot
          theme="light"
          onToggleTheme={() => {}}
          onSignOut={() => {}}
          billing={{ billingError: '', checkingOutPlan: null, onCheckout: () => {}, onManageBilling: () => {} }}
        />
      </WorkspaceProvider>,
    )
  })
  await flush()
})

afterAll(() => {
  act(() => root.unmount())
})

describe('área logada (fumaça)', () => {
  it('carrega o Início com saudação, produção em andamento e lotes', () => {
    expect(container.textContent).toContain('Admin.')
    expect(container.textContent).toContain('Em andamento')
    expect(container.textContent).toContain('O dia em números')
    expect(container.textContent).toContain('Primeiros passos')
  })

  const NAV = [
    ['Dashboard', 'Fichas técnicas'],
    ['Insumos', 'Novo insumo'],
    ['Subprodutos', 'Novo subproduto'],
    ['Estoques', 'Novo estoque'],
    ['Fichas técnicas', 'Nova ficha'],
    ['Usuários', 'Novo usuário'],
    ['Estoque', 'Contar todos'],
    ['Produção', 'Lotes finalizados'],
    ['Auditoria', 'Histórico de auditorias'],
    ['Rendimento', 'Produtividade por pessoa'],
    ['Movimentações', 'Movimentações'],
    ['Custos', 'Custo por proteína'],
    ['Alertas', 'Estoque'],
  ] as const

  for (const [nav, expected] of NAV) {
    it(`abre ${nav}`, async () => {
      await click(
        [...container.querySelectorAll('aside.side .nav')].find((b) => b.textContent?.replace(/\d+$/, '').trim() === nav),
        nav,
      )
      expect(container.querySelector('main h1')?.textContent).toContain(nav === 'Estoques' ? 'Estoques' : nav)
      expect(container.textContent).toContain(expected)
    })
  }

  it('abre e fecha os modais e painéis principais sem erro', async () => {
    const go = async (nav: string) =>
      click(
        [...container.querySelectorAll('aside.side .nav')].find((b) => b.textContent?.replace(/\d+$/, '').trim() === nav),
        nav,
      )

    await go('Insumos')
    await click(buttons(/Novo insumo/)[0], 'novo insumo')
    expect(container.querySelector('.mdl h2')?.textContent).toBe('Novo insumo')
    await closeLayer()
    await click(container.querySelector('[aria-label="Editar Salmão c/ pele"]') ?? undefined, 'editar salmão')
    expect(container.textContent).toContain('Vincular subprodutos')
    await click(buttons('Excluir insumo')[0], 'excluir insumo')
    expect(container.textContent).toMatch(/Não dá para excluir|Excluir Salmão/)
    await closeLayer()

    await go('Subprodutos')
    await click(container.querySelector('[aria-label="Editar Frango desfiado"]') ?? undefined, 'editar sub')
    await closeLayer()

    await go('Estoques')
    await click(container.querySelector('[aria-label="Editar Câmara fria"]') ?? undefined, 'editar local')
    await closeLayer()

    await go('Estoque')
    await click(buttons(/Entrada/)[0], 'entrada')
    expect(container.querySelector('.drawer h2')?.textContent).toBe('Entrada')
    await closeLayer()
    await click(buttons(/^.?Saída$/)[0] ?? buttons(/Saída/)[0], 'saida')
    expect(container.querySelector('.drawer h2')?.textContent).toBe('Saída')
    await closeLayer()
    await click(buttons(/Transferência/)[0], 'transferência')
    expect(container.querySelector('.drawer h2')?.textContent).toBe('Transferência')
    await closeLayer()
    await click(buttons(/Produção/).find((b) => b.closest('.headr')), 'produção')
    expect(container.querySelector('.mdl h2')?.textContent).toBe('Iniciar produção')
    await click(buttons('Maria')[0], 'quem')
    await click(buttons('Salmão c/ pele')[0], 'insumo')
    expect(container.textContent).toContain('Vira qual subproduto')
    await closeLayer()
    await click(container.querySelector('tr[aria-label="Ver histórico de Arroz japonês"]') ?? undefined, 'extrato')
    expect(container.textContent).toContain('Histórico de movimentações')
    await closeLayer()

    await go('Produção')
    await click(buttons('Finalizar')[0], 'finalizar')
    expect(container.querySelector('.mdl h2')?.textContent).toBe('Finalizar produção')
    await closeLayer()
    await click(container.querySelector('[aria-label="Corrigir lote"]') ?? undefined, 'corrigir lote')
    expect(container.querySelector('.mdl h2')?.textContent).toBe('Corrigir lote')
    await closeLayer()

    await go('Auditoria')
    await click(buttons('Ver')[0], 'ver auditoria')
    expect(container.textContent).toContain('Auditoria de abertura')
    await click(buttons(/Corrigir contagem/)[0], 'corrigir auditoria')
    expect(container.querySelector('.mdl h2')?.textContent).toBe('Corrigir auditoria')
    await closeLayer()
    await click(buttons('Conferir diferenças')[0], 'conferir')
    expect(container.textContent).toMatch(/Faltam|Com diferença/)

    await go('Fichas técnicas')
    expect(container.textContent).toContain('Poke Precinho')
    await click(container.querySelector('.fcard') ?? undefined, 'ficha card')
    expect(container.textContent).toContain('Margem de contribuição')
    await click(buttons(/Editar ficha/)[0], 'editar ficha')
    expect(container.querySelector('.drawer h2')?.textContent).toBe('Poke Precinho')
    await closeLayer()
    await click(buttons('Tabela')[0], 'tabela')
    await click(buttons(/Preparos/)[0], 'preparos')
    expect(container.textContent).toContain('Arroz temperado')

    await go('Usuários')
    expect(container.textContent).toContain('Perfis de acesso')
    expect(container.textContent).toContain('Equipe da cozinha')
    await click(container.querySelector('[aria-label="Editar Cozinha"]') ?? undefined, 'editar usuário')
    await closeLayer()

    await go('Movimentações')
    await click(container.querySelector('[aria-label="Corrigir lançamento"]') ?? undefined, 'corrigir mov')
    expect(container.querySelector('.mdl h2')?.textContent).toMatch(/Corrigir/)
    await closeLayer()

    await click(container.querySelector('.userbtn') ?? undefined, 'minha conta')
    expect(container.querySelector('main h1')?.textContent).toBe('Minha conta')
  })

  it('não registrou erros de renderização', () => {
    const real = errors.filter((args) => !String((args as unknown[])[0]).includes('act('))
    expect(real).toEqual([])
  })
})
