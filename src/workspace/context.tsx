/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { PermKey, ViewKey } from '../lib/perm'
import type {
  AccessProfile,
  Account,
  AppSetting,
  Batch,
  BatchRow,
  Ficha,
  FichaItem,
  Movement,
  Profile,
  Protein,
  ResponsibleOption,
  StockAudit,
  StockAuditItem,
  StockBalance,
  StockLocation,
  Subscription,
  SubproductSource,
  TeamUser,
} from '../types'
import type { CostContext } from '../lib/costs'

const PAGE = 1000
const MOVEMENTS_LIMIT = 1500
const REQUEST_TIMEOUT_MS = 20_000

export type WorkspaceData = {
  account: Account | null
  subscription: Subscription | null
  accessProfiles: AccessProfile[]
  users: TeamUser[]
  items: Protein[]
  sources: SubproductSource[]
  locations: StockLocation[]
  balances: StockBalance[]
  batches: BatchRow[]
  movements: Movement[]
  audits: StockAudit[]
  auditItems: StockAuditItem[]
  fichas: Ficha[]
  fichaItems: FichaItem[]
  settings: AppSetting[]
  team: ResponsibleOption[]
}

const emptyData: WorkspaceData = {
  account: null,
  subscription: null,
  accessProfiles: [],
  users: [],
  items: [],
  sources: [],
  locations: [],
  balances: [],
  batches: [],
  movements: [],
  audits: [],
  auditItems: [],
  fichas: [],
  fichaItems: [],
  settings: [],
  team: [],
}

async function withTimeout<T>(label: string, request: PromiseLike<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      Promise.resolve(request),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Tempo esgotado ao carregar ${label}.`)), REQUEST_TIMEOUT_MS)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

type QueryResult<T> = { data: T[] | null; error: { message: string; code?: string } | null }

// Tabela/view inexistente no Supabase = banco ainda sem a migração desta versão.
function loadError(label: string, error: { message: string; code?: string }) {
  if (error.code === 'PGRST205' || /could not find the (table|function)/i.test(error.message)) {
    return new Error(
      'O banco de dados ainda não foi atualizado para esta versão. Rode a migração supabase/migrations/202611180001_estoque_producao_auditoria.sql no SQL Editor do Supabase.',
    )
  }
  return new Error(`${label}: ${error.message}`)
}

async function fetchAll<T>(label: string, build: (from: number, to: number) => PromiseLike<QueryResult<T>>) {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await withTimeout(label, build(from, from + PAGE - 1))
    if (error) throw loadError(label, error)
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) break
  }
  return rows
}

const toNumber = (value: unknown) => (value == null ? null : Number(value))

function normalizeItem(row: Protein): Protein {
  return {
    ...row,
    cost: toNumber(row.cost),
    target_yield: toNumber(row.target_yield),
    min_stock_kg: toNumber(row.min_stock_kg),
    purchase_factor: Number(row.purchase_factor) || 1,
    correction_factor: Number(row.correction_factor) || 1,
  }
}

function normalizeBatch(row: BatchRow): BatchRow {
  return {
    ...row,
    gross_qty: Number(row.gross_qty),
    net_qty: toNumber(row.net_qty),
    yield_pct: toNumber(row.yield_pct),
    protein_cost_snapshot: toNumber(row.protein_cost_snapshot),
    real_cost_kg: toNumber(row.real_cost_kg),
  }
}

function normalizeMovement(row: Movement): Movement {
  return { ...row, quantity: Number(row.quantity), unit_cost: toNumber(row.unit_cost) }
}

async function loadAll(profile: Profile): Promise<WorkspaceData> {
  if (!supabase) return emptyData
  const db = supabase
  const one = async <T,>(label: string, request: PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>) => {
    const { data, error } = await withTimeout(label, request)
    if (error) throw loadError(label, error)
    return data
  }

  const [
    account,
    subscription,
    accessProfiles,
    users,
    items,
    sources,
    locations,
    balances,
    batches,
    movements,
    audits,
    fichas,
    fichaItems,
    settings,
    team,
  ] = await Promise.all([
    one('a conta', db.from('accounts').select('*').eq('id', profile.account_id).maybeSingle()),
    one('a assinatura', db.from('subscriptions').select('*').eq('account_id', profile.account_id).maybeSingle()),
    one('os perfis de acesso', db.from('access_profiles').select('*').order('created_at')),
    one('os usuários', db.from('team_users_for_current_user').select('*').order('display_name')),
    fetchAll<Protein>('os itens', (from, to) => db.from('proteins_for_current_user').select('*').order('name').range(from, to)),
    one('os vínculos de subprodutos', db.from('subproduct_sources').select('subproduct_id, insumo_id')),
    one('os estoques', db.from('stock_locations').select('*').order('created_at')),
    one('os saldos', db.from('stock_balances_for_current_user').select('*')),
    fetchAll<BatchRow>('os lotes', (from, to) =>
      db.from('batches_for_current_user').select('*').order('recorded_at', { ascending: false }).range(from, to),
    ),
    one(
      'as movimentações',
      db.from('stock_movements_for_current_user').select('*').order('created_at', { ascending: false }).limit(MOVEMENTS_LIMIT),
    ),
    one('as auditorias', db.from('stock_audits_for_current_user').select('*').order('created_at', { ascending: false }).limit(200)),
    one('as fichas técnicas', db.from('recipes_for_current_user').select('*').order('name')),
    one('os ingredientes das fichas', db.from('recipe_items_for_current_user').select('*').order('position')),
    one('as configurações', db.from('app_settings').select('key, value')),
    one('a equipe', db.from('production_responsibles').select('id, name, created_at, active').order('name')),
  ])

  const auditList = (audits ?? []) as StockAudit[]
  const auditItems = auditList.length
    ? await fetchAll<StockAuditItem>('os itens das auditorias', (from, to) =>
        db
          .from('stock_audit_items')
          .select('id, audit_id, item_id, system_qty, counted_qty, unit_cost')
          .in(
            'audit_id',
            auditList.map((a) => a.id),
          )
          .range(from, to),
      )
    : []

  return {
    account: account as Account | null,
    subscription: subscription as Subscription | null,
    accessProfiles: (accessProfiles ?? []) as AccessProfile[],
    users: (users ?? []) as TeamUser[],
    items: items.map(normalizeItem),
    sources: (sources ?? []) as SubproductSource[],
    locations: (locations ?? []) as StockLocation[],
    balances: ((balances ?? []) as StockBalance[]).map((b) => ({ ...b, on_hand: Number(b.on_hand) })),
    batches: batches.map(normalizeBatch),
    movements: ((movements ?? []) as Movement[]).map(normalizeMovement),
    audits: auditList,
    auditItems: auditItems.map((i) => ({
      ...i,
      system_qty: Number(i.system_qty),
      counted_qty: Number(i.counted_qty),
      unit_cost: toNumber(i.unit_cost),
    })),
    fichas: ((fichas ?? []) as Ficha[]).map((f) => ({
      ...f,
      prices: (f.prices ?? []).map(toNumber),
      yield_qty: toNumber(f.yield_qty),
      sizes: f.sizes?.length ? f.sizes : ['Único'],
    })),
    fichaItems: ((fichaItems ?? []) as FichaItem[]).map((i) => ({
      ...i,
      quantities: (i.quantities ?? []).map(toNumber),
      correction_factor: Number(i.correction_factor) || 1,
    })),
    settings: (settings ?? []) as AppSetting[],
    team: (team ?? []) as ResponsibleOption[],
  }
}

// ---------------------------------------------------------------------------

export type LancKind = 'entrada' | 'saida' | 'transf'

type Ctx = WorkspaceData & {
  profile: Profile
  loading: boolean
  error: string
  reload: () => Promise<void>
  view: ViewKey
  go: (view: ViewKey) => void
  // permissões
  can: (perm: PermKey) => boolean
  isAdmin: boolean
  myAccess: AccessProfile | null
  showCosts: boolean
  // índices
  item: (id: string | null | undefined) => Protein | undefined
  location: (id: string | null | undefined) => StockLocation | undefined
  locationName: (id: string | null | undefined) => string
  activeLocations: StockLocation[]
  multi: boolean
  opened: boolean
  balance: (itemId: string, locationId?: string | null) => number
  locationsOf: (itemId: string) => string[]
  subsOf: (insumoId: string) => Protein[]
  sourcesOf: (subproductId: string) => Protein[]
  bestLocation: (item: Protein) => string
  doneBatches: Batch[]
  openBatches: BatchRow[]
  costCtx: CostContext
  cmvTarget: number
  alertThreshold: number
  yieldWindowDays: number
  userName: (id: string | null | undefined) => string
  // ações
  rpc: <T = unknown>(fn: string, args: Record<string, unknown>, success?: string) => Promise<{ ok: boolean; data?: T; error?: string }>
  mutate: (
    run: () => PromiseLike<{ error: { message: string; code?: string } | null }>,
    success?: string,
    friendly?: (code: string | undefined, message: string) => string,
  ) => Promise<{ ok: boolean; error?: string }>
  invoke: (fn: string, body: Record<string, unknown>, success?: string) => Promise<{ ok: boolean; error?: string }>
  toast: (message: string, kind?: 'ok' | 'err') => void
  // camadas
  openModal: (node: ReactNode) => void
  closeModal: () => void
  lanc: LancKind | 'ficha' | null
  setLanc: (kind: LancKind | 'ficha' | null) => void
  fichaDraftId: string | null | undefined
  setFichaDraftId: (id: string | null | undefined) => void
  openProduction: (insumoId?: string) => void
  setOpenProduction: (fn: (insumoId?: string) => void) => void
  auditPreset: { loc: string; nonce: number } | null
  startAuditAll: () => void
  movItemFilter: string
  setMovItemFilter: (id: string) => void
}

const WorkspaceContext = createContext<Ctx | null>(null)

export function useWs() {
  const ctx = useContext(WorkspaceContext)
  if (!ctx) throw new Error('useWs fora do WorkspaceProvider')
  return ctx
}

export function WorkspaceProvider({ profile, children }: { profile: Profile; children: ReactNode }) {
  const [data, setData] = useState<WorkspaceData>(emptyData)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [view, setView] = useState<ViewKey>('inicio')
  const [modal, setModal] = useState<ReactNode>(null)
  const [toastState, setToastState] = useState<{ text: string; kind: 'ok' | 'err'; id: number } | null>(null)
  const [lanc, setLancState] = useState<LancKind | 'ficha' | null>(null)
  const [fichaDraftId, setFichaDraftId] = useState<string | null | undefined>(undefined)
  const [auditPreset, setAuditPreset] = useState<{ loc: string; nonce: number } | null>(null)
  const [movItemFilter, setMovItemFilter] = useState('')
  const productionOpener = useRef<(insumoId?: string) => void>(() => {})

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setData(await loadAll(profile))
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro inesperado ao carregar os dados.')
    } finally {
      setLoading(false)
    }
  }, [profile])

  useEffect(() => {
    let cancelled = false
    queueMicrotask(() => {
      if (!cancelled) void reload()
    })
    return () => {
      cancelled = true
    }
  }, [reload])

  const toast = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Date.now()
    setToastState({ text, kind, id })
    window.setTimeout(() => setToastState((current) => (current?.id === id ? null : current)), kind === 'err' ? 6000 : 3800)
  }, [])

  const myAccess = useMemo(
    () => data.accessProfiles.find((p) => p.id === profile.access_profile_id) ?? null,
    [data.accessProfiles, profile.access_profile_id],
  )
  const isAdmin = myAccess ? myAccess.is_admin : profile.role === 'admin'
  const can = useCallback(
    (perm: PermKey) => {
      if (perm === 'inicio') return true
      if (isAdmin) return true
      if (perm === 'usuarios') return false
      return myAccess ? myAccess.permissions.includes(perm) : false
    },
    [isAdmin, myAccess],
  )

  const derived = useMemo(() => {
    const itemMap = new Map(data.items.map((i) => [i.id, i]))
    const locMap = new Map(data.locations.map((l) => [l.id, l]))
    const balanceMap = new Map<string, number>()
    const totals = new Map<string, number>()
    const locsByItem = new Map<string, string[]>()
    for (const b of data.balances) {
      if (Math.abs(b.on_hand) < 1e-9) continue
      balanceMap.set(`${b.item_id}|${b.location_id}`, b.on_hand)
      totals.set(b.item_id, (totals.get(b.item_id) ?? 0) + b.on_hand)
      locsByItem.set(b.item_id, [...(locsByItem.get(b.item_id) ?? []), b.location_id])
    }
    const activeLocations = data.locations.filter((l) => l.active)
    const subsByInsumo = new Map<string, Protein[]>()
    const srcBySub = new Map<string, Protein[]>()
    for (const s of data.sources) {
      const sub = itemMap.get(s.subproduct_id)
      const ins = itemMap.get(s.insumo_id)
      if (sub && ins) {
        if (sub.active) subsByInsumo.set(ins.id, [...(subsByInsumo.get(ins.id) ?? []), sub])
        srcBySub.set(sub.id, [...(srcBySub.get(sub.id) ?? []), ins])
      }
    }
    const doneBatches = data.batches.filter((b): b is Batch => b.status === 'done' && b.net_qty != null)
    const openBatches = data.batches.filter((b) => b.status === 'open' && !b.voided_at)

    const subStats = (subId: string) => {
      let gross = 0
      let net = 0
      for (const b of doneBatches) {
        if (b.subproduct_id === subId && !b.voided_at) {
          gross += b.gross_qty
          net += b.net_qty
        }
      }
      return gross > 0 ? (net / gross) * 100 : null
    }
    const insumoYield = (insumoId: string) => {
      let gross = 0
      let net = 0
      for (const b of doneBatches) {
        if (b.protein_id === insumoId && !b.voided_at) {
          gross += b.gross_qty
          net += b.net_qty
        }
      }
      return gross > 0 ? (net / gross) * 100 : null
    }
    const fichaMap = new Map(data.fichas.map((f) => [f.id, f]))
    const fichaItemMap = new Map<string, FichaItem[]>()
    for (const line of data.fichaItems) fichaItemMap.set(line.recipe_id, [...(fichaItemMap.get(line.recipe_id) ?? []), line])
    const costCtx: CostContext = {
      items: itemMap,
      fichas: fichaMap,
      fichaItems: fichaItemMap,
      estimateSubproduct: (subId) => {
        const source = (srcBySub.get(subId) ?? [])[0]
        if (!source || source.cost == null) return null
        const yieldPct = subStats(subId) ?? insumoYield(source.id) ?? source.target_yield
        return yieldPct ? source.cost / (yieldPct / 100) : null
      },
    }
    const userNames = new Map(data.users.map((u) => [u.id, u.display_name]))
    const setting = (key: string, fallback: number, min: number) => {
      const value = Number(data.settings.find((s) => s.key === key)?.value)
      return Number.isFinite(value) && value >= min ? value : fallback
    }
    return {
      itemMap,
      locMap,
      balanceMap,
      totals,
      locsByItem,
      activeLocations,
      subsByInsumo,
      srcBySub,
      doneBatches,
      openBatches,
      costCtx,
      userNames,
      cmvTarget: setting('cmv_target', 32, 0.1),
      alertThreshold: setting('alert_threshold', 1, 1),
      yieldWindowDays: setting('yield_window_days', 30, 1),
    }
  }, [data])

  const friendlyError = (message: string) => {
    if (/row-level security|permission denied|42501/i.test(message)) return 'Sem permissão para fazer isso.'
    if (/foreign key|23503/i.test(message)) return 'Não dá para excluir: o registro já é usado em outro lugar.'
    if (/duplicate key|23505/i.test(message)) return 'Já existe um registro com esse nome.'
    return message
  }

  const rpc = useCallback(
    async <T,>(fn: string, args: Record<string, unknown>, success?: string) => {
      if (!supabase) return { ok: false, error: 'Supabase não configurado.' }
      const { data: result, error: err } = await supabase.rpc(fn, args)
      if (err) return { ok: false, error: friendlyError(err.message) }
      if (success) toast(success)
      await reload()
      return { ok: true, data: result as T }
    },
    [reload, toast],
  )

  const mutate = useCallback(
    async (
      run: () => PromiseLike<{ error: { message: string; code?: string } | null }>,
      success?: string,
      friendly?: (code: string | undefined, message: string) => string,
    ) => {
      const { error: err } = await run()
      if (err) return { ok: false, error: friendly ? friendly(err.code, err.message) : friendlyError(err.message) }
      if (success) toast(success)
      await reload()
      return { ok: true }
    },
    [reload, toast],
  )

  const invoke = useCallback(
    async (fn: string, body: Record<string, unknown>, success?: string) => {
      if (!supabase) return { ok: false, error: 'Supabase não configurado.' }
      const { error: err } = await supabase.functions.invoke(fn, { body })
      if (err) {
        let message = err.message
        if (err instanceof FunctionsHttpError) {
          try {
            message = ((await err.context.json()) as { error?: string }).error ?? message
          } catch {
            // resposta não é JSON
          }
        }
        return { ok: false, error: message }
      }
      if (success) toast(success)
      await reload()
      return { ok: true }
    },
    [reload, toast],
  )

  const go = useCallback((next: ViewKey) => {
    setModal(null)
    setLancState(null)
    setView(next)
    window.scrollTo(0, 0)
  }, [])

  const setLanc = useCallback((kind: LancKind | 'ficha' | null) => {
    setModal(null)
    setLancState(kind)
  }, [])

  const value: Ctx = {
    ...data,
    profile,
    loading,
    error,
    reload,
    view,
    go,
    can,
    isAdmin,
    myAccess,
    showCosts: can('custos'),
    item: (id) => (id ? derived.itemMap.get(id) : undefined),
    location: (id) => (id ? derived.locMap.get(id) : undefined),
    locationName: (id) => (id ? derived.locMap.get(id)?.name ?? '-' : '-'),
    activeLocations: derived.activeLocations,
    multi: derived.activeLocations.length > 1,
    opened: derived.activeLocations.length > 0 && derived.activeLocations.every((l) => l.opened),
    balance: (itemId, locationId) =>
      locationId ? derived.balanceMap.get(`${itemId}|${locationId}`) ?? 0 : derived.totals.get(itemId) ?? 0,
    locationsOf: (itemId) => derived.locsByItem.get(itemId) ?? [],
    subsOf: (insumoId) => derived.subsByInsumo.get(insumoId) ?? [],
    sourcesOf: (subId) => derived.srcBySub.get(subId) ?? [],
    bestLocation: (it) => {
      const def = it.default_location_id ? derived.locMap.get(it.default_location_id) : undefined
      if (def?.active) return def.id
      const held = (derived.locsByItem.get(it.id) ?? [])
        .filter((l) => derived.locMap.get(l)?.active)
        .sort((a, b) => (derived.balanceMap.get(`${it.id}|${b}`) ?? 0) - (derived.balanceMap.get(`${it.id}|${a}`) ?? 0))
      return held[0] ?? derived.activeLocations[0]?.id ?? ''
    },
    doneBatches: derived.doneBatches,
    openBatches: derived.openBatches,
    costCtx: derived.costCtx,
    cmvTarget: derived.cmvTarget,
    alertThreshold: derived.alertThreshold,
    yieldWindowDays: derived.yieldWindowDays,
    userName: (id) => (id ? derived.userNames.get(id) ?? 'Usuário removido' : 'Sistema'),
    rpc,
    mutate,
    invoke,
    toast,
    openModal: (node) => setModal(node),
    closeModal: () => setModal(null),
    lanc,
    setLanc,
    fichaDraftId,
    setFichaDraftId,
    openProduction: (insumoId) => productionOpener.current(insumoId),
    setOpenProduction: (fn) => {
      productionOpener.current = fn
    },
    auditPreset,
    startAuditAll: () => {
      setAuditPreset({ loc: derived.activeLocations.length > 1 ? '*' : '', nonce: Date.now() })
      go('auditoria')
    },
    movItemFilter,
    setMovItemFilter,
  }

  return (
    <WorkspaceContext.Provider value={value}>
      <div className="ws app">
        {children}
        {modal}
        {toastState && (
        <div className={`toast${toastState.kind === 'err' ? ' err' : ''}`} role="status">
          {toastState.text}
        </div>
      )}
        {loading && <div className="loadbar" aria-hidden="true" />}
      </div>
    </WorkspaceContext.Provider>
  )
}
