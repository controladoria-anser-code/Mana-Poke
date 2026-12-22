export type Role = 'admin' | 'gestor' | 'operador' | 'viewer'

export type Profile = {
  id: string
  account_id: string
  email: string
  full_name: string | null
  role: Role
  enabled: boolean
  created_at: string
  access_profile_id: string | null
}

export type Account = {
  id: string
  name: string
  slug: string
  trial_ends_at: string | null
  created_at: string
}

export type PlanSlug = 'chefe-controle' | 'chefe-cozinha' | 'chefe-executivo'

export type SubscriptionStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'incomplete'
  | 'incomplete_expired'
  | 'unpaid'
  | 'paused'

export type Subscription = {
  id: string
  account_id: string
  stripe_customer_id: string
  stripe_subscription_id: string | null
  plan_slug: PlanSlug
  status: SubscriptionStatus
  current_period_end: string | null
  cancel_at_period_end: boolean
  created_at: string
  updated_at: string
}

// Histórico: essa tabela nasceu só para proteínas, mas hoje cobre qualquer
// ingrediente de cozinha (hortifruti, bebidas, etc.) — `category`/`unit`
// dizem do que se trata; `cost`/`target_yield` continuam opcionais até
// alguém preencher.
export type Protein = {
  id: string
  slug: string
  name: string
  category: StockCategory
  unit: StockUnit
  cost: number | null
  target_yield: number | null
  min_stock_kg: number | null
  active: boolean
  created_at: string
  kind: ItemKind
  purchase_unit: string | null
  purchase_factor: number
  correction_factor: number
  default_location_id: string | null
  stock_controlled: boolean
  notes: string | null
}

export type ItemKind = 'insumo' | 'subproduto'

export type Recipe = {
  id: string
  name: string
  target_markup: number
  notes: string | null
  active: boolean
  created_at: string
}

export type RecipeItem = {
  id: string
  recipe_id: string
  protein_id: string
  protein_name: string
  protein_unit: StockUnit
  quantity: number
  protein_cost: number | null
  protein_target_yield: number | null
}

export type RecipeForm = {
  name: string
  targetMarkup: string
  notes: string
  items: Array<{ proteinId: string; quantity: string }>
}

export type MovementType = 'entrada' | 'saida' | 'ajuste' | 'producao' | 'transferencia' | 'saldo_inicial'

export type StockCategory =
  | 'proteinas'
  | 'carboidrato'
  | 'hortifruti'
  | 'secos_graos'
  | 'laticinios'
  | 'bebidas_insumos'
  | 'embalagens'
  | 'outros'

export type StockUnit = 'kg' | 'g' | 'l' | 'ml' | 'un'

export type StockMovement = {
  id: string
  item_id: string
  item_name: string
  category: StockCategory
  unit: StockUnit
  movement_type: MovementType
  quantity: number
  note: string | null
  created_by: string | null
  created_at: string
}

export type StockLevel = {
  item_id: string
  name: string
  category: StockCategory
  unit: StockUnit
  min_stock: number | null
  on_hand: number
  status: 'ok' | 'low' | 'out' | 'sem_meta'
}

export type Batch = {
  id: string
  protein_id: string
  gross_qty: number
  net_qty: number
  yield_pct: number
  protein_cost_snapshot: number | null
  real_cost_kg: number | null
  shift: Shift
  responsible: string | null
  notes: string | null
  recorded_at: string
  created_by: string | null
  voided_at: string | null
  voided_by: string | null
  void_reason: string | null
  updated_at: string
  subproduct_id: string | null
  status: 'open' | 'done'
  started_at: string | null
  finished_at: string | null
  source_location_id: string | null
  dest_location_id: string | null
  moves_stock: boolean
}

export type Shift = 'manha' | 'tarde' | 'noite'

// Linha crua da view: produção em andamento ainda não tem líquido.
export type BatchRow = Omit<Batch, 'net_qty' | 'yield_pct' | 'real_cost_kg'> & {
  net_qty: number | null
  yield_pct: number | null
  real_cost_kg: number | null
}

export type AppSetting = {
  key: string
  value: string
}

export type ResponsibleOption = {
  id: string
  name: string
  created_at: string
  active: boolean
}

export type BatchForm = {
  proteinId: string
  grossQty: string
  netQty: string
  shift: Batch['shift']
  responsible: string
  notes: string
}

export type BatchEditLog = {
  id: string
  batch_id: string
  edited_by: string | null
  editor_name: string
  reason: string
  changed_fields: string[]
  before_data: Record<string, unknown>
  after_data: Record<string, unknown>
  edited_at: string
}

export type NewUserForm = {
  fullName: string
  email: string
  password: string
  role: Role
}

// ---------------------------------------------------------------------------
// Estoques, perfis, auditoria e fichas (migração 202611180001)

export type AccessProfile = {
  id: string
  name: string
  is_admin: boolean
  system_role: Role | null
  permissions: string[]
  created_at: string
}

export type TeamUser = {
  id: string
  display_name: string
  email: string | null
  enabled: boolean
  access_profile_id: string | null
  created_at: string
  has_records: boolean
}

export type StockLocation = {
  id: string
  name: string
  description: string | null
  active: boolean
  opened: boolean
  created_at: string
}

export type SubproductSource = {
  subproduct_id: string
  insumo_id: string
}

export type StockBalance = {
  item_id: string
  location_id: string
  on_hand: number
}

export type Movement = {
  id: string
  item_id: string
  item_name: string
  category: StockCategory
  unit: StockUnit
  kind: ItemKind
  movement_type: MovementType
  quantity: number
  note: string | null
  created_by: string | null
  created_at: string
  location_id: string
  unit_cost: number | null
  supplier: string | null
  invoice: string | null
  transfer_group: string | null
  batch_id: string | null
  audit_id: string | null
  canceled_at: string | null
  cancel_reason: string | null
  canceled_by_name: string | null
  created_by_name: string
  edit_count: number
}

export type MovementLog = {
  id: string
  movement_id: string
  reason: string
  changes: string
  edited_at: string
  editor_name: string
}

export type StockAudit = {
  id: string
  location_id: string
  filter_label: string
  is_opening: boolean
  created_at: string
  canceled_at: string | null
  cancel_reason: string | null
  created_by_name: string
  canceled_by_name: string | null
}

export type StockAuditItem = {
  id: string
  audit_id: string
  item_id: string
  system_qty: number
  counted_qty: number
  unit_cost: number | null
}

export type AuditLog = {
  id: string
  audit_id: string
  reason: string
  changes: string
  edited_at: string
  editor_name: string
}

export type RecipeKind = 'prato' | 'preparo'

export type Ficha = {
  id: string
  name: string
  kind: RecipeKind
  category: string | null
  sizes: string[]
  prices: (number | null)[]
  yield_qty: number | null
  yield_unit: 'g' | 'ml' | 'un'
  shelf_life: string | null
  storage: string | null
  notes: string | null
  active: boolean
  created_at: string
  updated_at: string
  updated_by_name: string | null
  target_markup: number
}

export type FichaItem = {
  id: string
  recipe_id: string
  protein_id: string | null
  sub_recipe_id: string | null
  protein_name: string
  quantities: (number | null)[]
  unit: string
  correction_factor: number
  position: number
}
