import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { asUser, createUser, freshDb, readSql, runSql } from './harness'

// schema.sql = schema anterior + esta migração anexada no fim. O trecho antes
// do marcador é exatamente a instalação que existia antes da migração.
const MARKER = '-- Incorporado de supabase/migrations/202611180001_estoque_producao_auditoria.sql'
function legacySchema() {
  const full = readSql('supabase/schema.sql')
  const cut = full.indexOf(MARKER)
  if (cut < 0) throw new Error('Marcador da migração não encontrado em schema.sql')
  return full.slice(0, full.lastIndexOf('-- ====', cut))
}
const MIGRATION = 'supabase/migrations/202611180001_estoque_producao_auditoria.sql'

const ADMIN = '00000000-0000-0000-0000-00000000000a'
const GESTOR = '00000000-0000-0000-0000-00000000000b'
const OPERADOR = '00000000-0000-0000-0000-00000000000c'
const VIEWER = '00000000-0000-0000-0000-00000000000d'
const OTHER_ADMIN = '00000000-0000-0000-0000-0000000000ff'

type Row = Record<string, unknown>

async function q<T = Row>(db: PGlite, sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows
}

async function as<T = Row>(db: PGlite, uid: string, sql: string, params: unknown[] = []) {
  return asUser(db, uid, () => q<T>(db, sql, params))
}

async function expectError(promise: Promise<unknown>, pattern: RegExp) {
  await expect(promise).rejects.toThrow(pattern)
}

// Dados como uma conta real teria antes da migração
async function seedLegacy(db: PGlite) {
  await createUser(db, ADMIN, 'admin@mana.com', { business_name: 'Mana Poke', full_name: 'Admin' })
  const [{ account_id: acc }] = await q<{ account_id: string }>(db, 'select account_id from public.profiles where id = $1', [ADMIN])
  await createUser(db, GESTOR, 'beatriz@mana.com', { account_id: acc, role: 'gestor', full_name: 'Beatriz' })
  await createUser(db, OPERADOR, 'cozinha@mana.com', { account_id: acc, role: 'operador', full_name: 'Cozinha' })
  await createUser(db, VIEWER, 'leitor@mana.com', { account_id: acc, role: 'viewer', full_name: 'Leitor' })
  await createUser(db, OTHER_ADMIN, 'outra@conta.com', { business_name: 'Outra conta' })

  await as(db, ADMIN, `insert into public.production_responsibles (name) values ('Cozinha'), ('Joana')`)
  await as(db, ADMIN, `
    insert into public.proteins (slug, name, category, unit, cost, target_yield, min_stock_kg) values
      ('salmao', 'Salmão c/ pele', 'proteinas', 'kg', 78.60, 75, 3),
      ('frango', 'Frango', 'proteinas', 'kg', 16.58, 80, null),
      ('arroz', 'Arroz japonês', 'secos_graos', 'kg', 14.80, null, 20),
      ('alface', 'Alface', 'hortifruti', 'un', 8.99, null, null)`)
  const ids = Object.fromEntries(
    (await q<{ slug: string; id: string }>(db, 'select slug, id from public.proteins')).map((r) => [r.slug, r.id]),
  )
  await as(db, OPERADOR, `
    insert into public.batches (protein_id, gross_qty, net_qty, shift, responsible, notes) values
      ($1, 10, 8.27, 'manha', 'Cozinha', null),
      ($1, 5, 4.1, 'tarde', 'Joana', 'lote da tarde'),
      ($2, 3, 1.69, 'manha', 'Cozinha', null)`, [ids.salmao, ids.frango])
  const [voidable] = await q<{ id: string }>(db, `select id from public.batches where protein_id = $1 order by gross_qty limit 1`, [ids.salmao])
  await as(db, GESTOR, `select public.void_batch($1, 'lançado duas vezes')`, [voidable.id])
  const [editable] = await q<{ id: string }>(db, `select id from public.batches where protein_id = $1`, [ids.frango])
  await as(db, GESTOR, `select public.edit_batch($1, $2, 3, 1.75, 'manha', 'Cozinha', null, 'pesagem errada')`, [editable.id, ids.frango])

  await as(db, GESTOR, `
    insert into public.stock_movements (protein_id, movement_type, quantity, note) values
      ($1, 'entrada', 12, 'NF 123'),
      ($1, 'saida', -2.5, null),
      ($2, 'entrada', 30, null),
      ($2, 'ajuste', -1, 'contagem'),
      ($3, 'entrada', 10, null)`, [ids.salmao, ids.arroz, ids.alface])

  const [recipe] = await as<{ id: string }>(db, GESTOR, `insert into public.recipes (name, target_markup, notes) values ('Poke Salmão', 3.2, 'clássico') returning id`)
  await as(db, GESTOR, `insert into public.recipe_items (recipe_id, protein_id, quantity) values ($1, $2, 0.12), ($1, $3, 0.15)`, [recipe.id, ids.salmao, ids.arroz])
  await as(db, GESTOR, `insert into public.app_settings (key, value) values ('alert_threshold', '2'), ('yield_window_days', '30')`)
  return { acc, ids, recipeId: recipe.id }
}

const SNAPSHOT_QUERIES: Record<string, string> = {
  proteins: 'select id, slug, name, category, unit, cost::numeric(12,2) as cost, target_yield, min_stock_kg, active from public.proteins order by id',
  batches: 'select id, protein_id, gross_qty, net_qty, yield_pct, protein_cost_snapshot, real_cost_kg, shift, responsible, notes, recorded_at, voided_at, void_reason from public.batches order by id',
  batch_edit_logs: 'select id, batch_id, reason, changed_fields, before_data, after_data from public.batch_edit_logs order by id',
  stock_movements: 'select id, protein_id, movement_type, quantity, note, created_at from public.stock_movements order by id',
  recipes: 'select id, name, target_markup, notes, active from public.recipes order by id',
  recipe_items: 'select id, recipe_id, protein_id, quantity from public.recipe_items order by id',
  profiles: 'select id, account_id, email, full_name, role, enabled from public.profiles order by id',
  production_responsibles: 'select id, name from public.production_responsibles order by id',
  app_settings: 'select account_id, key, value from public.app_settings order by account_id, key',
  accounts: 'select id, name, slug from public.accounts order by id',
}

async function snapshot(db: PGlite) {
  const out: Record<string, unknown[]> = {}
  for (const [name, sql] of Object.entries(SNAPSHOT_QUERIES)) out[name] = await q(db, sql)
  return out
}

describe('migração 202611180001 sobre uma instalação existente', () => {
  let db: PGlite
  let seed: Awaited<ReturnType<typeof seedLegacy>>
  let before: Record<string, unknown[]>

  beforeAll(async () => {
    db = await freshDb()
    await runSql(db, legacySchema())
    seed = await seedLegacy(db)
    before = await snapshot(db)
    await runSql(db, readSql(MIGRATION))
  }, 60_000)

  it('não perde nem altera nenhum dado existente', async () => {
    const after = await snapshot(db)
    for (const table of Object.keys(SNAPSHOT_QUERIES)) {
      expect(after[table], table).toEqual(before[table])
    }
  })

  it('cria estoque principal e perfis para cada conta e liga cada usuário ao perfil do seu papel', async () => {
    const locations = await q(db, 'select account_id, name, opened from public.stock_locations order by account_id')
    expect(locations).toHaveLength(2)
    expect(locations.every((l) => l.name === 'Estoque principal' && l.opened === false)).toBe(true)

    const linked = await q<{ role: string; system_role: string; name: string }>(db, `
      select pr.role, ap.system_role, ap.name from public.profiles pr
      join public.access_profiles ap on ap.id = pr.access_profile_id order by pr.email`)
    expect(linked).toHaveLength(5)
    for (const row of linked) expect(row.system_role).toBe(row.role)
  })

  it('atribui todo movimento e todo item ao estoque principal', async () => {
    const orphans = await q(db, `
      select 1 from public.stock_movements m
      join public.stock_locations l on l.id = m.location_id
      where l.account_id <> m.account_id`)
    expect(orphans).toHaveLength(0)
    const items = await q(db, 'select default_location_id from public.proteins where default_location_id is null')
    expect(items).toHaveLength(0)
  })

  it('mantém os saldos de estoque e os lotes antigos como finalizados sem movimentar estoque', async () => {
    const levels = await as<{ name: string; on_hand: string }>(db, GESTOR, 'select name, on_hand from public.stock_levels_for_current_user order by name')
    const byName = Object.fromEntries(levels.map((l) => [l.name, Number(l.on_hand)]))
    expect(byName['Salmão c/ pele']).toBeCloseTo(9.5)
    expect(byName['Arroz japonês']).toBeCloseTo(29)
    expect(byName['Alface']).toBeCloseTo(10)

    const batches = await q(db, 'select status, moves_stock, subproduct_id from public.batches')
    expect(batches.every((b) => b.status === 'done' && b.moves_stock === false && b.subproduct_id === null)).toBe(true)
  })

  it('converte fichas antigas em prato de tamanho único com a mesma quantidade', async () => {
    const [recipe] = await as<{ kind: string; sizes: string[]; n: number; first_null: boolean }>(db, GESTOR,
      'select kind, sizes, cardinality(prices) as n, prices[1] is null as first_null from public.recipes_for_current_user where id = $1', [seed.recipeId])
    expect(recipe).toEqual({ kind: 'prato', sizes: ['Único'], n: 1, first_null: true })
    const items = await as<{ quantities: string[]; unit: string }>(db, GESTOR,
      'select quantities, unit from public.recipe_items_for_current_user where recipe_id = $1 order by quantity', [seed.recipeId])
    expect(items.map((i) => i.quantities.map(Number))).toEqual([[0.12], [0.15]])
    expect(items.every((i) => i.unit === 'kg')).toBe(true)
  })

  it('mantém custos escondidos para quem não tem a permissão de custos', async () => {
    const asOperador = await as(db, OPERADOR, 'select cost from public.proteins_for_current_user')
    expect(asOperador.every((r) => r.cost === null)).toBe(true)
    const asGestor = await as(db, GESTOR, 'select cost from public.proteins_for_current_user where cost is not null')
    expect(asGestor.length).toBeGreaterThan(0)
  })

  it('isola contas: outra conta não vê nada desta', async () => {
    for (const view of ['proteins_for_current_user', 'stock_movements_for_current_user', 'stock_balances_for_current_user', 'batches_for_current_user', 'team_users_for_current_user']) {
      const rows = await as(db, OTHER_ADMIN, `select * from public.${view}`)
      const leaked = rows.filter((r) => JSON.stringify(r).includes(seed.ids.salmao) || JSON.stringify(r).includes('beatriz@'))
      expect(leaked, view).toHaveLength(0)
    }
  })

  describe('operação completa depois da migração', () => {
    let loc: string
    let frio: string
    let salmaoCortado: string

    beforeAll(async () => {
      ;[{ id: loc }] = await as<{ id: string }>(db, GESTOR, 'select id from public.stock_locations')
      ;[{ id: frio }] = await as<{ id: string }>(db, GESTOR, `insert into public.stock_locations (name) values ('Câmara fria') returning id`)
      ;[{ id: salmaoCortado }] = await as<{ id: string }>(db, GESTOR, `
        insert into public.proteins (slug, name, category, unit, kind, default_location_id)
        values ('salmao-cortado', 'Salmão cortado', 'proteinas', 'kg', 'subproduto', $1) returning id`, [frio])
      await as(db, GESTOR, 'insert into public.subproduct_sources (subproduct_id, insumo_id) values ($1, $2)', [salmaoCortado, seed.ids.salmao])
    })

    it('não deixa vincular subproduto de outra conta', async () => {
      const [{ id: foreignItem }] = await as<{ id: string }>(db, OTHER_ADMIN,
        `insert into public.proteins (slug, name, kind) values ('x', 'Item de fora', 'insumo') returning id`)
      await expectError(
        as(db, GESTOR, 'insert into public.subproduct_sources (subproduct_id, insumo_id) values ($1, $2)', [salmaoCortado, foreignItem]),
        /row-level security/,
      )
    })

    it('entrada com custo médio ponderado', async () => {
      await as(db, GESTOR, `select public.register_entry('Atacadão', '7781', $1::jsonb)`, [
        JSON.stringify([{ item_id: seed.ids.salmao, quantity: 10, unit_cost: 90, location_id: loc }]),
      ])
      const [{ cost }] = await q<{ cost: string }>(db, 'select cost from public.proteins where id = $1', [seed.ids.salmao])
      // saldo 9,5 a 78,60 + 10 a 90,00
      expect(Number(cost)).toBeCloseTo((9.5 * 78.6 + 10 * 90) / 19.5, 3)
      const [mov] = await as<{ supplier: string; invoice: string; note: string }>(db, GESTOR,
        `select supplier, invoice, note from public.stock_movements_for_current_user where movement_type = 'entrada' order by created_at desc limit 1`)
      expect(mov).toMatchObject({ supplier: 'Atacadão', invoice: '7781', note: 'Atacadão · NF 7781' })
    })

    it('operador sem permissão de entrada é bloqueado', async () => {
      await expectError(
        as(db, OPERADOR, `select public.register_entry(null, null, $1::jsonb)`, [JSON.stringify([{ item_id: seed.ids.arroz, quantity: 1 }])]),
        /Sem permissão/,
      )
    })

    it('produção em duas etapas baixa o bruto ao iniciar e dá entrada do líquido ao finalizar', async () => {
      const [{ id }] = await as<{ id: string }>(db, OPERADOR, `
        select public.start_production($1, $2, 6, 'manha', 'Maria', null, $3, $4) as id`, [seed.ids.salmao, salmaoCortado, loc, frio])
      const [open] = await q(db, 'select status, net_qty, responsible from public.batches where id = $1', [id])
      expect(open).toMatchObject({ status: 'open', net_qty: null, responsible: 'Maria' })
      const team = await q(db, `select name from public.production_responsibles where name = 'Maria'`)
      expect(team).toHaveLength(1)

      const bal = async (item: string, l: string) =>
        Number((await q<{ v: string }>(db, 'select public.item_balance($1, $2) as v', [item, l]))[0].v)
      expect(await bal(seed.ids.salmao, loc)).toBeCloseTo(13.5)

      // lote aberto não entra nas métricas de últimos lotes
      const latest = await as(db, GESTOR, 'select id from public.latest_batches_for_current_user where id = $1', [id])
      expect(latest).toHaveLength(0)

      await as(db, OPERADOR, `select public.finish_production($1, null, 6, 4.8, now() - interval '50 minutes', now(), null)`, [id])
      const [done] = await q(db, 'select status, net_qty, yield_pct from public.batches where id = $1', [id])
      expect(done.status).toBe('done')
      expect(Number(done.yield_pct)).toBeCloseTo(80)
      expect(await bal(salmaoCortado, frio)).toBeCloseTo(4.8)
      const [{ cost }] = await q<{ cost: string }>(db, 'select cost from public.proteins where id = $1', [salmaoCortado])
      expect(Number(cost)).toBeGreaterThan(90)
    })

    it('lançar produção que já terminou movimenta os dois lados de uma vez', async () => {
      await as(db, OPERADOR, `
        select public.start_production($1, $2, 2, 'tarde', 'Cozinha', null, $3, $4, 1.6, now() - interval '1 hour', now() - interval '20 minutes')`,
      [seed.ids.salmao, salmaoCortado, loc, frio])
      const [{ v }] = await q<{ v: string }>(db, 'select public.item_balance($1, $2) as v', [salmaoCortado, frio])
      expect(Number(v)).toBeCloseTo(6.4)
    })

    it('saída para o balcão: proteína que vira subproduto não sai como insumo', async () => {
      await expectError(
        as(db, GESTOR, `select public.register_exit($1::jsonb)`, [JSON.stringify([{ item_id: seed.ids.salmao, quantity: 1, location_id: loc }])]),
        /o que sai para o balcão é o subproduto/,
      )
      await as(db, GESTOR, `select public.register_exit($1::jsonb)`, [JSON.stringify([{ item_id: salmaoCortado, quantity: 1.4, location_id: frio }])])
      const [{ v }] = await q<{ v: string }>(db, 'select public.item_balance($1, $2) as v', [salmaoCortado, frio])
      expect(Number(v)).toBeCloseTo(5)
    })

    it('auditoria de abertura exige contagem completa, vira saldo inicial e passa a bloquear saldo negativo', async () => {
      await expectError(
        as(db, GESTOR, `select public.register_audit('', $1::jsonb)`, [JSON.stringify([{ location_id: loc, items: [{ item_id: seed.ids.arroz, counted: 28 }] }])]),
        /todo item precisa de contagem/,
      )
      const items = await q<{ id: string }>(db, `select id from public.proteins where default_location_id = $1 and active and account_id = $2`, [loc, seed.acc])
      const counts = items.map((i) => ({ item_id: i.id, counted: i.id === seed.ids.arroz ? 28 : 5 }))
      await as(db, GESTOR, `select public.register_audit('', $1::jsonb)`, [JSON.stringify([{ location_id: loc, items: counts }])])
      const [l] = await q(db, 'select opened from public.stock_locations where id = $1', [loc])
      expect(l.opened).toBe(true)
      // a câmara fria foi criada antes da abertura: continua pendente
      const [f] = await q(db, 'select opened from public.stock_locations where id = $1', [frio])
      expect(f.opened).toBe(false)
      const [{ v }] = await q<{ v: string }>(db, 'select public.item_balance($1, $2) as v', [seed.ids.arroz, loc])
      expect(Number(v)).toBeCloseTo(28)
      const kinds = await q(db, `select distinct movement_type from public.stock_movements where audit_id is not null`)
      expect(kinds.map((k) => k.movement_type)).toEqual(['saldo_inicial'])

      await expectError(
        as(db, GESTOR, `select public.register_transfer($1, $2, $3::jsonb)`, [loc, frio, JSON.stringify([{ item_id: seed.ids.arroz, quantity: 50 }])]),
        /Sem saldo suficiente/,
      )
    })

    it('transferência gera par ligado e cancelar desfaz as duas pontas', async () => {
      await as(db, GESTOR, `select public.register_transfer($1, $2, $3::jsonb)`, [loc, frio, JSON.stringify([{ item_id: seed.ids.arroz, quantity: 8 }])])
      const pair = await q<{ id: string; quantity: string; transfer_group: string }>(db,
        `select id, quantity, transfer_group from public.stock_movements where movement_type = 'transferencia' order by quantity`)
      expect(pair.map((p) => Number(p.quantity))).toEqual([-8, 8])
      expect(pair[0].transfer_group).toBe(pair[1].transfer_group)

      await as(db, GESTOR, `select public.edit_stock_movement($1, 5, null, 'Para Câmara fria', null, 'digitei errado')`, [pair[1].id])
      const edited = await q<{ quantity: string }>(db, `select quantity from public.stock_movements where transfer_group = $1 order by quantity`, [pair[0].transfer_group])
      expect(edited.map((p) => Number(p.quantity))).toEqual([-5, 5])
      const logs = await q(db, 'select changes from public.stock_movement_logs')
      expect(logs.length).toBeGreaterThanOrEqual(2)

      await as(db, GESTOR, `select public.cancel_stock_movement($1, 'não aconteceu')`, [pair[0].id])
      const [{ v }] = await q<{ v: string }>(db, 'select public.item_balance($1, $2) as v', [seed.ids.arroz, loc])
      expect(Number(v)).toBeCloseTo(28)
      const all = await q(db, 'select count(*)::int as n from public.stock_movements where transfer_group = $1', [pair[0].transfer_group])
      expect(all[0].n).toBe(2)
    })

    it('ajuste de auditoria só é corrigido pela auditoria; cancelar a abertura reabre o estoque', async () => {
      const [m] = await q<{ id: string; audit_id: string }>(db, `select id, audit_id from public.stock_movements where audit_id is not null limit 1`)
      await expectError(as(db, GESTOR, `select public.cancel_stock_movement($1, 'teste de bloqueio')`, [m.id]), /pela auditoria/)

      await as(db, GESTOR, `select public.correct_audit($1, $2::jsonb, 'contei duas vezes')`, [m.audit_id, JSON.stringify([{ item_id: seed.ids.arroz, counted: 27 }])])
      const [{ v }] = await q<{ v: string }>(db, 'select public.item_balance($1, $2) as v', [seed.ids.arroz, loc])
      expect(Number(v)).toBeCloseTo(27)

      await as(db, GESTOR, `select public.cancel_audit($1, 'estoque errado')`, [m.audit_id])
      const [l] = await q(db, 'select opened from public.stock_locations where id = $1', [loc])
      expect(l.opened).toBe(false)
    })

    it('cancelar um lote que movimentou estoque devolve o bruto e retira o líquido', async () => {
      const [b] = await q<{ id: string }>(db, `select id from public.batches where moves_stock and status = 'done' and voided_at is null and gross_qty = 6`)
      const before = Number((await q<{ v: string }>(db, 'select public.item_balance($1, null) as v', [seed.ids.salmao]))[0].v)
      await as(db, OPERADOR, `select public.void_batch($1, 'lançado errado')`, [b.id])
      const after = Number((await q<{ v: string }>(db, 'select public.item_balance($1, null) as v', [seed.ids.salmao]))[0].v)
      expect(after).toBeCloseTo(before + 6)
    })

    it('fichas: preparo como ingrediente, tamanhos com preço e bloqueio de conta circular', async () => {
      const [{ id: prepId }] = await as<{ id: string }>(db, GESTOR, `select public.save_recipe($1::jsonb) as id`, [JSON.stringify({
        kind: 'preparo', name: 'Arroz temperado', yield_qty: 1000, yield_unit: 'g',
        items: [{ protein_id: seed.ids.arroz, unit: 'g', quantities: [800] }],
      })])
      const [{ id: dishId }] = await as<{ id: string }>(db, GESTOR, `select public.save_recipe($1::jsonb) as id`, [JSON.stringify({
        kind: 'prato', name: 'Poke Precinho', category: 'Pokes', sizes: ['Marola', 'Tsunami'], prices: [41.9, 47.9],
        items: [
          { sub_recipe_id: prepId, unit: 'g', quantities: [150, 200] },
          { protein_id: salmaoCortado, unit: 'g', quantities: [80, null] },
        ],
      })])
      const items = await as(db, GESTOR, 'select protein_name, quantities from public.recipe_items_for_current_user where recipe_id = $1 order by position', [dishId])
      expect(items.map((i) => i.protein_name)).toEqual(['Arroz temperado', 'Salmão cortado'])

      await expectError(as(db, GESTOR, `select public.save_recipe($1::jsonb)`, [JSON.stringify({
        id: prepId, kind: 'preparo', name: 'Arroz temperado', yield_qty: 1000,
        items: [{ sub_recipe_id: prepId, unit: 'g', quantities: [10] }],
      })]), /circular/)

      await expectError(as(db, GESTOR, `delete from public.recipes where id = $1`, [prepId]), /foreign key|violates/)
    })

    it('perfis editáveis: criar, dar permissão e o papel legado acompanha', async () => {
      const [{ id: perfil }] = await as<{ id: string }>(db, ADMIN,
        `select public.save_access_profile(null, 'Estoquista', array['estoque','recebimento','usuarios'], null) as id`)
      const [p] = await q<{ permissions: string[] }>(db, 'select permissions from public.access_profiles where id = $1', [perfil])
      expect(p.permissions).toContain('inicio')
      expect(p.permissions).not.toContain('usuarios')

      await as(db, ADMIN, 'select public.set_user_access_profile($1, $2)', [OPERADOR, perfil])
      await as(db, OPERADOR, `select public.register_entry(null, null, $1::jsonb)`, [JSON.stringify([{ item_id: seed.ids.alface, quantity: 2 }])])
      await expectError(as(db, OPERADOR, `select public.start_production($1, $2, 1, 'manha', 'X', null, $3, $3)`, [seed.ids.salmao, salmaoCortado, loc]), /Sem permissão/)

      await expectError(as(db, ADMIN, 'select public.delete_access_profile($1)', [perfil]), /Perfil usado por/)
      await expectError(as(db, GESTOR, `select public.save_access_profile(null, 'Hacker', array['usuarios'], null)`), /Só administradores/)
    })

    it('estoque com saldo não pode ser inativado nem excluído; o último ativo também não', async () => {
      await expectError(as(db, GESTOR, 'update public.stock_locations set active = false where id = $1', [frio]), /Ainda há saldo/)
      await expectError(as(db, GESTOR, 'select public.delete_stock_location($1)', [frio]), /já teve lançamentos/)
      // com todos os estoques ativos já abertos, um estoque novo nasce aberto (vazio)
      await q(db, `update public.stock_locations set opened = true where account_id = $1`, [seed.acc])
      const [{ id: vazio }] = await as<{ id: string }>(db, GESTOR, `insert into public.stock_locations (name) values ('Depósito B') returning id`)
      const [novo] = await q(db, 'select opened from public.stock_locations where id = $1', [vazio])
      expect(novo.opened).toBe(true)
      await as(db, GESTOR, 'select public.delete_stock_location($1)', [vazio])
      const left = await q(db, 'select 1 from public.stock_locations where id = $1', [vazio])
      expect(left).toHaveLength(0)
    })

    it('movimentos e lotes não podem ser inseridos nem apagados direto', async () => {
      await expectError(as(db, GESTOR, `insert into public.stock_movements (protein_id, movement_type, quantity) values ($1, 'entrada', 1)`, [seed.ids.arroz]), /permission denied/)
      await expectError(as(db, GESTOR, `delete from public.stock_movements`), /permission denied/)
      await expectError(as(db, OPERADOR, `insert into public.batches (protein_id, gross_qty, net_qty, shift, responsible) values ($1, 1, 1, 'manha', 'Cozinha')`, [seed.ids.salmao]), /permission denied/)
    })
  })
})

describe('instalação nova (schema.sql)', () => {
  it('cria conta com perfis, estoque principal e admin ligado ao perfil Administrador', async () => {
    const db = await freshDb()
    await runSql(db, readSql('supabase/schema.sql'))
    await createUser(db, ADMIN, 'novo@cliente.com', { business_name: 'Cliente novo' })
    const [profile] = await q<{ role: string; is_admin: boolean }>(db, `
      select pr.role, ap.is_admin from public.profiles pr join public.access_profiles ap on ap.id = pr.access_profile_id`)
    expect(profile).toEqual({ role: 'admin', is_admin: true })
    const locations = await as(db, ADMIN, 'select name from public.stock_locations')
    expect(locations).toEqual([{ name: 'Estoque principal' }])
    expect(await as(db, ADMIN, `select public.current_user_can('usuarios') as ok`)).toEqual([{ ok: true }])
  }, 60_000)
})
