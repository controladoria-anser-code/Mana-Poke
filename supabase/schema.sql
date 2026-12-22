create extension if not exists pgcrypto;

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  slug text not null unique,
  trial_ends_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  email text not null,
  full_name text,
  role text not null default 'operador' check (role in ('admin', 'gestor', 'operador', 'viewer')),
  enabled boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.proteins (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  slug text not null,
  name text not null,
  category text not null default 'proteinas'
    check (category in ('proteinas', 'carboidrato', 'hortifruti', 'secos_graos', 'laticinios', 'bebidas_insumos', 'outros')),
  unit text not null default 'kg' check (unit in ('kg', 'g', 'l', 'ml', 'un')),
  cost numeric(10, 2) check (cost is null or cost > 0),
  target_yield numeric(5, 2) check (target_yield is null or (target_yield > 0 and target_yield <= 100)),
  min_stock_kg numeric(10, 3),
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint proteins_account_slug_unique unique (account_id, slug)
);

create table if not exists public.batches (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  protein_id uuid not null references public.proteins(id) on delete restrict,
  gross_qty numeric(10, 3) not null check (gross_qty > 0),
  net_qty numeric(10, 3) not null check (net_qty > 0 and net_qty <= gross_qty),
  yield_pct numeric(6, 3) not null check (yield_pct > 0 and yield_pct <= 100),
  protein_cost_snapshot numeric(10, 2) not null check (protein_cost_snapshot > 0),
  real_cost_kg numeric(10, 2) not null check (real_cost_kg > 0),
  shift text not null check (shift in ('manha', 'tarde')),
  responsible text not null check (length(btrim(responsible)) > 0),
  notes text,
  recorded_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  voided_at timestamptz,
  voided_by uuid references auth.users(id) on delete set null,
  void_reason text,
  updated_at timestamptz not null default now(),
  constraint batches_void_state_check check (
    (voided_at is null and void_reason is null)
    or
    (voided_at is not null and length(btrim(void_reason)) >= 3)
  )
);

create table if not exists public.batch_edit_logs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  batch_id uuid not null references public.batches(id) on delete restrict,
  edited_by uuid references auth.users(id) on delete set null,
  reason text not null check (length(btrim(reason)) >= 3),
  changed_fields text[] not null check (cardinality(changed_fields) > 0),
  before_data jsonb not null,
  after_data jsonb not null,
  edited_at timestamptz not null default now()
);

create table if not exists public.app_settings (
  account_id uuid not null references public.accounts(id) on delete cascade,
  key text not null,
  value text not null,
  updated_at timestamptz not null default now(),
  primary key (account_id, key)
);

create table if not exists public.production_responsibles (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  stripe_customer_id text not null,
  stripe_subscription_id text,
  plan_slug text not null check (plan_slug in ('chefe-controle', 'chefe-cozinha', 'chefe-executivo')),
  status text not null check (
    status in ('trialing', 'active', 'past_due', 'canceled', 'incomplete', 'incomplete_expired', 'unpaid', 'paused')
  ),
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  target_markup numeric(5, 2) not null default 3 check (target_markup > 0),
  notes text,
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.recipe_items (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  protein_id uuid not null references public.proteins(id) on delete restrict,
  quantity numeric(10, 3) not null check (quantity > 0)
);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  protein_id uuid not null references public.proteins(id) on delete restrict,
  movement_type text not null check (movement_type in ('entrada', 'saida', 'ajuste')),
  quantity numeric(10, 3) not null check (quantity <> 0),
  note text,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create unique index if not exists production_responsibles_account_name_unique
  on public.production_responsibles (account_id, lower(btrim(name)));
create index if not exists recipe_items_recipe_id_idx
  on public.recipe_items (recipe_id);
create index if not exists stock_movements_protein_id_idx
  on public.stock_movements (protein_id, created_at desc);
create index if not exists batches_recorded_at_idx
  on public.batches (recorded_at desc);
create index if not exists batches_account_recorded_at_idx
  on public.batches (account_id, recorded_at desc);
create index if not exists batches_protein_recorded_at_idx
  on public.batches (protein_id, recorded_at desc)
  where voided_at is null;
create index if not exists batch_edit_logs_batch_edited_at_idx
  on public.batch_edit_logs (batch_id, edited_at desc);
create index if not exists proteins_active_name_idx
  on public.proteins (active, name);
create unique index if not exists subscriptions_account_id_unique on public.subscriptions (account_id);
create unique index if not exists subscriptions_stripe_subscription_id_unique
  on public.subscriptions (stripe_subscription_id)
  where stripe_subscription_id is not null;

create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role
  from public.profiles
  where id = auth.uid()
    and enabled = true
$$;

create or replace function public.current_user_account_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select account_id
  from public.profiles
  where id = auth.uid()
    and enabled = true
$$;

create or replace function public.account_has_access(p_account_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.accounts a
    where a.id = p_account_id
      and (
        a.trial_ends_at is null
        or a.trial_ends_at > now()
        or exists (
          select 1
          from public.subscriptions s
          where s.account_id = a.id
            and s.status in ('trialing', 'active', 'past_due')
        )
      )
  )
$$;

create or replace function public.current_user_can_view_costs()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_user_role() in ('admin', 'gestor'), false)
$$;

create or replace function public.current_user_can_view_targets()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_user_role() in ('admin', 'gestor'), false)
$$;

-- Os defaults abaixo só podem ser criados depois que current_user_account_id()
-- existe; é isso que faz `insert` do cliente preencher account_id sozinho,
-- no mesmo padrão de `created_by default auth.uid()`.
alter table public.proteins alter column account_id set default public.current_user_account_id();
alter table public.batches alter column account_id set default public.current_user_account_id();
alter table public.batch_edit_logs alter column account_id set default public.current_user_account_id();
alter table public.production_responsibles alter column account_id set default public.current_user_account_id();
alter table public.app_settings alter column account_id set default public.current_user_account_id();
alter table public.recipes alter column account_id set default public.current_user_account_id();
alter table public.recipe_items alter column account_id set default public.current_user_account_id();
alter table public.stock_movements alter column account_id set default public.current_user_account_id();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta_account_id uuid;
  meta_role text;
  new_account_id uuid;
  business_name text;
begin
  meta_account_id := nullif(new.raw_user_meta_data ->> 'account_id', '')::uuid;

  if meta_account_id is not null then
    meta_role := coalesce(new.raw_user_meta_data ->> 'role', 'operador');

    insert into public.profiles (id, email, full_name, role, enabled, account_id)
    values (
      new.id,
      coalesce(new.email, ''),
      new.raw_user_meta_data ->> 'full_name',
      meta_role,
      true,
      meta_account_id
    )
    on conflict (id) do nothing;
  else
    business_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'business_name', '')), '');

    insert into public.accounts (name, slug, trial_ends_at)
    values (
      coalesce(business_name, 'Minha cozinha'),
      'acc-' || replace(new.id::text, '-', ''),
      now() + interval '7 days'
    )
    returning id into new_account_id;

    insert into public.profiles (id, email, full_name, role, enabled, account_id)
    values (
      new.id,
      coalesce(new.email, ''),
      new.raw_user_meta_data ->> 'full_name',
      'admin',
      true,
      new_account_id
    )
    on conflict (id) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.set_batch_calculated_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  protein_cost numeric(10, 2);
begin
  new.account_id = public.current_user_account_id();

  select cost
  into protein_cost
  from public.proteins
  where id = new.protein_id
    and active = true
    and account_id = new.account_id;

  if protein_cost is null then
    raise exception 'Item não encontrado, inativo ou sem custo definido.';
  end if;

  new.responsible = btrim(new.responsible);
  if lower(new.responsible) = 'outro' then
    if new.notes is null or length(btrim(new.notes)) < 3 then
      raise exception 'Informe o responsável nas observações.';
    end if;
  elsif not exists (
    select 1
    from public.production_responsibles
    where lower(btrim(name)) = lower(new.responsible)
      and account_id = new.account_id
  ) then
    raise exception 'Responsável não cadastrado.';
  end if;

  new.yield_pct = (new.net_qty / new.gross_qty) * 100;
  new.protein_cost_snapshot = protein_cost;
  new.real_cost_kg = protein_cost / (new.yield_pct / 100);
  new.created_by = auth.uid();
  new.updated_at = now();

  return new;
end;
$$;

drop trigger if exists set_batch_calculated_fields on public.batches;
create trigger set_batch_calculated_fields
  before insert on public.batches
  for each row execute function public.set_batch_calculated_fields();

create or replace function public.protect_batch_immutable_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if row(
    new.id,
    new.recorded_at,
    new.created_by
  ) is distinct from row(
    old.id,
    old.recorded_at,
    old.created_by
  ) then
    raise exception 'Identificação, data e autor original do lote não podem ser alterados.';
  end if;

  if row(
    new.protein_id,
    new.gross_qty,
    new.net_qty,
    new.yield_pct,
    new.protein_cost_snapshot,
    new.real_cost_kg,
    new.shift,
    new.responsible,
    new.notes
  ) is distinct from row(
    old.protein_id,
    old.gross_qty,
    old.net_qty,
    old.yield_pct,
    old.protein_cost_snapshot,
    old.real_cost_kg,
    old.shift,
    old.responsible,
    old.notes
  ) and (
    coalesce(pg_catalog.current_setting('app.batch_edit_authorized', true), '') <> 'true'
    or public.current_user_role() not in ('admin', 'gestor')
  ) then
    raise exception 'Lotes somente podem ser editados pela operação auditável.' using errcode = '42501';
  end if;

  if old.voided_at is not null and row(new.voided_at, new.voided_by, new.void_reason)
    is distinct from row(old.voided_at, old.voided_by, old.void_reason) then
    raise exception 'Uma anulação não pode ser alterada.';
  end if;

  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists protect_batch_immutable_fields on public.batches;
create trigger protect_batch_immutable_fields
  before update on public.batches
  for each row execute function public.protect_batch_immutable_fields();

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_app_settings_updated_at on public.app_settings;
create trigger set_app_settings_updated_at
  before update on public.app_settings
  for each row execute function public.set_updated_at();

drop trigger if exists set_subscriptions_updated_at on public.subscriptions;
create trigger set_subscriptions_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();

drop trigger if exists set_recipes_updated_at on public.recipes;
create trigger set_recipes_updated_at
  before update on public.recipes
  for each row execute function public.set_updated_at();

create or replace function public.void_batch(p_batch_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.current_user_role() not in ('admin', 'gestor') then
    raise exception 'Sem permissão para anular lotes.' using errcode = '42501';
  end if;

  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'Informe um motivo com pelo menos 3 caracteres.' using errcode = '22023';
  end if;

  update public.batches
  set
    voided_at = now(),
    voided_by = auth.uid(),
    void_reason = btrim(p_reason)
  where id = p_batch_id
    and voided_at is null
    and account_id = public.current_user_account_id();

  if not found then
    raise exception 'Lote não encontrado ou já anulado.' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.edit_batch(
  p_batch_id uuid,
  p_protein_id uuid,
  p_gross_qty numeric,
  p_net_qty numeric,
  p_shift text,
  p_responsible text,
  p_notes text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous_batch public.batches%rowtype;
  next_cost numeric(10, 2);
  next_yield numeric(6, 3);
  next_real_cost numeric(10, 2);
  clean_responsible text;
  clean_notes text;
  clean_reason text;
  before_snapshot jsonb;
  after_snapshot jsonb;
  fields_changed text[];
begin
  if public.current_user_role() not in ('admin', 'gestor') then
    raise exception 'Sem permissão para editar lotes.' using errcode = '42501';
  end if;

  clean_reason := btrim(coalesce(p_reason, ''));
  if length(clean_reason) < 3 then
    raise exception 'Informe uma justificativa com pelo menos 3 caracteres.' using errcode = '22023';
  end if;

  select *
  into previous_batch
  from public.batches
  where id = p_batch_id
    and account_id = public.current_user_account_id()
  for update;

  if not found then
    raise exception 'Lote não encontrado.' using errcode = 'P0002';
  end if;

  if previous_batch.voided_at is not null then
    raise exception 'Um lote anulado não pode ser editado.' using errcode = '22023';
  end if;

  if p_gross_qty is null or p_gross_qty <= 0
    or p_net_qty is null or p_net_qty <= 0 or p_net_qty > p_gross_qty then
    raise exception 'Confira a quantidade bruta e a quantidade líquida.' using errcode = '22023';
  end if;

  if p_shift not in ('manha', 'tarde') then
    raise exception 'Turno inválido.' using errcode = '22023';
  end if;

  clean_responsible := btrim(coalesce(p_responsible, ''));
  clean_notes := nullif(btrim(coalesce(p_notes, '')), '');
  if length(clean_responsible) = 0 then
    raise exception 'Informe o responsável.' using errcode = '22023';
  elsif lower(clean_responsible) = 'outro' then
    if clean_notes is null or length(clean_notes) < 3 then
      raise exception 'Informe o responsável nas observações.' using errcode = '22023';
    end if;
  elsif clean_responsible <> previous_batch.responsible and not exists (
    select 1
    from public.production_responsibles
    where lower(btrim(name)) = lower(clean_responsible)
      and account_id = previous_batch.account_id
  ) then
    raise exception 'Responsável não cadastrado.' using errcode = '22023';
  end if;

  if p_protein_id = previous_batch.protein_id then
    next_cost := previous_batch.protein_cost_snapshot;
  else
    select cost
    into next_cost
    from public.proteins
    where id = p_protein_id
      and active = true
      and account_id = previous_batch.account_id;

    if next_cost is null then
      raise exception 'Item não encontrado, inativo ou sem custo definido.' using errcode = '22023';
    end if;
  end if;

  next_yield := (p_net_qty / p_gross_qty) * 100;
  if next_yield <= 0 then
    raise exception 'O rendimento calculado é menor que a precisão permitida.' using errcode = '22023';
  end if;
  next_real_cost := next_cost / (next_yield / 100);

  before_snapshot := jsonb_build_object(
    'protein_id', previous_batch.protein_id,
    'gross_qty', previous_batch.gross_qty,
    'net_qty', previous_batch.net_qty,
    'yield_pct', previous_batch.yield_pct,
    'protein_cost_snapshot', previous_batch.protein_cost_snapshot,
    'real_cost_kg', previous_batch.real_cost_kg,
    'shift', previous_batch.shift,
    'responsible', previous_batch.responsible,
    'notes', previous_batch.notes
  );
  after_snapshot := jsonb_build_object(
    'protein_id', p_protein_id,
    'gross_qty', p_gross_qty,
    'net_qty', p_net_qty,
    'yield_pct', next_yield,
    'protein_cost_snapshot', next_cost,
    'real_cost_kg', next_real_cost,
    'shift', p_shift,
    'responsible', clean_responsible,
    'notes', clean_notes
  );

  select coalesce(array_agg(entry.key order by entry.key), array[]::text[])
  into fields_changed
  from jsonb_each(before_snapshot) as entry
  where entry.value is distinct from after_snapshot -> entry.key;

  if cardinality(fields_changed) = 0 then
    raise exception 'Nenhuma alteração foi informada.' using errcode = '22023';
  end if;

  perform pg_catalog.set_config('app.batch_edit_authorized', 'true', true);

  update public.batches
  set
    protein_id = p_protein_id,
    gross_qty = p_gross_qty,
    net_qty = p_net_qty,
    yield_pct = next_yield,
    protein_cost_snapshot = next_cost,
    real_cost_kg = next_real_cost,
    shift = p_shift,
    responsible = clean_responsible,
    notes = clean_notes
  where id = p_batch_id;

  insert into public.batch_edit_logs (
    batch_id,
    edited_by,
    reason,
    changed_fields,
    before_data,
    after_data,
    account_id
  ) values (
    p_batch_id,
    auth.uid(),
    clean_reason,
    fields_changed,
    before_snapshot,
    after_snapshot,
    previous_batch.account_id
  );
end;
$$;

create or replace function public.set_user_role(p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.current_user_role() <> 'admin' then
    raise exception 'Somente administradores podem alterar níveis.' using errcode = '42501';
  end if;

  if p_user_id = auth.uid() then
    raise exception 'O administrador não pode alterar o próprio nível.' using errcode = '22023';
  end if;

  if p_role not in ('admin', 'gestor', 'operador', 'viewer') then
    raise exception 'Nível inválido.' using errcode = '22023';
  end if;

  update public.profiles
  set role = p_role
  where id = p_user_id
    and account_id = public.current_user_account_id();

  if not found then
    raise exception 'Usuário não encontrado.' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.set_user_enabled(p_user_id uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.current_user_role() <> 'admin' then
    raise exception 'Somente administradores podem habilitar usuários.' using errcode = '42501';
  end if;

  if p_user_id = auth.uid() and p_enabled = false then
    raise exception 'O administrador não pode bloquear o próprio acesso.' using errcode = '22023';
  end if;

  update public.profiles
  set enabled = p_enabled
  where id = p_user_id
    and account_id = public.current_user_account_id();

  if not found then
    raise exception 'Usuário não encontrado.' using errcode = 'P0002';
  end if;
end;
$$;

alter table public.accounts enable row level security;
alter table public.subscriptions enable row level security;
alter table public.profiles enable row level security;
alter table public.proteins enable row level security;
alter table public.batches enable row level security;
alter table public.batch_edit_logs enable row level security;
alter table public.app_settings enable row level security;
alter table public.production_responsibles enable row level security;
alter table public.recipes enable row level security;
alter table public.recipe_items enable row level security;
alter table public.stock_movements enable row level security;

drop policy if exists "accounts_select_own" on public.accounts;
create policy "accounts_select_own"
on public.accounts for select
to authenticated
using (id = public.current_user_account_id());

drop policy if exists "subscriptions_select_own_account" on public.subscriptions;
create policy "subscriptions_select_own_account"
on public.subscriptions for select
to authenticated
using (account_id = public.current_user_account_id());

drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin"
on public.profiles for select
to authenticated
using (
  auth.uid() = id
  or (public.current_user_role() = 'admin' and account_id = public.current_user_account_id())
);

drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_update_admin" on public.profiles;

drop policy if exists "responsibles_select_authenticated" on public.production_responsibles;
create policy "responsibles_select_authenticated"
on public.production_responsibles for select
to authenticated
using (public.current_user_role() is not null and account_id = public.current_user_account_id());

drop policy if exists "responsibles_insert_admin" on public.production_responsibles;
create policy "responsibles_insert_admin"
on public.production_responsibles for insert
to authenticated
with check (
  public.current_user_role() = 'admin'
  and created_by = auth.uid()
  and account_id = public.current_user_account_id()
  and public.account_has_access(account_id)
);

drop policy if exists "responsibles_delete_admin" on public.production_responsibles;
create policy "responsibles_delete_admin"
on public.production_responsibles for delete
to authenticated
using (public.current_user_role() = 'admin' and account_id = public.current_user_account_id());

drop policy if exists "proteins_select_authenticated" on public.proteins;
create policy "proteins_select_authenticated"
on public.proteins for select
to authenticated
using (public.current_user_role() is not null and account_id = public.current_user_account_id());

drop policy if exists "proteins_insert_managers" on public.proteins;
create policy "proteins_insert_managers"
on public.proteins for insert
to authenticated
with check (
  public.current_user_role() in ('admin', 'gestor')
  and created_by = auth.uid()
  and account_id = public.current_user_account_id()
  and public.account_has_access(account_id)
);

drop policy if exists "proteins_update_managers" on public.proteins;
create policy "proteins_update_managers"
on public.proteins for update
to authenticated
using (public.current_user_role() in ('admin', 'gestor') and account_id = public.current_user_account_id())
with check (
  public.current_user_role() in ('admin', 'gestor')
  and account_id = public.current_user_account_id()
  and public.account_has_access(account_id)
);

drop policy if exists "proteins_delete_managers" on public.proteins;
create policy "proteins_delete_managers"
on public.proteins for delete
to authenticated
using (public.current_user_role() in ('admin', 'gestor') and account_id = public.current_user_account_id());

drop policy if exists "batches_select_authenticated" on public.batches;
create policy "batches_select_authenticated"
on public.batches for select
to authenticated
using (public.current_user_role() is not null and account_id = public.current_user_account_id());

drop policy if exists "batches_insert_operation" on public.batches;
create policy "batches_insert_operation"
on public.batches for insert
to authenticated
with check (
  public.current_user_role() in ('admin', 'gestor', 'operador')
  and created_by = auth.uid()
  and account_id = public.current_user_account_id()
  and public.account_has_access(account_id)
);

drop policy if exists "batches_update_managers" on public.batches;
drop policy if exists "batches_delete_managers" on public.batches;

drop policy if exists "batch_edit_logs_select_managers" on public.batch_edit_logs;
create policy "batch_edit_logs_select_managers"
on public.batch_edit_logs for select
to authenticated
using (
  public.current_user_role() in ('admin', 'gestor')
  and account_id = public.current_user_account_id()
);

drop policy if exists "settings_select_authenticated" on public.app_settings;
create policy "settings_select_authenticated"
on public.app_settings for select
to authenticated
using (public.current_user_role() is not null and account_id = public.current_user_account_id());

drop policy if exists "settings_write_managers" on public.app_settings;
create policy "settings_write_managers"
on public.app_settings for all
to authenticated
using (public.current_user_role() in ('admin', 'gestor') and account_id = public.current_user_account_id())
with check (
  public.current_user_role() in ('admin', 'gestor')
  and account_id = public.current_user_account_id()
  and public.account_has_access(account_id)
);

drop policy if exists "recipes_select_managers" on public.recipes;
create policy "recipes_select_managers"
on public.recipes for select
to authenticated
using (account_id = public.current_user_account_id() and public.current_user_can_view_costs());

drop policy if exists "recipes_insert_managers" on public.recipes;
create policy "recipes_insert_managers"
on public.recipes for insert
to authenticated
with check (
  public.current_user_role() in ('admin', 'gestor')
  and created_by = auth.uid()
  and account_id = public.current_user_account_id()
  and public.account_has_access(account_id)
);

drop policy if exists "recipes_update_managers" on public.recipes;
create policy "recipes_update_managers"
on public.recipes for update
to authenticated
using (public.current_user_role() in ('admin', 'gestor') and account_id = public.current_user_account_id())
with check (
  public.current_user_role() in ('admin', 'gestor')
  and account_id = public.current_user_account_id()
  and public.account_has_access(account_id)
);

drop policy if exists "recipes_delete_managers" on public.recipes;
create policy "recipes_delete_managers"
on public.recipes for delete
to authenticated
using (public.current_user_role() in ('admin', 'gestor') and account_id = public.current_user_account_id());

drop policy if exists "recipe_items_select_managers" on public.recipe_items;
create policy "recipe_items_select_managers"
on public.recipe_items for select
to authenticated
using (account_id = public.current_user_account_id() and public.current_user_can_view_costs());

drop policy if exists "recipe_items_write_managers" on public.recipe_items;
create policy "recipe_items_write_managers"
on public.recipe_items for all
to authenticated
using (public.current_user_role() in ('admin', 'gestor') and account_id = public.current_user_account_id())
with check (
  public.current_user_role() in ('admin', 'gestor')
  and account_id = public.current_user_account_id()
  and public.account_has_access(account_id)
);

drop policy if exists "stock_movements_select_authenticated" on public.stock_movements;
create policy "stock_movements_select_authenticated"
on public.stock_movements for select
to authenticated
using (account_id = public.current_user_account_id() and public.current_user_role() is not null);

drop policy if exists "stock_movements_insert_managers" on public.stock_movements;
create policy "stock_movements_insert_managers"
on public.stock_movements for insert
to authenticated
with check (
  public.current_user_role() in ('admin', 'gestor')
  and created_by = auth.uid()
  and account_id = public.current_user_account_id()
  and public.account_has_access(account_id)
);

drop policy if exists "stock_movements_delete_managers" on public.stock_movements;
create policy "stock_movements_delete_managers"
on public.stock_movements for delete
to authenticated
using (public.current_user_role() in ('admin', 'gestor') and account_id = public.current_user_account_id());

create or replace view public.proteins_for_current_user
with (security_barrier = true)
as
select
  id,
  slug,
  name,
  category,
  unit,
  min_stock_kg,
  case
    when public.current_user_can_view_costs() then cost
    else null::numeric(10, 2)
  end as cost,
  case
    when public.current_user_can_view_targets() then target_yield
    else null::numeric(5, 2)
  end as target_yield,
  active,
  created_at
from public.proteins
where public.current_user_role() is not null
  and account_id = public.current_user_account_id();

create or replace view public.batches_for_current_user
with (security_barrier = true)
as
select
  id,
  protein_id,
  gross_qty,
  net_qty,
  yield_pct,
  case
    when public.current_user_can_view_costs() then protein_cost_snapshot
    else null::numeric(10, 2)
  end as protein_cost_snapshot,
  case
    when public.current_user_can_view_costs() then real_cost_kg
    else null::numeric(10, 2)
  end as real_cost_kg,
  shift,
  responsible,
  notes,
  recorded_at,
  created_by,
  voided_at,
  voided_by,
  void_reason,
  updated_at
from public.batches
where public.current_user_role() is not null
  and account_id = public.current_user_account_id();

create or replace view public.latest_batches_for_current_user
with (security_barrier = true)
as
select distinct on (protein_id)
  id,
  protein_id,
  gross_qty,
  net_qty,
  yield_pct,
  case
    when public.current_user_can_view_costs() then protein_cost_snapshot
    else null::numeric(10, 2)
  end as protein_cost_snapshot,
  case
    when public.current_user_can_view_costs() then real_cost_kg
    else null::numeric(10, 2)
  end as real_cost_kg,
  shift,
  responsible,
  notes,
  recorded_at,
  created_by,
  voided_at,
  voided_by,
  void_reason,
  updated_at
from public.batches
where voided_at is null
  and public.current_user_role() is not null
  and account_id = public.current_user_account_id()
order by protein_id, recorded_at desc;

create or replace view public.batch_edit_logs_for_current_user
with (security_barrier = true)
as
select
  log.id,
  log.batch_id,
  log.edited_by,
  coalesce(
    nullif(btrim(profile.full_name), ''),
    nullif(btrim(profile.email), ''),
    'Usuário removido'
  ) as editor_name,
  log.reason,
  log.changed_fields,
  log.before_data,
  log.after_data,
  log.edited_at
from public.batch_edit_logs as log
left join public.profiles as profile on profile.id = log.edited_by
where public.current_user_role() in ('admin', 'gestor')
  and log.account_id = public.current_user_account_id();

create or replace view public.recipes_for_current_user
with (security_barrier = true)
as
select id, name, target_markup, notes, active, created_at
from public.recipes
where account_id = public.current_user_account_id()
  and public.current_user_can_view_costs();

create or replace view public.recipe_items_for_current_user
with (security_barrier = true)
as
select
  ri.id,
  ri.recipe_id,
  ri.protein_id,
  p.name as protein_name,
  p.unit as protein_unit,
  ri.quantity,
  p.cost as protein_cost,
  p.target_yield as protein_target_yield
from public.recipe_items ri
join public.proteins p on p.id = ri.protein_id
where ri.account_id = public.current_user_account_id()
  and public.current_user_can_view_costs();

create or replace view public.stock_levels_for_current_user
with (security_barrier = true)
as
select
  p.id as item_id,
  p.name,
  p.category,
  p.unit,
  p.min_stock_kg as min_stock,
  coalesce(m.on_hand, 0) as on_hand,
  case
    when p.min_stock_kg is null then 'sem_meta'
    when coalesce(m.on_hand, 0) <= 0 then 'out'
    when coalesce(m.on_hand, 0) < p.min_stock_kg then 'low'
    else 'ok'
  end as status
from public.proteins p
left join (
  select protein_id, sum(quantity) as on_hand
  from public.stock_movements
  where account_id = public.current_user_account_id()
  group by protein_id
) m on m.protein_id = p.id
where p.account_id = public.current_user_account_id()
  and p.active = true
  and public.current_user_role() is not null;

create or replace view public.stock_movements_for_current_user
with (security_barrier = true)
as
select
  sm.id,
  p.id as item_id,
  p.name as item_name,
  p.category,
  p.unit,
  sm.movement_type,
  sm.quantity,
  sm.note,
  sm.created_by,
  sm.created_at
from public.stock_movements sm
join public.proteins p on p.id = sm.protein_id
where sm.account_id = public.current_user_account_id()
  and public.current_user_role() is not null
order by sm.created_at desc;

revoke all on public.accounts from anon, authenticated;
revoke all on public.subscriptions from anon, authenticated;
revoke all on public.profiles from anon, authenticated;
revoke all on public.proteins from anon, authenticated;
revoke all on public.batches from anon, authenticated;
revoke all on public.batch_edit_logs from public, anon, authenticated;
revoke all on public.app_settings from anon, authenticated;
revoke all on public.production_responsibles from anon, authenticated;
revoke all on public.proteins_for_current_user from anon, authenticated;
revoke all on public.batches_for_current_user from anon, authenticated;
revoke all on public.latest_batches_for_current_user from anon, authenticated;
revoke all on public.batch_edit_logs_for_current_user from public, anon, authenticated;
revoke all on public.recipes from anon, authenticated;
revoke all on public.recipe_items from anon, authenticated;
revoke all on public.stock_movements from anon, authenticated;
revoke all on public.recipes_for_current_user from anon, authenticated;
revoke all on public.recipe_items_for_current_user from anon, authenticated;
revoke all on public.stock_levels_for_current_user from anon, authenticated;
revoke all on public.stock_movements_for_current_user from anon, authenticated;

grant select on public.accounts to authenticated;
grant select on public.subscriptions to authenticated;

grant select on public.profiles to authenticated;

grant select (id, slug, name, category, unit, active, created_at, min_stock_kg) on public.proteins to authenticated;
grant insert (slug, name, category, unit, cost, target_yield, min_stock_kg) on public.proteins to authenticated;
grant update (name, cost, target_yield, active, category, unit, min_stock_kg) on public.proteins to authenticated;
grant delete on public.proteins to authenticated;

grant select (
  id,
  protein_id,
  gross_qty,
  net_qty,
  yield_pct,
  shift,
  responsible,
  notes,
  recorded_at,
  created_by,
  voided_at,
  voided_by,
  void_reason,
  updated_at
) on public.batches to authenticated;
grant insert (protein_id, gross_qty, net_qty, shift, responsible, notes) on public.batches to authenticated;

grant select on public.app_settings to authenticated;
grant insert (key, value) on public.app_settings to authenticated;
grant update (value) on public.app_settings to authenticated;

grant select on public.production_responsibles to authenticated;
grant insert (name) on public.production_responsibles to authenticated;
grant delete on public.production_responsibles to authenticated;

grant select on public.proteins_for_current_user to authenticated;
grant select on public.batches_for_current_user to authenticated;
grant select on public.latest_batches_for_current_user to authenticated;
grant select on public.batch_edit_logs_for_current_user to authenticated;

grant select (id, name, target_markup, notes, active, created_at) on public.recipes to authenticated;
grant insert (name, target_markup, notes) on public.recipes to authenticated;
grant update (name, target_markup, notes, active) on public.recipes to authenticated;
grant delete on public.recipes to authenticated;

grant select (id, recipe_id, protein_id, quantity) on public.recipe_items to authenticated;
grant insert (recipe_id, protein_id, quantity) on public.recipe_items to authenticated;
grant update (quantity) on public.recipe_items to authenticated;
grant delete on public.recipe_items to authenticated;

grant select (id, protein_id, movement_type, quantity, note, created_at) on public.stock_movements to authenticated;
grant insert (protein_id, movement_type, quantity, note) on public.stock_movements to authenticated;
grant delete on public.stock_movements to authenticated;

grant select on public.recipes_for_current_user to authenticated;
grant select on public.recipe_items_for_current_user to authenticated;
grant select on public.stock_levels_for_current_user to authenticated;
grant select on public.stock_movements_for_current_user to authenticated;

revoke all on function public.current_user_role() from public, anon;
revoke all on function public.current_user_account_id() from public, anon;
revoke all on function public.account_has_access(uuid) from public, anon;
revoke all on function public.current_user_can_view_costs() from public, anon, authenticated;
revoke all on function public.current_user_can_view_targets() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.set_batch_calculated_fields() from public, anon, authenticated;
revoke all on function public.protect_batch_immutable_fields() from public, anon, authenticated;
revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.void_batch(uuid, text) from public, anon;
revoke all on function public.edit_batch(uuid, uuid, numeric, numeric, text, text, text, text) from public, anon;
revoke all on function public.set_user_role(uuid, text) from public, anon;
revoke all on function public.set_user_enabled(uuid, boolean) from public, anon;

grant execute on function public.current_user_role() to authenticated;
grant execute on function public.current_user_account_id() to authenticated;
grant execute on function public.account_has_access(uuid) to authenticated;
grant execute on function public.current_user_can_view_costs() to authenticated;
grant execute on function public.current_user_can_view_targets() to authenticated;
grant execute on function public.void_batch(uuid, text) to authenticated;
grant execute on function public.edit_batch(uuid, uuid, numeric, numeric, text, text, text, text) to authenticated;
grant execute on function public.set_user_role(uuid, text) to authenticated;
grant execute on function public.set_user_enabled(uuid, boolean) to authenticated;


-- =====================================================================
-- Incorporado de supabase/migrations/202611180001_estoque_producao_auditoria.sql
-- (estoques, subprodutos, produção em duas etapas, auditoria, fichas com
-- tamanhos/preparos e perfis de acesso). Numa instalação nova ele roda
-- sobre as tabelas criadas acima.
-- =====================================================================

-- =====================================================================
-- Estoques, subprodutos, produção em duas etapas, auditoria, fichas
-- técnicas com tamanhos/preparos e perfis de acesso editáveis.
--
-- Migração ADITIVA: nenhuma linha existente é apagada.
--   * Cada conta ganha um "Estoque principal"; todo movimento antigo e
--     todo item passam a apontar para ele.
--   * Cada conta ganha 4 perfis de acesso equivalentes aos papéis atuais
--     (Administrador, Gestor, Operador, Leitor) e cada usuário é ligado
--     ao perfil do seu papel. A coluna profiles.role continua existindo
--     e é mantida em sincronia com o perfil.
--   * Lotes antigos ficam como "finalizados, sem subproduto" e não
--     mexem no estoque (como sempre foi). Lotes novos baixam o bruto do
--     insumo e dão entrada do líquido no subproduto.
--   * Fichas antigas viram "prato" com um tamanho "Único"; a quantidade
--     de cada ingrediente é copiada para a nova coluna por tamanho.
--   * Movimentos de estoque deixam de ser apagados: passam a ser
--     cancelados com motivo (o registro original fica no histórico).
-- =====================================================================

reset role;

begin;

-- 0. Views que dependem de colunas alteradas (recriadas no fim) ---------

drop view if exists public.stock_levels_for_current_user;
drop view if exists public.stock_movements_for_current_user;
drop view if exists public.stock_balances_for_current_user;
drop view if exists public.recipe_items_for_current_user;
drop view if exists public.recipes_for_current_user;
drop view if exists public.proteins_for_current_user;
drop view if exists public.latest_batches_for_current_user;
drop view if exists public.batches_for_current_user;

-- 1. Perfis de acesso ----------------------------------------------------

create table if not exists public.access_profiles (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade
    default public.current_user_account_id(),
  name text not null check (length(btrim(name)) > 0),
  is_admin boolean not null default false,
  system_role text check (system_role in ('admin', 'gestor', 'operador', 'viewer')),
  permissions text[] not null default array['inicio']::text[],
  created_at timestamptz not null default now()
);

create unique index if not exists access_profiles_account_name_unique
  on public.access_profiles (account_id, lower(btrim(name)));

alter table public.profiles
  add column if not exists access_profile_id uuid references public.access_profiles(id) on delete restrict;

-- 2. Estoques (locais) ---------------------------------------------------

create table if not exists public.stock_locations (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade
    default public.current_user_account_id(),
  name text not null check (length(btrim(name)) > 0),
  description text,
  active boolean not null default true,
  opened boolean not null default false,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create unique index if not exists stock_locations_account_name_unique
  on public.stock_locations (account_id, lower(btrim(name)));

-- 3. Dados padrão por conta (perfis + estoque principal) -----------------

create or replace function public.seed_account_defaults(p_account_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.access_profiles where account_id = p_account_id) then
    insert into public.access_profiles (account_id, name, is_admin, system_role, permissions) values
      (p_account_id, 'Administrador', true, 'admin', array['inicio']::text[]),
      (p_account_id, 'Gestor', false, 'gestor', array[
        'inicio', 'insumos', 'subprodutos', 'locais', 'fichas', 'estoque', 'producao', 'auditoria',
        'recebimento', 'saida', 'transferencia', 'r-rend', 'r-mov', 'r-custos', 'r-alertas', 'custos'
      ]::text[]),
      (p_account_id, 'Operador', false, 'operador', array[
        'inicio', 'estoque', 'producao', 'r-rend', 'r-alertas'
      ]::text[]),
      (p_account_id, 'Leitor', false, 'viewer', array[
        'inicio', 'estoque', 'r-rend', 'r-mov', 'r-alertas'
      ]::text[]);
  end if;

  if not exists (select 1 from public.stock_locations where account_id = p_account_id) then
    insert into public.stock_locations (account_id, name, opened, created_by)
    values (p_account_id, 'Estoque principal', false, null);
  end if;
end;
$$;

do $$
declare
  acc record;
begin
  for acc in select id from public.accounts loop
    perform public.seed_account_defaults(acc.id);
  end loop;
end;
$$;

update public.profiles pr
set access_profile_id = ap.id
from public.access_profiles ap
where pr.access_profile_id is null
  and ap.account_id = pr.account_id
  and ap.system_role = pr.role;

-- 4. Itens: insumos e subprodutos na mesma tabela ------------------------

alter table public.proteins
  add column if not exists kind text not null default 'insumo',
  add column if not exists purchase_unit text,
  add column if not exists purchase_factor numeric(12, 4) not null default 1,
  add column if not exists correction_factor numeric(6, 3) not null default 1,
  add column if not exists default_location_id uuid references public.stock_locations(id) on delete set null,
  add column if not exists stock_controlled boolean not null default true,
  add column if not exists notes text;

alter table public.proteins alter column cost type numeric(12, 4);

do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.proteins'::regclass
      and contype = 'c'
      and (pg_get_constraintdef(oid) ilike '%category%'
        or pg_get_constraintdef(oid) ilike '%kind%'
        or pg_get_constraintdef(oid) ilike '%purchase_factor%'
        or pg_get_constraintdef(oid) ilike '%correction_factor%')
  loop
    execute format('alter table public.proteins drop constraint %I', c.conname);
  end loop;
end;
$$;

alter table public.proteins
  add constraint proteins_category_check check (
    category in ('proteinas', 'carboidrato', 'hortifruti', 'secos_graos', 'laticinios', 'bebidas_insumos', 'embalagens', 'outros')
  ),
  add constraint proteins_kind_check check (kind in ('insumo', 'subproduto')),
  add constraint proteins_purchase_factor_check check (purchase_factor > 0),
  add constraint proteins_correction_factor_check check (correction_factor >= 1);

update public.proteins p
set default_location_id = l.id
from public.stock_locations l
where p.default_location_id is null
  and l.account_id = p.account_id;

create table if not exists public.subproduct_sources (
  subproduct_id uuid not null references public.proteins(id) on delete cascade,
  insumo_id uuid not null references public.proteins(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade
    default public.current_user_account_id(),
  primary key (subproduct_id, insumo_id)
);

-- 5. Movimentos de estoque -----------------------------------------------

alter table public.stock_movements
  add column if not exists location_id uuid references public.stock_locations(id) on delete restrict,
  add column if not exists unit_cost numeric(12, 4),
  add column if not exists supplier text,
  add column if not exists invoice text,
  add column if not exists transfer_group uuid,
  add column if not exists batch_id uuid references public.batches(id) on delete restrict,
  add column if not exists audit_id uuid,
  add column if not exists canceled_at timestamptz,
  add column if not exists canceled_by uuid references auth.users(id) on delete set null,
  add column if not exists cancel_reason text;

update public.stock_movements m
set location_id = coalesce(
  (select p.default_location_id from public.proteins p where p.id = m.protein_id),
  (select l.id from public.stock_locations l where l.account_id = m.account_id order by l.created_at limit 1)
)
where m.location_id is null;

alter table public.stock_movements alter column location_id set not null;

do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.stock_movements'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%movement_type%'
  loop
    execute format('alter table public.stock_movements drop constraint %I', c.conname);
  end loop;
end;
$$;

alter table public.stock_movements
  add constraint stock_movements_movement_type_check check (
    movement_type in ('entrada', 'saida', 'ajuste', 'producao', 'transferencia', 'saldo_inicial')
  );

alter table public.stock_movements drop constraint if exists stock_movements_cancel_state_check;
alter table public.stock_movements
  add constraint stock_movements_cancel_state_check check (
    (canceled_at is null and cancel_reason is null)
    or (canceled_at is not null and length(btrim(cancel_reason)) >= 3)
  );

create index if not exists stock_movements_location_idx
  on public.stock_movements (location_id, protein_id);
create index if not exists stock_movements_account_created_idx
  on public.stock_movements (account_id, created_at desc);
create index if not exists stock_movements_batch_idx
  on public.stock_movements (batch_id) where batch_id is not null;
create index if not exists stock_movements_transfer_idx
  on public.stock_movements (transfer_group) where transfer_group is not null;

create table if not exists public.stock_movement_logs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade
    default public.current_user_account_id(),
  movement_id uuid not null references public.stock_movements(id) on delete restrict,
  edited_by uuid references auth.users(id) on delete set null default auth.uid(),
  reason text not null check (length(btrim(reason)) >= 3),
  changes text not null,
  before_data jsonb not null,
  after_data jsonb not null,
  edited_at timestamptz not null default now()
);

create index if not exists stock_movement_logs_movement_idx
  on public.stock_movement_logs (movement_id, edited_at desc);

-- 6. Lotes: produção em duas etapas --------------------------------------

alter table public.batches
  add column if not exists subproduct_id uuid references public.proteins(id) on delete restrict,
  add column if not exists status text not null default 'done',
  add column if not exists started_at timestamptz,
  add column if not exists finished_at timestamptz,
  add column if not exists source_location_id uuid references public.stock_locations(id) on delete restrict,
  add column if not exists dest_location_id uuid references public.stock_locations(id) on delete restrict,
  add column if not exists moves_stock boolean not null default false;

alter table public.batches alter column net_qty drop not null;
alter table public.batches alter column yield_pct drop not null;
alter table public.batches alter column real_cost_kg drop not null;

do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.batches'::regclass
      and contype = 'c'
      and (pg_get_constraintdef(oid) ilike '%shift%' or pg_get_constraintdef(oid) ilike '%status%')
  loop
    execute format('alter table public.batches drop constraint %I', c.conname);
  end loop;
end;
$$;

alter table public.batches
  add constraint batches_shift_check check (shift in ('manha', 'tarde', 'noite')),
  add constraint batches_status_check check (
    (status = 'open' and net_qty is null)
    or (status = 'done' and net_qty is not null)
  );

create index if not exists batches_open_idx
  on public.batches (account_id) where status = 'open' and voided_at is null;

-- 7. Auditorias ----------------------------------------------------------

create table if not exists public.stock_audits (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade
    default public.current_user_account_id(),
  location_id uuid not null references public.stock_locations(id) on delete restrict,
  filter_label text not null default '',
  is_opening boolean not null default false,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  canceled_at timestamptz,
  canceled_by uuid references auth.users(id) on delete set null,
  cancel_reason text
);

create table if not exists public.stock_audit_items (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade
    default public.current_user_account_id(),
  audit_id uuid not null references public.stock_audits(id) on delete cascade,
  item_id uuid not null references public.proteins(id) on delete restrict,
  system_qty numeric(12, 3) not null,
  counted_qty numeric(12, 3) not null check (counted_qty >= 0),
  unit_cost numeric(12, 4)
);

create table if not exists public.stock_audit_logs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade
    default public.current_user_account_id(),
  audit_id uuid not null references public.stock_audits(id) on delete cascade,
  edited_by uuid references auth.users(id) on delete set null default auth.uid(),
  reason text not null check (length(btrim(reason)) >= 3),
  changes text not null,
  edited_at timestamptz not null default now()
);

create index if not exists stock_audits_account_created_idx
  on public.stock_audits (account_id, created_at desc);
create index if not exists stock_audit_items_audit_idx
  on public.stock_audit_items (audit_id);

alter table public.stock_movements drop constraint if exists stock_movements_audit_id_fkey;
alter table public.stock_movements
  add constraint stock_movements_audit_id_fkey foreign key (audit_id)
  references public.stock_audits(id) on delete restrict;

-- 8. Fichas técnicas: pratos (com tamanhos) e preparos -------------------

alter table public.recipes
  add column if not exists kind text not null default 'prato',
  add column if not exists category text,
  add column if not exists sizes text[] not null default array['Único']::text[],
  add column if not exists prices numeric(10, 2)[] not null default array[null]::numeric(10, 2)[],
  add column if not exists yield_qty numeric(12, 3),
  add column if not exists yield_unit text not null default 'g',
  add column if not exists shelf_life text,
  add column if not exists storage text,
  add column if not exists updated_by uuid references auth.users(id) on delete set null;

alter table public.recipes drop constraint if exists recipes_kind_check;
alter table public.recipes add constraint recipes_kind_check check (kind in ('prato', 'preparo'));
alter table public.recipes drop constraint if exists recipes_yield_unit_check;
alter table public.recipes add constraint recipes_yield_unit_check check (yield_unit in ('g', 'ml', 'un'));
alter table public.recipes drop constraint if exists recipes_sizes_check;
alter table public.recipes add constraint recipes_sizes_check check (
  cardinality(sizes) >= 1 and cardinality(prices) = cardinality(sizes)
);

alter table public.recipe_items alter column protein_id drop not null;
alter table public.recipe_items alter column quantity drop not null;
alter table public.recipe_items
  add column if not exists sub_recipe_id uuid references public.recipes(id) on delete restrict,
  add column if not exists unit text,
  add column if not exists quantities numeric(12, 3)[],
  add column if not exists correction_factor numeric(6, 3) not null default 1,
  add column if not exists position integer not null default 0;

update public.recipe_items ri
set unit = p.unit,
    quantities = array[ri.quantity]::numeric(12, 3)[]
from public.proteins p
where p.id = ri.protein_id
  and ri.quantities is null;

alter table public.recipe_items drop constraint if exists recipe_items_ingredient_check;
alter table public.recipe_items add constraint recipe_items_ingredient_check check (
  (protein_id is not null) <> (sub_recipe_id is not null)
);

-- 9. Equipe da cozinha (responsáveis de produção) ------------------------

alter table public.production_responsibles
  add column if not exists active boolean not null default true;

-- 10. Funções de permissão ----------------------------------------------

create or replace function public.current_user_can(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select ap.is_admin or p_permission = any(ap.permissions)
    from public.profiles pr
    join public.access_profiles ap on ap.id = pr.access_profile_id
    where pr.id = auth.uid()
      and pr.enabled = true
  ), false)
$$;

create or replace function public.current_user_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select ap.is_admin
    from public.profiles pr
    join public.access_profiles ap on ap.id = pr.access_profile_id
    where pr.id = auth.uid()
      and pr.enabled = true
  ), false)
$$;

create or replace function public.current_user_can_view_costs()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_user_can('custos')
$$;

create or replace function public.current_user_can_view_targets()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_user_can('custos')
$$;

-- Papel "legado" derivado do perfil, para as políticas que ainda usam role.
create or replace function public.role_for_access_profile(p_is_admin boolean, p_permissions text[])
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_is_admin then 'admin'
    when 'custos' = any(p_permissions) then 'gestor'
    when 'producao' = any(p_permissions) then 'operador'
    else 'viewer'
  end
$$;

-- 11. Funções auxiliares de estoque -------------------------------------

create or replace function public.item_balance(p_item_id uuid, p_location_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(quantity), 0)
  from public.stock_movements
  where protein_id = p_item_id
    and canceled_at is null
    and (p_location_id is null or location_id = p_location_id)
$$;

create or replace function public.assert_balance_ok(p_item_id uuid, p_location_id uuid, p_delta numeric)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  loc public.stock_locations%rowtype;
  item_name text;
  item_unit text;
  current_qty numeric;
begin
  select * into loc from public.stock_locations where id = p_location_id;
  if not found or not loc.opened then
    return;
  end if;

  current_qty := public.item_balance(p_item_id, p_location_id);
  if current_qty + p_delta < -0.0005 then
    select name, unit into item_name, item_unit from public.proteins where id = p_item_id;
    raise exception 'Sem saldo suficiente: % tem % % em %.',
      item_name, round(current_qty, 3), item_unit, loc.name
      using errcode = '22023';
  end if;
end;
$$;

create or replace function public.assert_location(p_location_id uuid, p_account_id uuid)
returns public.stock_locations
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  loc public.stock_locations%rowtype;
begin
  select * into loc
  from public.stock_locations
  where id = p_location_id
    and account_id = p_account_id;

  if not found then
    raise exception 'Estoque não encontrado.' using errcode = 'P0002';
  end if;

  if not loc.active then
    raise exception 'O estoque % está inativo.', loc.name using errcode = '22023';
  end if;

  return loc;
end;
$$;

create or replace function public.ensure_team_member(p_name text, p_account_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  existing text;
begin
  if length(clean_name) = 0 then
    raise exception 'Informe quem está produzindo.' using errcode = '22023';
  end if;

  select name into existing
  from public.production_responsibles
  where account_id = p_account_id
    and lower(btrim(name)) = lower(clean_name);

  if existing is null then
    insert into public.production_responsibles (account_id, name, created_by, active)
    values (p_account_id, clean_name, auth.uid(), true);
    return clean_name;
  end if;

  update public.production_responsibles
  set active = true
  where account_id = p_account_id
    and lower(btrim(name)) = lower(clean_name)
    and active = false;

  return existing;
end;
$$;

-- custo médio ponderado: saldo antes da entrada × custo atual + entrada × custo da entrada
create or replace function public.apply_average_cost(p_item_id uuid, p_quantity numeric, p_unit_cost numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_cost numeric;
  current_qty numeric;
begin
  if p_unit_cost is null or p_unit_cost <= 0 or p_quantity <= 0 then
    return;
  end if;

  select cost into current_cost from public.proteins where id = p_item_id for update;
  current_qty := public.item_balance(p_item_id, null);

  update public.proteins
  set cost = case
    when current_qty > 0 and current_cost is not null
      then (current_qty * current_cost + p_quantity * p_unit_cost) / (current_qty + p_quantity)
    else p_unit_cost
  end
  where id = p_item_id;
end;
$$;

-- preenche o estoque de movimentos inseridos sem estoque (compatibilidade)
create or replace function public.fill_movement_location()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.location_id is null then
    select coalesce(
      (select p.default_location_id from public.proteins p where p.id = new.protein_id),
      (select l.id from public.stock_locations l where l.account_id = new.account_id and l.active order by l.created_at limit 1)
    ) into new.location_id;
  end if;
  return new;
end;
$$;

drop trigger if exists fill_movement_location on public.stock_movements;
create trigger fill_movement_location
  before insert on public.stock_movements
  for each row execute function public.fill_movement_location();

-- 12. Lotes: proteção dos campos -----------------------------------------
-- Campos do lote só mudam pelas funções de produção (que marcam a sessão
-- como autorizada e checam a permissão "producao").

create or replace function public.protect_batch_immutable_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if row(
    new.id,
    new.recorded_at,
    new.created_by
  ) is distinct from row(
    old.id,
    old.recorded_at,
    old.created_by
  ) then
    raise exception 'Identificação, data e autor original do lote não podem ser alterados.';
  end if;

  if row(
    new.protein_id,
    new.gross_qty,
    new.net_qty,
    new.yield_pct,
    new.protein_cost_snapshot,
    new.real_cost_kg,
    new.shift,
    new.responsible,
    new.notes,
    new.subproduct_id,
    new.status,
    new.started_at,
    new.finished_at,
    new.source_location_id,
    new.dest_location_id,
    new.moves_stock
  ) is distinct from row(
    old.protein_id,
    old.gross_qty,
    old.net_qty,
    old.yield_pct,
    old.protein_cost_snapshot,
    old.real_cost_kg,
    old.shift,
    old.responsible,
    old.notes,
    old.subproduct_id,
    old.status,
    old.started_at,
    old.finished_at,
    old.source_location_id,
    old.dest_location_id,
    old.moves_stock
  ) and coalesce(pg_catalog.current_setting('app.batch_edit_authorized', true), '') <> 'true' then
    raise exception 'Lotes somente podem ser editados pela operação auditável.' using errcode = '42501';
  end if;

  if old.voided_at is not null and row(new.voided_at, new.voided_by, new.void_reason)
    is distinct from row(old.voided_at, old.voided_by, old.void_reason) then
    raise exception 'Uma anulação não pode ser alterada.';
  end if;

  new.updated_at = now();
  return new;
end;
$$;

-- 13. Produção ----------------------------------------------------------

create or replace function public.start_production(
  p_protein_id uuid,
  p_subproduct_id uuid,
  p_gross_qty numeric,
  p_shift text,
  p_responsible text,
  p_notes text,
  p_source_location_id uuid,
  p_dest_location_id uuid,
  p_net_qty numeric default null,
  p_started_at timestamptz default null,
  p_finished_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  insumo public.proteins%rowtype;
  sub public.proteins%rowtype;
  src public.stock_locations%rowtype;
  dst public.stock_locations%rowtype;
  who text;
  new_id uuid;
  done boolean := p_net_qty is not null;
  sub_cost numeric;
  move_id uuid;
begin
  if not public.current_user_can('producao') then
    raise exception 'Sem permissão para lançar produção.' using errcode = '42501';
  end if;
  if not public.account_has_access(acc) then
    raise exception 'A conta não tem acesso ativo.' using errcode = '42501';
  end if;

  select * into insumo from public.proteins
  where id = p_protein_id and account_id = acc and kind = 'insumo' and active;
  if not found then
    raise exception 'Insumo não encontrado ou inativo.' using errcode = 'P0002';
  end if;
  if insumo.cost is null then
    raise exception '% está sem custo definido. Cadastre o custo antes de produzir.', insumo.name using errcode = '22023';
  end if;

  select * into sub from public.proteins
  where id = p_subproduct_id and account_id = acc and kind = 'subproduto' and active;
  if not found then
    raise exception 'Escolha qual subproduto este lote vai gerar.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.subproduct_sources
    where subproduct_id = sub.id and insumo_id = insumo.id
  ) then
    raise exception '% não vem de %.', sub.name, insumo.name using errcode = '22023';
  end if;

  if p_gross_qty is null or p_gross_qty <= 0 then
    raise exception 'Informe o peso bruto.' using errcode = '22023';
  end if;
  if done and (p_net_qty <= 0 or p_net_qty > p_gross_qty) then
    raise exception 'Líquido precisa ser maior que zero e não pode passar do bruto.' using errcode = '22023';
  end if;
  if p_shift not in ('manha', 'tarde', 'noite') then
    raise exception 'Turno inválido.' using errcode = '22023';
  end if;
  if p_started_at is not null and p_finished_at is not null and p_finished_at < p_started_at then
    raise exception 'O fim está antes do início.' using errcode = '22023';
  end if;

  src := public.assert_location(p_source_location_id, acc);
  dst := public.assert_location(p_dest_location_id, acc);
  perform public.assert_balance_ok(insumo.id, src.id, -p_gross_qty);

  who := public.ensure_team_member(p_responsible, acc);

  insert into public.batches (
    account_id, protein_id, gross_qty, net_qty, shift, responsible, notes,
    subproduct_id, status, started_at, finished_at, source_location_id, dest_location_id,
    moves_stock, recorded_at
  ) values (
    acc, insumo.id, p_gross_qty, case when done then p_net_qty end, p_shift, who,
    nullif(btrim(coalesce(p_notes, '')), ''),
    sub.id, case when done then 'done' else 'open' end,
    case when done then p_started_at else coalesce(p_started_at, now()) end,
    case when done then p_finished_at end,
    src.id, dst.id, true,
    coalesce(p_started_at, now())
  )
  returning id into new_id;

  insert into public.stock_movements (account_id, protein_id, location_id, movement_type, quantity, unit_cost, note, batch_id, created_by)
  values (
    acc, insumo.id, src.id, 'producao', -p_gross_qty, insumo.cost,
    case when done then 'Virou ' || sub.name else 'Em produção: ' || sub.name end,
    new_id, auth.uid()
  );

  if done then
    sub_cost := insumo.cost * p_gross_qty / p_net_qty;
    perform public.apply_average_cost(sub.id, p_net_qty, sub_cost);
    insert into public.stock_movements (account_id, protein_id, location_id, movement_type, quantity, unit_cost, note, batch_id, created_by)
    values (
      acc, sub.id, dst.id, 'producao', p_net_qty, sub_cost,
      'De ' || insumo.name || ' · rend. ' || replace(to_char(p_net_qty / p_gross_qty * 100, 'FM990.0'), '.', ',') || '%',
      new_id, auth.uid()
    )
    returning id into move_id;
  end if;

  return new_id;
end;
$$;

create or replace function public.finish_production(
  p_batch_id uuid,
  p_subproduct_id uuid,
  p_gross_qty numeric,
  p_net_qty numeric,
  p_started_at timestamptz,
  p_finished_at timestamptz,
  p_notes text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  b public.batches%rowtype;
  insumo public.proteins%rowtype;
  sub public.proteins%rowtype;
  src_move public.stock_movements%rowtype;
  dst uuid;
  sub_cost numeric;
  next_yield numeric;
  changes text[] := array[]::text[];
  before_snapshot jsonb;
begin
  if not public.current_user_can('producao') then
    raise exception 'Sem permissão para finalizar produção.' using errcode = '42501';
  end if;

  select * into b from public.batches
  where id = p_batch_id and account_id = acc
  for update;
  if not found then
    raise exception 'Produção não encontrada.' using errcode = 'P0002';
  end if;
  if b.status <> 'open' or b.voided_at is not null then
    raise exception 'Esta produção não está em andamento.' using errcode = '22023';
  end if;

  if p_gross_qty is null or p_gross_qty <= 0 or p_net_qty is null or p_net_qty <= 0 then
    raise exception 'Informe bruto e líquido maiores que zero.' using errcode = '22023';
  end if;
  if p_net_qty > p_gross_qty then
    raise exception 'Líquido maior que o bruto. Confira a pesagem.' using errcode = '22023';
  end if;
  if p_started_at is null or p_finished_at is null then
    raise exception 'Informe início e fim.' using errcode = '22023';
  end if;
  if p_finished_at < p_started_at then
    raise exception 'O fim está antes do início.' using errcode = '22023';
  end if;
  if p_finished_at > now() + interval '1 minute' then
    raise exception 'O fim não pode ser no futuro.' using errcode = '22023';
  end if;

  select * into insumo from public.proteins where id = b.protein_id;
  select * into sub from public.proteins
  where id = coalesce(p_subproduct_id, b.subproduct_id) and account_id = acc and kind = 'subproduto';
  if not found then
    raise exception 'Subproduto não encontrado.' using errcode = 'P0002';
  end if;

  select * into src_move from public.stock_movements
  where batch_id = b.id and protein_id = b.protein_id and canceled_at is null
  order by created_at
  limit 1
  for update;

  if abs(p_gross_qty - b.gross_qty) > 0.0005 then
    changes := changes || format('bruto %s → %s', b.gross_qty, p_gross_qty);
    if src_move.id is not null then
      perform public.assert_balance_ok(insumo.id, src_move.location_id, b.gross_qty - p_gross_qty);
      update public.stock_movements set quantity = -p_gross_qty where id = src_move.id;
    end if;
  end if;
  if b.started_at is not null and abs(extract(epoch from (p_started_at - b.started_at))) > 60 then
    changes := changes || 'início corrigido'::text;
  end if;
  if abs(extract(epoch from (p_finished_at - now()))) > 120 then
    changes := changes || 'fim informado à mão'::text;
  end if;
  if sub.id is distinct from b.subproduct_id then
    changes := changes || 'subproduto trocado'::text;
  end if;

  if src_move.id is not null then
    update public.stock_movements set note = 'Virou ' || sub.name where id = src_move.id;
  end if;

  dst := coalesce(
    (select id from public.stock_locations where id = b.dest_location_id and active),
    (select id from public.stock_locations where id = sub.default_location_id and active),
    (select id from public.stock_locations where account_id = acc and active order by created_at limit 1)
  );

  next_yield := p_net_qty / p_gross_qty * 100;
  sub_cost := b.protein_cost_snapshot * p_gross_qty / p_net_qty;
  perform public.apply_average_cost(sub.id, p_net_qty, sub_cost);

  insert into public.stock_movements (account_id, protein_id, location_id, movement_type, quantity, unit_cost, note, batch_id, created_by)
  values (
    acc, sub.id, dst, 'producao', p_net_qty, sub_cost,
    'De ' || insumo.name || ' · rend. ' || replace(to_char(next_yield, 'FM990.0'), '.', ',') || '%',
    b.id, auth.uid()
  );

  before_snapshot := jsonb_build_object(
    'gross_qty', b.gross_qty, 'subproduct_id', b.subproduct_id,
    'started_at', b.started_at, 'notes', b.notes
  );

  perform pg_catalog.set_config('app.batch_edit_authorized', 'true', true);
  update public.batches
  set gross_qty = p_gross_qty,
      net_qty = p_net_qty,
      yield_pct = next_yield,
      real_cost_kg = b.protein_cost_snapshot / (next_yield / 100),
      subproduct_id = sub.id,
      started_at = p_started_at,
      finished_at = p_finished_at,
      notes = nullif(btrim(coalesce(p_notes, '')), ''),
      dest_location_id = dst,
      status = 'done'
  where id = b.id;
  perform pg_catalog.set_config('app.batch_edit_authorized', 'false', true);

  if cardinality(changes) > 0 then
    insert into public.batch_edit_logs (account_id, batch_id, edited_by, reason, changed_fields, before_data, after_data)
    values (
      acc, b.id, auth.uid(), 'Ao finalizar a produção', changes, before_snapshot,
      jsonb_build_object('gross_qty', p_gross_qty, 'subproduct_id', sub.id, 'started_at', p_started_at, 'finished_at', p_finished_at)
    );
  end if;
end;
$$;

drop function if exists public.void_batch(uuid, text);
create or replace function public.void_batch(p_batch_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  b public.batches%rowtype;
  m record;
begin
  if not public.current_user_can('producao') then
    raise exception 'Sem permissão para anular lotes.' using errcode = '42501';
  end if;

  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'Informe um motivo com pelo menos 3 caracteres.' using errcode = '22023';
  end if;

  select * into b from public.batches
  where id = p_batch_id
    and account_id = public.current_user_account_id()
  for update;

  if not found or b.voided_at is not null then
    raise exception 'Lote não encontrado ou já anulado.' using errcode = 'P0002';
  end if;

  for m in
    select * from public.stock_movements
    where batch_id = b.id and canceled_at is null
  loop
    perform public.assert_balance_ok(m.protein_id, m.location_id, -m.quantity);
  end loop;

  update public.stock_movements
  set canceled_at = now(), canceled_by = auth.uid(), cancel_reason = btrim(p_reason)
  where batch_id = b.id and canceled_at is null;

  update public.batches
  set
    voided_at = now(),
    voided_by = auth.uid(),
    void_reason = btrim(p_reason)
  where id = p_batch_id
    and voided_at is null
    and account_id = acc;
end;
$$;

drop function if exists public.edit_batch(uuid, uuid, numeric, numeric, text, text, text, text);
create or replace function public.edit_batch(
  p_batch_id uuid,
  p_protein_id uuid,
  p_subproduct_id uuid,
  p_gross_qty numeric,
  p_net_qty numeric,
  p_shift text,
  p_responsible text,
  p_notes text,
  p_started_at timestamptz,
  p_finished_at timestamptz,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  previous_batch public.batches%rowtype;
  next_cost numeric(10, 2);
  next_yield numeric(6, 3);
  next_real_cost numeric(10, 2);
  clean_responsible text;
  clean_notes text;
  clean_reason text;
  before_snapshot jsonb;
  after_snapshot jsonb;
  fields_changed text[];
  src_move public.stock_movements%rowtype;
  dst_move public.stock_movements%rowtype;
  old_sub uuid;
  new_sub public.proteins%rowtype;
begin
  if not public.current_user_can('producao') then
    raise exception 'Sem permissão para editar lotes.' using errcode = '42501';
  end if;

  clean_reason := btrim(coalesce(p_reason, ''));
  if length(clean_reason) < 3 then
    raise exception 'Informe uma justificativa com pelo menos 3 caracteres.' using errcode = '22023';
  end if;

  select *
  into previous_batch
  from public.batches
  where id = p_batch_id
    and account_id = public.current_user_account_id()
  for update;

  if not found then
    raise exception 'Lote não encontrado.' using errcode = 'P0002';
  end if;

  if previous_batch.voided_at is not null then
    raise exception 'Um lote anulado não pode ser editado.' using errcode = '22023';
  end if;
  if previous_batch.status = 'open' then
    raise exception 'Finalize a produção antes de corrigir.' using errcode = '22023';
  end if;

  if p_gross_qty is null or p_gross_qty <= 0
    or p_net_qty is null or p_net_qty <= 0 or p_net_qty > p_gross_qty then
    raise exception 'Confira a quantidade bruta e a quantidade líquida.' using errcode = '22023';
  end if;

  if p_shift not in ('manha', 'tarde', 'noite') then
    raise exception 'Turno inválido.' using errcode = '22023';
  end if;

  if p_started_at is not null and p_finished_at is not null and p_finished_at < p_started_at then
    raise exception 'O fim está antes do início.' using errcode = '22023';
  end if;

  clean_notes := nullif(btrim(coalesce(p_notes, '')), '');
  clean_responsible := btrim(coalesce(p_responsible, ''));
  if length(clean_responsible) = 0 then
    raise exception 'Informe o responsável.' using errcode = '22023';
  elsif lower(clean_responsible) = 'outro' then
    if clean_notes is null or length(clean_notes) < 3 then
      raise exception 'Informe o responsável nas observações.' using errcode = '22023';
    end if;
  elsif clean_responsible <> previous_batch.responsible then
    clean_responsible := public.ensure_team_member(clean_responsible, acc);
  end if;

  if previous_batch.moves_stock and p_protein_id is distinct from previous_batch.protein_id then
    raise exception 'Para trocar o insumo, cancele o lote e lance de novo.' using errcode = '22023';
  end if;

  if p_protein_id = previous_batch.protein_id then
    next_cost := previous_batch.protein_cost_snapshot;
  else
    select cost
    into next_cost
    from public.proteins
    where id = p_protein_id
      and active = true
      and account_id = previous_batch.account_id;

    if next_cost is null then
      raise exception 'Item não encontrado, inativo ou sem custo definido.' using errcode = '22023';
    end if;
  end if;

  if p_subproduct_id is not null then
    select * into new_sub from public.proteins
    where id = p_subproduct_id and account_id = acc and kind = 'subproduto';
    if not found then
      raise exception 'Subproduto não encontrado.' using errcode = 'P0002';
    end if;
  elsif previous_batch.moves_stock then
    raise exception 'Escolha o subproduto do lote.' using errcode = '22023';
  end if;

  next_yield := (p_net_qty / p_gross_qty) * 100;
  if next_yield <= 0 then
    raise exception 'O rendimento calculado é menor que a precisão permitida.' using errcode = '22023';
  end if;
  next_real_cost := next_cost / (next_yield / 100);

  before_snapshot := jsonb_build_object(
    'protein_id', previous_batch.protein_id,
    'subproduct_id', previous_batch.subproduct_id,
    'gross_qty', previous_batch.gross_qty,
    'net_qty', previous_batch.net_qty,
    'yield_pct', previous_batch.yield_pct,
    'protein_cost_snapshot', previous_batch.protein_cost_snapshot,
    'real_cost_kg', previous_batch.real_cost_kg,
    'shift', previous_batch.shift,
    'responsible', previous_batch.responsible,
    'notes', previous_batch.notes,
    'started_at', previous_batch.started_at,
    'finished_at', previous_batch.finished_at
  );
  after_snapshot := jsonb_build_object(
    'protein_id', p_protein_id,
    'subproduct_id', p_subproduct_id,
    'gross_qty', p_gross_qty,
    'net_qty', p_net_qty,
    'yield_pct', next_yield,
    'protein_cost_snapshot', next_cost,
    'real_cost_kg', next_real_cost,
    'shift', p_shift,
    'responsible', clean_responsible,
    'notes', clean_notes,
    'started_at', p_started_at,
    'finished_at', p_finished_at
  );

  select coalesce(array_agg(entry.key order by entry.key), array[]::text[])
  into fields_changed
  from jsonb_each(before_snapshot) as entry
  where entry.value is distinct from after_snapshot -> entry.key;

  if cardinality(fields_changed) = 0 then
    raise exception 'Nenhuma alteração foi informada.' using errcode = '22023';
  end if;

  -- lote que movimenta estoque: ajusta a baixa do insumo e a entrada do subproduto
  if previous_batch.moves_stock then
    select * into src_move from public.stock_movements
    where batch_id = previous_batch.id and protein_id = previous_batch.protein_id and canceled_at is null
    order by created_at limit 1 for update;
    select * into dst_move from public.stock_movements
    where batch_id = previous_batch.id and quantity > 0 and canceled_at is null
    order by created_at limit 1 for update;

    if src_move.id is not null and abs(src_move.quantity + p_gross_qty) > 0.0005 then
      perform public.assert_balance_ok(src_move.protein_id, src_move.location_id, -p_gross_qty - src_move.quantity);
      update public.stock_movements set quantity = -p_gross_qty where id = src_move.id;
    end if;
    if src_move.id is not null then
      update public.stock_movements set note = 'Virou ' || new_sub.name where id = src_move.id;
    end if;

    if dst_move.id is not null then
      old_sub := dst_move.protein_id;
      if old_sub = new_sub.id then
        perform public.assert_balance_ok(new_sub.id, dst_move.location_id, p_net_qty - dst_move.quantity);
      else
        perform public.assert_balance_ok(old_sub, dst_move.location_id, -dst_move.quantity);
      end if;
      update public.stock_movements
      set protein_id = new_sub.id,
          quantity = p_net_qty,
          unit_cost = next_cost * p_gross_qty / p_net_qty,
          note = 'De ' || (select name from public.proteins where id = previous_batch.protein_id)
            || ' · rend. ' || replace(to_char(next_yield, 'FM990.0'), '.', ',') || '%'
      where id = dst_move.id;
    end if;
  end if;

  perform pg_catalog.set_config('app.batch_edit_authorized', 'true', true);

  update public.batches
  set
    protein_id = p_protein_id,
    subproduct_id = p_subproduct_id,
    gross_qty = p_gross_qty,
    net_qty = p_net_qty,
    yield_pct = next_yield,
    protein_cost_snapshot = next_cost,
    real_cost_kg = next_real_cost,
    shift = p_shift,
    responsible = clean_responsible,
    notes = clean_notes,
    started_at = p_started_at,
    finished_at = p_finished_at
  where id = p_batch_id;

  perform pg_catalog.set_config('app.batch_edit_authorized', 'false', true);

  insert into public.batch_edit_logs (
    batch_id,
    edited_by,
    reason,
    changed_fields,
    before_data,
    after_data,
    account_id
  ) values (
    p_batch_id,
    auth.uid(),
    clean_reason,
    fields_changed,
    before_snapshot,
    after_snapshot,
    previous_batch.account_id
  );
end;
$$;

-- 14. Entradas, saídas e transferências ---------------------------------

create or replace function public.register_entry(p_supplier text, p_invoice text, p_lines jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  line jsonb;
  item public.proteins%rowtype;
  loc public.stock_locations%rowtype;
  qty numeric;
  cost numeric;
  note_text text;
  total integer := 0;
begin
  if not public.current_user_can('recebimento') then
    raise exception 'Sem permissão para lançar entradas.' using errcode = '42501';
  end if;
  if not public.account_has_access(acc) then
    raise exception 'A conta não tem acesso ativo.' using errcode = '42501';
  end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then
    raise exception 'Adicione pelo menos um insumo.' using errcode = '22023';
  end if;

  note_text := nullif(concat_ws(' · ',
    nullif(btrim(coalesce(p_supplier, '')), ''),
    case when nullif(btrim(coalesce(p_invoice, '')), '') is not null then 'NF ' || btrim(p_invoice) end
  ), '');

  for line in select * from jsonb_array_elements(p_lines) loop
    select * into item from public.proteins
    where id = (line ->> 'item_id')::uuid and account_id = acc and active and kind = 'insumo';
    if not found then
      raise exception 'Insumo não encontrado ou inativo.' using errcode = 'P0002';
    end if;
    qty := (line ->> 'quantity')::numeric;
    if qty is null or qty <= 0 then
      raise exception 'Toda linha precisa de quantidade maior que zero.' using errcode = '22023';
    end if;
    cost := nullif(line ->> 'unit_cost', '')::numeric;
    if cost is not null and cost < 0 then
      raise exception 'Custo não pode ser negativo.' using errcode = '22023';
    end if;
    loc := public.assert_location(coalesce((line ->> 'location_id')::uuid, item.default_location_id), acc);

    perform public.apply_average_cost(item.id, qty, cost);
    insert into public.stock_movements (account_id, protein_id, location_id, movement_type, quantity, unit_cost, note, supplier, invoice, created_by)
    values (
      acc, item.id, loc.id, 'entrada', qty, coalesce(cost, item.cost), note_text,
      nullif(btrim(coalesce(p_supplier, '')), ''), nullif(btrim(coalesce(p_invoice, '')), ''), auth.uid()
    );
    total := total + 1;
  end loop;

  return total;
end;
$$;

create or replace function public.register_exit(p_lines jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  line jsonb;
  item public.proteins%rowtype;
  loc public.stock_locations%rowtype;
  qty numeric;
  total integer := 0;
  seen text[] := array[]::text[];
  key text;
begin
  if not public.current_user_can('saida') then
    raise exception 'Sem permissão para lançar saídas.' using errcode = '42501';
  end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then
    raise exception 'Adicione pelo menos um item.' using errcode = '22023';
  end if;

  for line in select * from jsonb_array_elements(p_lines) loop
    select * into item from public.proteins
    where id = (line ->> 'item_id')::uuid and account_id = acc and active;
    if not found then
      raise exception 'Item não encontrado ou inativo.' using errcode = 'P0002';
    end if;
    if item.kind = 'insumo' and exists (select 1 from public.subproduct_sources s where s.insumo_id = item.id) then
      raise exception '% vira subproduto na produção: o que sai para o balcão é o subproduto.', item.name using errcode = '22023';
    end if;
    qty := (line ->> 'quantity')::numeric;
    if qty is null or qty <= 0 then
      raise exception 'Toda linha precisa de item e quantidade maior que zero.' using errcode = '22023';
    end if;
    loc := public.assert_location(coalesce((line ->> 'location_id')::uuid, item.default_location_id), acc);
    key := item.id::text || '|' || loc.id::text;
    if key = any(seen) then
      raise exception 'O mesmo item aparece em duas linhas. Junte as quantidades numa linha só.' using errcode = '22023';
    end if;
    seen := seen || key;

    perform public.assert_balance_ok(item.id, loc.id, -qty);
    insert into public.stock_movements (account_id, protein_id, location_id, movement_type, quantity, unit_cost, note, created_by)
    values (acc, item.id, loc.id, 'saida', -qty, item.cost, 'Para o balcão', auth.uid());
    total := total + 1;
  end loop;

  return total;
end;
$$;

create or replace function public.register_transfer(p_from_location_id uuid, p_to_location_id uuid, p_lines jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  line jsonb;
  item public.proteins%rowtype;
  src public.stock_locations%rowtype;
  dst public.stock_locations%rowtype;
  qty numeric;
  grp uuid;
  total integer := 0;
  seen uuid[] := array[]::uuid[];
begin
  if not public.current_user_can('transferencia') then
    raise exception 'Sem permissão para lançar transferências.' using errcode = '42501';
  end if;
  src := public.assert_location(p_from_location_id, acc);
  dst := public.assert_location(p_to_location_id, acc);
  if src.id = dst.id then
    raise exception 'Escolha estoques diferentes de origem e destino.' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then
    raise exception 'Adicione pelo menos um item.' using errcode = '22023';
  end if;

  for line in select * from jsonb_array_elements(p_lines) loop
    select * into item from public.proteins
    where id = (line ->> 'item_id')::uuid and account_id = acc and active;
    if not found then
      raise exception 'Item não encontrado ou inativo.' using errcode = 'P0002';
    end if;
    if item.id = any(seen) then
      raise exception 'O mesmo item aparece em duas linhas. Junte as quantidades numa linha só.' using errcode = '22023';
    end if;
    seen := seen || item.id;
    qty := (line ->> 'quantity')::numeric;
    if qty is null or qty <= 0 then
      raise exception 'Toda linha precisa de item e quantidade maior que zero.' using errcode = '22023';
    end if;
    perform public.assert_balance_ok(item.id, src.id, -qty);

    grp := gen_random_uuid();
    insert into public.stock_movements (account_id, protein_id, location_id, movement_type, quantity, unit_cost, note, transfer_group, created_by)
    values
      (acc, item.id, src.id, 'transferencia', -qty, item.cost, 'Para ' || dst.name, grp, auth.uid()),
      (acc, item.id, dst.id, 'transferencia', qty, item.cost, 'De ' || src.name, grp, auth.uid());
    total := total + 1;
  end loop;

  return total;
end;
$$;

create or replace function public.movement_permission(p_movement public.stock_movements)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_movement.movement_type
    when 'entrada' then 'recebimento'
    when 'saida' then 'saida'
    when 'transferencia' then 'transferencia'
    else 'auditoria'
  end
$$;

create or replace function public.edit_stock_movement(
  p_movement_id uuid,
  p_quantity numeric,
  p_unit_cost numeric,
  p_note text,
  p_location_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  m public.stock_movements%rowtype;
  pair public.stock_movements%rowtype;
  qty numeric;
  next_loc uuid;
  next_cost numeric;
  next_note text;
  changes text[] := array[]::text[];
begin
  select * into m from public.stock_movements
  where id = p_movement_id and account_id = acc
  for update;
  if not found then
    raise exception 'Lançamento não encontrado.' using errcode = 'P0002';
  end if;
  if m.canceled_at is not null then
    raise exception 'Lançamento cancelado não pode ser corrigido.' using errcode = '22023';
  end if;
  if m.movement_type = 'producao' or m.batch_id is not null then
    raise exception 'Movimentos da produção são corrigidos pelo lote.' using errcode = '22023';
  end if;
  if m.audit_id is not null then
    raise exception 'Ajustes de auditoria são corrigidos pela auditoria.' using errcode = '22023';
  end if;
  if not public.current_user_can(public.movement_permission(m)) then
    raise exception 'Sem permissão para corrigir este lançamento.' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'Informe o motivo da correção.' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity = 0 then
    raise exception 'A quantidade não pode ser zero. Para desfazer o lançamento, use Cancelar.' using errcode = '22023';
  end if;

  -- transferência: trabalha sempre na ponta de saída e espelha na de entrada
  if m.transfer_group is not null then
    if m.quantity > 0 then
      select * into pair from public.stock_movements where id = m.id;
      select * into m from public.stock_movements
      where transfer_group = pair.transfer_group and quantity < 0 and canceled_at is null for update;
    end if;
    select * into pair from public.stock_movements
    where transfer_group = m.transfer_group and id <> m.id and canceled_at is null for update;
  end if;

  qty := case
    when m.movement_type = 'entrada' then abs(p_quantity)
    when m.movement_type in ('saida', 'transferencia') then -abs(p_quantity)
    else p_quantity
  end;
  next_loc := case when m.transfer_group is null then coalesce(p_location_id, m.location_id) else m.location_id end;
  next_cost := case when m.movement_type = 'entrada' then coalesce(p_unit_cost, m.unit_cost) else m.unit_cost end;
  next_note := nullif(btrim(coalesce(p_note, '')), '');

  if abs(qty - m.quantity) > 0.0005 then changes := changes || format('quantidade %s → %s', m.quantity, qty); end if;
  if next_cost is distinct from m.unit_cost then changes := changes || format('custo %s → %s', m.unit_cost, next_cost); end if;
  if next_note is distinct from m.note then changes := changes || 'observação'::text; end if;
  if next_loc <> m.location_id then
    perform public.assert_location(next_loc, acc);
    changes := changes || format('estoque %s → %s',
      (select name from public.stock_locations where id = m.location_id),
      (select name from public.stock_locations where id = next_loc));
  end if;
  if cardinality(changes) = 0 then
    raise exception 'Nada foi alterado.' using errcode = '22023';
  end if;

  if next_loc <> m.location_id then
    perform public.assert_balance_ok(m.protein_id, m.location_id, -m.quantity);
    perform public.assert_balance_ok(m.protein_id, next_loc, qty);
  else
    perform public.assert_balance_ok(m.protein_id, m.location_id, qty - m.quantity);
  end if;
  if pair.id is not null then
    perform public.assert_balance_ok(pair.protein_id, pair.location_id, -qty - pair.quantity);
  end if;

  insert into public.stock_movement_logs (account_id, movement_id, edited_by, reason, changes, before_data, after_data)
  values (
    acc, m.id, auth.uid(), btrim(p_reason), array_to_string(changes, ', '),
    jsonb_build_object('quantity', m.quantity, 'unit_cost', m.unit_cost, 'note', m.note, 'location_id', m.location_id),
    jsonb_build_object('quantity', qty, 'unit_cost', next_cost, 'note', next_note, 'location_id', next_loc)
  );

  update public.stock_movements
  set quantity = qty, unit_cost = next_cost, note = next_note, location_id = next_loc
  where id = m.id;

  if pair.id is not null then
    insert into public.stock_movement_logs (account_id, movement_id, edited_by, reason, changes, before_data, after_data)
    values (
      acc, pair.id, auth.uid(), btrim(p_reason), array_to_string(changes, ', '),
      jsonb_build_object('quantity', pair.quantity), jsonb_build_object('quantity', -qty)
    );
    update public.stock_movements set quantity = -qty where id = pair.id;
  end if;
end;
$$;

create or replace function public.cancel_stock_movement(p_movement_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  m public.stock_movements%rowtype;
  r record;
begin
  select * into m from public.stock_movements
  where id = p_movement_id and account_id = acc
  for update;
  if not found then
    raise exception 'Lançamento não encontrado.' using errcode = 'P0002';
  end if;
  if m.canceled_at is not null then
    raise exception 'Este lançamento já foi cancelado.' using errcode = '22023';
  end if;
  if m.movement_type = 'producao' or m.batch_id is not null then
    raise exception 'Movimentos da produção são cancelados pelo lote.' using errcode = '22023';
  end if;
  if m.audit_id is not null then
    raise exception 'Ajustes de auditoria são cancelados pela auditoria.' using errcode = '22023';
  end if;
  if not public.current_user_can(public.movement_permission(m)) then
    raise exception 'Sem permissão para cancelar este lançamento.' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'Informe o motivo.' using errcode = '22023';
  end if;

  for r in
    select * from public.stock_movements
    where canceled_at is null
      and (id = m.id or (m.transfer_group is not null and transfer_group = m.transfer_group))
  loop
    perform public.assert_balance_ok(r.protein_id, r.location_id, -r.quantity);
  end loop;

  update public.stock_movements
  set canceled_at = now(), canceled_by = auth.uid(), cancel_reason = btrim(p_reason)
  where canceled_at is null
    and (id = m.id or (m.transfer_group is not null and transfer_group = m.transfer_group));
end;
$$;

-- 15. Auditoria ---------------------------------------------------------
-- p_groups: [{ "location_id": uuid, "items": [{ "item_id": uuid, "counted": number }] }]

create or replace function public.register_audit(p_filter text, p_groups jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  grp jsonb;
  line jsonb;
  loc public.stock_locations%rowtype;
  item public.proteins%rowtype;
  audit_id uuid;
  opening boolean;
  sys_qty numeric;
  counted numeric;
  diff numeric;
  total integer := 0;
  missing text;
begin
  if not public.current_user_can('auditoria') then
    raise exception 'Sem permissão para registrar auditoria.' using errcode = '42501';
  end if;
  if p_groups is null or jsonb_array_length(p_groups) = 0 then
    raise exception 'Lance pelo menos um item contado.' using errcode = '22023';
  end if;

  for grp in select * from jsonb_array_elements(p_groups) loop
    loc := public.assert_location((grp ->> 'location_id')::uuid, acc);
    if jsonb_array_length(coalesce(grp -> 'items', '[]'::jsonb)) = 0 then
      continue;
    end if;
    opening := not loc.opened;

    if opening then
      select string_agg(p.name, ', ' order by p.name) into missing
      from public.proteins p
      where p.account_id = acc and p.active and p.stock_controlled
        and (p.default_location_id = loc.id or abs(public.item_balance(p.id, loc.id)) > 0.0005)
        and not exists (
          select 1 from jsonb_array_elements(grp -> 'items') i
          where (i ->> 'item_id')::uuid = p.id
        );
      if missing is not null then
        raise exception 'Na abertura de % todo item precisa de contagem (use 0 para o que não tem). Faltam: %.', loc.name, missing
          using errcode = '22023';
      end if;
    end if;

    insert into public.stock_audits (account_id, location_id, filter_label, is_opening, created_by)
    values (acc, loc.id, case when opening then 'Estoque inteiro' else coalesce(p_filter, '') end, opening, auth.uid())
    returning id into audit_id;

    for line in select * from jsonb_array_elements(grp -> 'items') loop
      select * into item from public.proteins
      where id = (line ->> 'item_id')::uuid and account_id = acc;
      if not found then
        raise exception 'Item não encontrado.' using errcode = 'P0002';
      end if;
      counted := (line ->> 'counted')::numeric;
      if counted is null or counted < 0 then
        raise exception 'As quantidades contadas não podem ser negativas.' using errcode = '22023';
      end if;
      sys_qty := public.item_balance(item.id, loc.id);
      diff := round(counted - sys_qty, 3);

      insert into public.stock_audit_items (account_id, audit_id, item_id, system_qty, counted_qty, unit_cost)
      values (acc, audit_id, item.id, sys_qty, counted, item.cost);

      if abs(diff) > 0.0005 then
        insert into public.stock_movements (account_id, protein_id, location_id, movement_type, quantity, unit_cost, note, audit_id, created_by)
        values (
          acc, item.id, loc.id, case when opening then 'saldo_inicial' else 'ajuste' end, diff, item.cost,
          format('Auditoria · contado %s · sistema %s', counted, round(sys_qty, 3)), audit_id, auth.uid()
        );
      end if;
    end loop;

    if opening then
      update public.stock_locations set opened = true where id = loc.id;
    end if;
    total := total + 1;
  end loop;

  if total = 0 then
    raise exception 'Lance pelo menos um item contado.' using errcode = '22023';
  end if;

  return total;
end;
$$;

-- p_items: [{ "item_id": uuid, "counted": number }]
create or replace function public.correct_audit(p_audit_id uuid, p_items jsonb, p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  a public.stock_audits%rowtype;
  line jsonb;
  ai public.stock_audit_items%rowtype;
  m public.stock_movements%rowtype;
  counted numeric;
  q1 numeric;
  changed integer := 0;
  descr text[] := array[]::text[];
begin
  if not public.current_user_can('auditoria') then
    raise exception 'Sem permissão para corrigir auditoria.' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'Informe o motivo.' using errcode = '22023';
  end if;

  select * into a from public.stock_audits where id = p_audit_id and account_id = acc for update;
  if not found then
    raise exception 'Auditoria não encontrada.' using errcode = 'P0002';
  end if;
  if a.canceled_at is not null then
    raise exception 'Auditoria cancelada não pode ser corrigida.' using errcode = '22023';
  end if;

  for line in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    select * into ai from public.stock_audit_items
    where audit_id = a.id and item_id = (line ->> 'item_id')::uuid
    for update;
    if not found then
      continue;
    end if;
    counted := (line ->> 'counted')::numeric;
    if counted is null or counted < 0 then
      raise exception 'Todo item precisa de um contado (0 ou mais).' using errcode = '22023';
    end if;
    if abs(counted - ai.counted_qty) < 0.0005 then
      continue;
    end if;

    q1 := round(counted - ai.system_qty, 3);
    select * into m from public.stock_movements
    where audit_id = a.id and protein_id = ai.item_id and canceled_at is null
    for update;

    if m.id is not null then
      if abs(q1) < 0.0005 then
        perform public.assert_balance_ok(m.protein_id, m.location_id, -m.quantity);
        update public.stock_movements
        set canceled_at = now(), canceled_by = auth.uid(), cancel_reason = btrim(p_reason)
        where id = m.id;
      else
        perform public.assert_balance_ok(m.protein_id, m.location_id, q1 - m.quantity);
        insert into public.stock_movement_logs (account_id, movement_id, edited_by, reason, changes, before_data, after_data)
        values (acc, m.id, auth.uid(), btrim(p_reason), format('quantidade %s → %s (correção da auditoria)', m.quantity, q1),
          jsonb_build_object('quantity', m.quantity), jsonb_build_object('quantity', q1));
        update public.stock_movements
        set quantity = q1, note = format('Auditoria · contado %s · sistema %s', counted, round(ai.system_qty, 3))
        where id = m.id;
      end if;
    elsif abs(q1) > 0.0005 then
      perform public.assert_balance_ok(ai.item_id, a.location_id, q1);
      insert into public.stock_movements (account_id, protein_id, location_id, movement_type, quantity, unit_cost, note, audit_id, created_by)
      values (acc, ai.item_id, a.location_id, case when a.is_opening then 'saldo_inicial' else 'ajuste' end, q1, ai.unit_cost,
        format('Auditoria · contado %s · sistema %s · correção', counted, round(ai.system_qty, 3)), a.id, auth.uid());
    end if;

    descr := descr || format('%s: contado %s → %s', (select name from public.proteins where id = ai.item_id), ai.counted_qty, counted);
    update public.stock_audit_items set counted_qty = counted where id = ai.id;
    changed := changed + 1;
  end loop;

  if changed = 0 then
    raise exception 'Nada foi alterado.' using errcode = '22023';
  end if;

  insert into public.stock_audit_logs (account_id, audit_id, edited_by, reason, changes)
  values (acc, a.id, auth.uid(), btrim(p_reason), array_to_string(descr, '; '));

  return changed;
end;
$$;

create or replace function public.cancel_audit(p_audit_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  a public.stock_audits%rowtype;
  m record;
begin
  if not public.current_user_can('auditoria') then
    raise exception 'Sem permissão para cancelar auditoria.' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'Informe o motivo.' using errcode = '22023';
  end if;

  select * into a from public.stock_audits where id = p_audit_id and account_id = acc for update;
  if not found then
    raise exception 'Auditoria não encontrada.' using errcode = 'P0002';
  end if;
  if a.canceled_at is not null then
    raise exception 'Esta auditoria já foi cancelada.' using errcode = '22023';
  end if;

  for m in select * from public.stock_movements where audit_id = a.id and canceled_at is null loop
    perform public.assert_balance_ok(m.protein_id, m.location_id, -m.quantity);
  end loop;

  update public.stock_movements
  set canceled_at = now(), canceled_by = auth.uid(), cancel_reason = btrim(p_reason)
  where audit_id = a.id and canceled_at is null;

  update public.stock_audits
  set canceled_at = now(), canceled_by = auth.uid(), cancel_reason = btrim(p_reason)
  where id = a.id;

  if a.is_opening and not exists (
    select 1 from public.stock_audits
    where location_id = a.location_id and canceled_at is null and id <> a.id
  ) then
    update public.stock_locations set opened = false where id = a.location_id;
  end if;
end;
$$;

-- 16. Estoques: proteção ao inativar/excluir -----------------------------

create or replace function public.guard_stock_location()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  holders text;
begin
  if tg_op = 'DELETE' then
    if not exists (
      select 1 from public.stock_locations
      where account_id = old.account_id and id <> old.id and active
    ) then
      raise exception 'O sistema precisa de pelo menos um estoque ativo.' using errcode = '22023';
    end if;
    return old;
  end if;

  if old.active and not new.active then
    if not exists (
      select 1 from public.stock_locations
      where account_id = new.account_id and id <> new.id and active
    ) then
      raise exception 'O sistema precisa de pelo menos um estoque ativo.' using errcode = '22023';
    end if;

    select string_agg(p.name, ', ' order by p.name) into holders
    from public.proteins p
    where p.account_id = new.account_id
      and abs(public.item_balance(p.id, new.id)) > 0.0005;
    if holders is not null then
      raise exception 'Ainda há saldo em %: %. Transfira ou zere com uma auditoria antes de inativar.', new.name, holders
        using errcode = '22023';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_stock_location on public.stock_locations;
create trigger guard_stock_location
  before update or delete on public.stock_locations
  for each row execute function public.guard_stock_location();

-- estoque criado depois da abertura começa vazio e já "aberto";
-- antes da abertura, entra na auditoria de abertura como os demais
create or replace function public.set_new_location_opened()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.opened := coalesce((
    select bool_and(l.opened)
    from public.stock_locations l
    where l.account_id = new.account_id
      and l.active
  ), false);
  return new;
end;
$$;

drop trigger if exists set_new_location_opened on public.stock_locations;
create trigger set_new_location_opened
  before insert on public.stock_locations
  for each row execute function public.set_new_location_opened();

revoke all on function public.set_new_location_opened() from public, anon, authenticated;

create or replace function public.delete_stock_location(p_location_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  fallback uuid;
begin
  if not public.current_user_can('locais') then
    raise exception 'Sem permissão para excluir estoques.' using errcode = '42501';
  end if;
  if exists (select 1 from public.stock_movements where location_id = p_location_id)
    or exists (select 1 from public.stock_audits where location_id = p_location_id)
    or exists (select 1 from public.batches where source_location_id = p_location_id or dest_location_id = p_location_id) then
    raise exception 'Este estoque já teve lançamentos ou auditorias. Para tirar de uso, desative-o.' using errcode = '22023';
  end if;

  select id into fallback from public.stock_locations
  where account_id = acc and id <> p_location_id and active
  order by created_at limit 1;

  update public.proteins set default_location_id = fallback
  where account_id = acc and default_location_id = p_location_id;

  delete from public.stock_locations where id = p_location_id and account_id = acc;
  if not found then
    raise exception 'Estoque não encontrado.' using errcode = 'P0002';
  end if;
end;
$$;

-- 17. Itens: proteção ao inativar ---------------------------------------

create or replace function public.guard_item_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  bal numeric;
begin
  if old.active and not new.active then
    bal := public.item_balance(new.id, null);
    if abs(bal) > 0.0005 and exists (
      select 1 from public.stock_locations where account_id = new.account_id and opened
    ) then
      raise exception '% ainda tem % % em estoque. Zere o saldo com saída ou auditoria antes de inativar.',
        new.name, round(bal, 3), new.unit using errcode = '22023';
    end if;
  end if;
  if new.kind is distinct from old.kind then
    raise exception 'Não dá para transformar insumo em subproduto (ou o contrário).' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_item_update on public.proteins;
create trigger guard_item_update
  before update on public.proteins
  for each row execute function public.guard_item_update();

-- 18. Fichas técnicas ---------------------------------------------------
-- p_recipe: { id?, kind, name, category, sizes[], prices[], yield_qty, yield_unit,
--   shelf_life, storage, notes, items: [{ protein_id | sub_recipe_id, unit, correction_factor, quantities[] }] }

create or replace function public.save_recipe(p_recipe jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  rid uuid := nullif(p_recipe ->> 'id', '')::uuid;
  rkind text := coalesce(p_recipe ->> 'kind', 'prato');
  rname text := btrim(coalesce(p_recipe ->> 'name', ''));
  rsizes text[];
  rprices numeric(10, 2)[];
  line jsonb;
  pos integer := 0;
  qtys numeric(12, 3)[];
  ingredient_count integer;
begin
  if not public.current_user_can('fichas') then
    raise exception 'Sem permissão para editar fichas técnicas.' using errcode = '42501';
  end if;
  if not public.account_has_access(acc) then
    raise exception 'A conta não tem acesso ativo.' using errcode = '42501';
  end if;
  if rkind not in ('prato', 'preparo') then
    raise exception 'Tipo de ficha inválido.' using errcode = '22023';
  end if;
  if length(rname) = 0 then
    raise exception 'Dê um nome à ficha.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.recipes
    where account_id = acc and kind = rkind and lower(btrim(name)) = lower(rname)
      and (rid is null or id <> rid)
  ) then
    raise exception 'Já existe % com esse nome.', case when rkind = 'prato' then 'um prato' else 'um preparo' end
      using errcode = '22023';
  end if;

  select coalesce(array_agg(btrim(v) order by ord), array['Único']::text[])
  into rsizes
  from jsonb_array_elements_text(coalesce(p_recipe -> 'sizes', '["Único"]'::jsonb)) with ordinality as t(v, ord);
  if rkind = 'preparo' then
    rsizes := array['Único']::text[];
  end if;

  select coalesce(array_agg(nullif(v, 'null')::numeric order by ord), array[]::numeric[])
  into rprices
  from jsonb_array_elements_text(coalesce(p_recipe -> 'prices', '[]'::jsonb)) with ordinality as t(v, ord);
  while cardinality(rprices) < cardinality(rsizes) loop
    rprices := rprices || null::numeric;
  end loop;
  rprices := rprices[1:cardinality(rsizes)];
  if rkind = 'preparo' then
    rprices := array[null]::numeric(10, 2)[];
  end if;

  if rkind = 'preparo' and coalesce(nullif(p_recipe ->> 'yield_qty', '')::numeric, 0) <= 0 then
    raise exception 'Informe quanto o preparo rende.' using errcode = '22023';
  end if;

  ingredient_count := jsonb_array_length(coalesce(p_recipe -> 'items', '[]'::jsonb));
  if ingredient_count = 0 then
    raise exception 'Adicione pelo menos um ingrediente.' using errcode = '22023';
  end if;

  if rid is not null then
    if not exists (select 1 from public.recipes where id = rid and account_id = acc) then
      raise exception 'Ficha não encontrada.' using errcode = 'P0002';
    end if;
    if rkind = 'prato' and exists (select 1 from public.recipe_items where sub_recipe_id = rid) then
      raise exception 'Este preparo é usado em outras fichas e não pode virar prato.' using errcode = '22023';
    end if;
    update public.recipes
    set kind = rkind, name = rname, category = nullif(btrim(coalesce(p_recipe ->> 'category', '')), ''),
        sizes = rsizes, prices = rprices,
        yield_qty = case when rkind = 'preparo' then nullif(p_recipe ->> 'yield_qty', '')::numeric end,
        yield_unit = coalesce(nullif(p_recipe ->> 'yield_unit', ''), 'g'),
        shelf_life = nullif(btrim(coalesce(p_recipe ->> 'shelf_life', '')), ''),
        storage = nullif(btrim(coalesce(p_recipe ->> 'storage', '')), ''),
        notes = nullif(btrim(coalesce(p_recipe ->> 'notes', '')), ''),
        updated_by = auth.uid()
    where id = rid;
    delete from public.recipe_items where recipe_id = rid;
  else
    insert into public.recipes (account_id, kind, name, category, sizes, prices, yield_qty, yield_unit, shelf_life, storage, notes, target_markup, created_by, updated_by)
    values (
      acc, rkind, rname, nullif(btrim(coalesce(p_recipe ->> 'category', '')), ''), rsizes, rprices,
      case when rkind = 'preparo' then nullif(p_recipe ->> 'yield_qty', '')::numeric end,
      coalesce(nullif(p_recipe ->> 'yield_unit', ''), 'g'),
      nullif(btrim(coalesce(p_recipe ->> 'shelf_life', '')), ''),
      nullif(btrim(coalesce(p_recipe ->> 'storage', '')), ''),
      nullif(btrim(coalesce(p_recipe ->> 'notes', '')), ''),
      3, auth.uid(), auth.uid()
    )
    returning id into rid;
  end if;

  for line in select * from jsonb_array_elements(p_recipe -> 'items') loop
    select coalesce(array_agg(nullif(v, 'null')::numeric order by ord), array[]::numeric[])
    into qtys
    from jsonb_array_elements_text(coalesce(line -> 'quantities', '[]'::jsonb)) with ordinality as t(v, ord);
    while cardinality(qtys) < cardinality(rsizes) loop
      qtys := qtys || null::numeric;
    end loop;
    qtys := qtys[1:cardinality(rsizes)];
    if not exists (select 1 from unnest(qtys) q where q > 0) then
      raise exception 'Todo ingrediente precisa de quantidade maior que zero em pelo menos um tamanho.' using errcode = '22023';
    end if;
    if nullif(line ->> 'sub_recipe_id', '') is not null and not exists (
      select 1 from public.recipes where id = (line ->> 'sub_recipe_id')::uuid and account_id = acc and kind = 'preparo'
    ) then
      raise exception 'Preparo não encontrado.' using errcode = 'P0002';
    end if;
    if nullif(line ->> 'protein_id', '') is not null and not exists (
      select 1 from public.proteins where id = (line ->> 'protein_id')::uuid and account_id = acc
    ) then
      raise exception 'Ingrediente não encontrado.' using errcode = 'P0002';
    end if;

    pos := pos + 1;
    insert into public.recipe_items (account_id, recipe_id, protein_id, sub_recipe_id, unit, quantities, quantity, correction_factor, position)
    values (
      acc, rid,
      nullif(line ->> 'protein_id', '')::uuid,
      nullif(line ->> 'sub_recipe_id', '')::uuid,
      coalesce(nullif(line ->> 'unit', ''), 'g'),
      qtys,
      (select q from unnest(qtys) q where q > 0 limit 1),
      greatest(coalesce(nullif(line ->> 'correction_factor', '')::numeric, 1), 1),
      pos
    );
  end loop;

  -- não deixa um preparo usar a si mesmo, direta ou indiretamente
  if exists (
    with recursive chain(id) as (
      select sub_recipe_id from public.recipe_items where recipe_id = rid and sub_recipe_id is not null
      union
      select ri.sub_recipe_id from public.recipe_items ri join chain c on ri.recipe_id = c.id
      where ri.sub_recipe_id is not null
    )
    select 1 from chain where id = rid
  ) then
    raise exception 'Um preparo da lista usa esta ficha. Isso cria uma conta circular.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.recipe_items
    where recipe_id = rid
    group by coalesce(protein_id, sub_recipe_id)
    having count(*) > 1
  ) then
    raise exception 'O mesmo ingrediente aparece em duas linhas. Junte numa linha só.' using errcode = '22023';
  end if;

  return rid;
end;
$$;

-- 19. Equipe, usuários e perfis -----------------------------------------

create or replace function public.save_team_member(p_id uuid, p_name text, p_active boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  clean_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  prev public.production_responsibles%rowtype;
  new_id uuid;
begin
  if not (public.current_user_can('usuarios') or (p_id is null and public.current_user_can('producao'))) then
    raise exception 'Sem permissão para mexer na equipe.' using errcode = '42501';
  end if;
  if length(clean_name) = 0 then
    raise exception 'Informe o nome.' using errcode = '22023';
  end if;
  if lower(clean_name) = 'outro' then
    raise exception 'Use um nome específico.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.production_responsibles
    where account_id = acc and lower(btrim(name)) = lower(clean_name) and (p_id is null or id <> p_id)
  ) then
    raise exception 'Já existe alguém com esse nome.' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.production_responsibles (account_id, name, active, created_by)
    values (acc, clean_name, coalesce(p_active, true), auth.uid())
    returning id into new_id;
    return new_id;
  end if;

  select * into prev from public.production_responsibles where id = p_id and account_id = acc for update;
  if not found then
    raise exception 'Pessoa não encontrada.' using errcode = 'P0002';
  end if;

  if prev.name <> clean_name then
    perform pg_catalog.set_config('app.batch_edit_authorized', 'true', true);
    update public.batches set responsible = clean_name
    where account_id = acc and responsible = prev.name;
    perform pg_catalog.set_config('app.batch_edit_authorized', 'false', true);
  end if;

  update public.production_responsibles
  set name = clean_name, active = coalesce(p_active, active)
  where id = p_id;

  return p_id;
end;
$$;

create or replace function public.delete_team_member(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  member public.production_responsibles%rowtype;
begin
  if not public.current_user_can('usuarios') then
    raise exception 'Sem permissão para mexer na equipe.' using errcode = '42501';
  end if;
  select * into member from public.production_responsibles where id = p_id and account_id = acc;
  if not found then
    raise exception 'Pessoa não encontrada.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.batches where account_id = acc and responsible = member.name) then
    raise exception '% tem produções registradas: o nome precisa continuar no histórico. Desative em vez de excluir.', member.name
      using errcode = '22023';
  end if;
  delete from public.production_responsibles where id = p_id;
end;
$$;

create or replace function public.save_access_profile(p_id uuid, p_name text, p_permissions text[], p_copy_from uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  clean_name text := btrim(coalesce(p_name, ''));
  prof public.access_profiles%rowtype;
  perms text[];
  new_id uuid;
begin
  if not public.current_user_is_admin() then
    raise exception 'Só administradores mexem em perfis.' using errcode = '42501';
  end if;
  if length(clean_name) = 0 then
    raise exception 'Dê um nome ao perfil.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.access_profiles
    where account_id = acc and lower(btrim(name)) = lower(clean_name) and (p_id is null or id <> p_id)
  ) then
    raise exception 'Já existe um perfil com esse nome.' using errcode = '22023';
  end if;

  if p_id is null then
    if p_copy_from is not null then
      select permissions into perms from public.access_profiles where id = p_copy_from and account_id = acc and not is_admin;
    end if;
    perms := coalesce(p_permissions, perms, array['inicio']::text[]);
    perms := array(select distinct unnest(perms || array['inicio']::text[]) except select 'usuarios');
    insert into public.access_profiles (account_id, name, permissions)
    values (acc, clean_name, perms)
    returning id into new_id;
    return new_id;
  end if;

  select * into prof from public.access_profiles where id = p_id and account_id = acc for update;
  if not found then
    raise exception 'Perfil não encontrado.' using errcode = 'P0002';
  end if;

  if prof.is_admin then
    update public.access_profiles set name = clean_name where id = p_id;
    return p_id;
  end if;

  perms := coalesce(p_permissions, prof.permissions);
  -- Início é de todos; Usuários é só do Administrador
  perms := array(select distinct unnest(perms || array['inicio']::text[]) except select 'usuarios');

  update public.access_profiles set name = clean_name, permissions = perms where id = p_id;
  update public.profiles
  set role = public.role_for_access_profile(false, perms)
  where access_profile_id = p_id;

  return p_id;
end;
$$;

create or replace function public.delete_access_profile(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  prof public.access_profiles%rowtype;
  users_text text;
begin
  if not public.current_user_is_admin() then
    raise exception 'Só administradores mexem em perfis.' using errcode = '42501';
  end if;
  select * into prof from public.access_profiles where id = p_id and account_id = acc;
  if not found then
    raise exception 'Perfil não encontrado.' using errcode = 'P0002';
  end if;
  if prof.is_admin then
    raise exception 'O perfil Administrador não pode ser excluído.' using errcode = '22023';
  end if;
  select string_agg(coalesce(nullif(btrim(full_name), ''), email), ', ') into users_text
  from public.profiles where access_profile_id = p_id;
  if users_text is not null then
    raise exception 'Perfil usado por: %. Mude o perfil dessas pessoas antes.', users_text using errcode = '22023';
  end if;
  delete from public.access_profiles where id = p_id;
end;
$$;

create or replace function public.set_user_access_profile(p_user_id uuid, p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc uuid := public.current_user_account_id();
  prof public.access_profiles%rowtype;
begin
  if not public.current_user_is_admin() then
    raise exception 'Somente administradores podem alterar perfis de usuários.' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'O administrador não pode alterar o próprio perfil.' using errcode = '22023';
  end if;
  select * into prof from public.access_profiles where id = p_profile_id and account_id = acc;
  if not found then
    raise exception 'Perfil não encontrado.' using errcode = 'P0002';
  end if;

  update public.profiles
  set access_profile_id = prof.id,
      role = public.role_for_access_profile(prof.is_admin, prof.permissions)
  where id = p_user_id
    and account_id = acc;

  if not found then
    raise exception 'Usuário não encontrado.' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.set_user_name(p_user_id uuid, p_full_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (public.current_user_is_admin() or p_user_id = auth.uid()) then
    raise exception 'Sem permissão para alterar este usuário.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_full_name, ''))) = 0 then
    raise exception 'Informe o nome.' using errcode = '22023';
  end if;
  update public.profiles
  set full_name = btrim(p_full_name)
  where id = p_user_id
    and account_id = public.current_user_account_id();
  if not found then
    raise exception 'Usuário não encontrado.' using errcode = 'P0002';
  end if;
end;
$$;

-- Mantém o perfil em sincronia quando o papel antigo é alterado.
create or replace function public.set_user_role(p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.current_user_is_admin() then
    raise exception 'Somente administradores podem alterar níveis.' using errcode = '42501';
  end if;

  if p_user_id = auth.uid() then
    raise exception 'O administrador não pode alterar o próprio nível.' using errcode = '22023';
  end if;

  if p_role not in ('admin', 'gestor', 'operador', 'viewer') then
    raise exception 'Nível inválido.' using errcode = '22023';
  end if;

  update public.profiles
  set role = p_role,
      access_profile_id = coalesce(
        (select ap.id from public.access_profiles ap
         where ap.account_id = public.current_user_account_id() and ap.system_role = p_role
         limit 1),
        access_profile_id
      )
  where id = p_user_id
    and account_id = public.current_user_account_id();

  if not found then
    raise exception 'Usuário não encontrado.' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.set_user_enabled(p_user_id uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.current_user_is_admin() then
    raise exception 'Somente administradores podem habilitar usuários.' using errcode = '42501';
  end if;

  if p_user_id = auth.uid() and p_enabled = false then
    raise exception 'O administrador não pode bloquear o próprio acesso.' using errcode = '22023';
  end if;

  update public.profiles
  set enabled = p_enabled
  where id = p_user_id
    and account_id = public.current_user_account_id();

  if not found then
    raise exception 'Usuário não encontrado.' using errcode = 'P0002';
  end if;
end;
$$;

-- 20. Novo usuário: perfis e estoque padrão ------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta_account_id uuid;
  meta_role text;
  meta_profile_id uuid;
  chosen public.access_profiles%rowtype;
  new_account_id uuid;
  business_name text;
begin
  meta_account_id := nullif(new.raw_user_meta_data ->> 'account_id', '')::uuid;

  if meta_account_id is not null then
    meta_role := coalesce(new.raw_user_meta_data ->> 'role', 'operador');
    meta_profile_id := nullif(new.raw_user_meta_data ->> 'access_profile_id', '')::uuid;
    perform public.seed_account_defaults(meta_account_id);

    select * into chosen from public.access_profiles
    where account_id = meta_account_id
      and (id = meta_profile_id or (meta_profile_id is null and system_role = meta_role))
    limit 1;

    if chosen.id is not null then
      meta_role := public.role_for_access_profile(chosen.is_admin, chosen.permissions);
    end if;

    insert into public.profiles (id, email, full_name, role, enabled, account_id, access_profile_id)
    values (
      new.id,
      coalesce(new.email, ''),
      new.raw_user_meta_data ->> 'full_name',
      meta_role,
      true,
      meta_account_id,
      chosen.id
    )
    on conflict (id) do nothing;
  else
    business_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'business_name', '')), '');

    insert into public.accounts (name, slug, trial_ends_at)
    values (
      coalesce(business_name, 'Minha cozinha'),
      'acc-' || replace(new.id::text, '-', ''),
      now() + interval '7 days'
    )
    returning id into new_account_id;

    perform public.seed_account_defaults(new_account_id);

    insert into public.profiles (id, email, full_name, role, enabled, account_id, access_profile_id)
    values (
      new.id,
      coalesce(new.email, ''),
      new.raw_user_meta_data ->> 'full_name',
      'admin',
      true,
      new_account_id,
      (select id from public.access_profiles where account_id = new_account_id and is_admin limit 1)
    )
    on conflict (id) do nothing;
  end if;

  return new;
end;
$$;

-- 21. RLS ---------------------------------------------------------------

-- tipo do item, só se ele for da conta de quem pergunta (usado nas políticas)
create or replace function public.item_kind(p_item_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select kind from public.proteins
  where id = p_item_id
    and account_id = public.current_user_account_id()
$$;

revoke all on function public.item_kind(uuid) from public, anon;
grant execute on function public.item_kind(uuid) to authenticated;


alter table public.access_profiles enable row level security;
alter table public.stock_locations enable row level security;
alter table public.subproduct_sources enable row level security;
alter table public.stock_movement_logs enable row level security;
alter table public.stock_audits enable row level security;
alter table public.stock_audit_items enable row level security;
alter table public.stock_audit_logs enable row level security;

drop policy if exists "access_profiles_select_account" on public.access_profiles;
create policy "access_profiles_select_account"
on public.access_profiles for select
to authenticated
using (account_id = public.current_user_account_id() and public.current_user_role() is not null);

drop policy if exists "stock_locations_select_account" on public.stock_locations;
create policy "stock_locations_select_account"
on public.stock_locations for select
to authenticated
using (account_id = public.current_user_account_id() and public.current_user_role() is not null);

drop policy if exists "stock_locations_insert_perm" on public.stock_locations;
create policy "stock_locations_insert_perm"
on public.stock_locations for insert
to authenticated
with check (
  public.current_user_can('locais')
  and account_id = public.current_user_account_id()
  and public.account_has_access(account_id)
);

drop policy if exists "stock_locations_update_perm" on public.stock_locations;
create policy "stock_locations_update_perm"
on public.stock_locations for update
to authenticated
using (public.current_user_can('locais') and account_id = public.current_user_account_id())
with check (public.current_user_can('locais') and account_id = public.current_user_account_id());

drop policy if exists "subproduct_sources_select_account" on public.subproduct_sources;
create policy "subproduct_sources_select_account"
on public.subproduct_sources for select
to authenticated
using (account_id = public.current_user_account_id() and public.current_user_role() is not null);

drop policy if exists "subproduct_sources_write_perm" on public.subproduct_sources;
create policy "subproduct_sources_write_perm"
on public.subproduct_sources for all
to authenticated
using (
  (public.current_user_can('insumos') or public.current_user_can('subprodutos'))
  and account_id = public.current_user_account_id()
)
with check (
  (public.current_user_can('insumos') or public.current_user_can('subprodutos'))
  and account_id = public.current_user_account_id()
  and public.item_kind(subproduct_id) = 'subproduto'
  and public.item_kind(insumo_id) = 'insumo'
);

drop policy if exists "stock_movement_logs_select_account" on public.stock_movement_logs;
create policy "stock_movement_logs_select_account"
on public.stock_movement_logs for select
to authenticated
using (account_id = public.current_user_account_id() and public.current_user_role() is not null);

drop policy if exists "stock_audits_select_account" on public.stock_audits;
create policy "stock_audits_select_account"
on public.stock_audits for select
to authenticated
using (account_id = public.current_user_account_id() and public.current_user_role() is not null);

drop policy if exists "stock_audit_items_select_account" on public.stock_audit_items;
create policy "stock_audit_items_select_account"
on public.stock_audit_items for select
to authenticated
using (account_id = public.current_user_account_id() and public.current_user_role() is not null);

drop policy if exists "stock_audit_logs_select_account" on public.stock_audit_logs;
create policy "stock_audit_logs_select_account"
on public.stock_audit_logs for select
to authenticated
using (account_id = public.current_user_account_id() and public.current_user_role() is not null);

-- cadastro de itens: permissão por tela (insumos/subprodutos)
drop policy if exists "proteins_insert_managers" on public.proteins;
create policy "proteins_insert_managers"
on public.proteins for insert
to authenticated
with check (
  (public.current_user_can('insumos') or public.current_user_can('subprodutos'))
  and created_by = auth.uid()
  and account_id = public.current_user_account_id()
  and public.account_has_access(account_id)
);

drop policy if exists "proteins_update_managers" on public.proteins;
create policy "proteins_update_managers"
on public.proteins for update
to authenticated
using (
  (public.current_user_can('insumos') or public.current_user_can('subprodutos'))
  and account_id = public.current_user_account_id()
)
with check (
  (public.current_user_can('insumos') or public.current_user_can('subprodutos'))
  and account_id = public.current_user_account_id()
  and public.account_has_access(account_id)
);

drop policy if exists "proteins_delete_managers" on public.proteins;
create policy "proteins_delete_managers"
on public.proteins for delete
to authenticated
using (
  (public.current_user_can('insumos') or public.current_user_can('subprodutos'))
  and account_id = public.current_user_account_id()
);

-- lotes só entram pelas funções de produção
drop policy if exists "batches_insert_operation" on public.batches;
revoke insert on public.batches from authenticated;

drop policy if exists "batch_edit_logs_select_managers" on public.batch_edit_logs;
create policy "batch_edit_logs_select_managers"
on public.batch_edit_logs for select
to authenticated
using (
  public.current_user_role() is not null
  and account_id = public.current_user_account_id()
);

-- movimentos de estoque: só pelas funções (nada é apagado)
drop policy if exists "stock_movements_insert_managers" on public.stock_movements;
drop policy if exists "stock_movements_delete_managers" on public.stock_movements;
revoke insert, update, delete on public.stock_movements from authenticated;

-- equipe: inclusão/edição pelas funções
drop policy if exists "responsibles_insert_admin" on public.production_responsibles;
drop policy if exists "responsibles_delete_admin" on public.production_responsibles;
revoke insert, update, delete on public.production_responsibles from authenticated;

-- fichas técnicas
drop policy if exists "recipes_select_managers" on public.recipes;
create policy "recipes_select_managers"
on public.recipes for select
to authenticated
using (
  account_id = public.current_user_account_id()
  and (public.current_user_can_view_costs() or public.current_user_can('fichas'))
);

drop policy if exists "recipes_insert_managers" on public.recipes;
drop policy if exists "recipes_update_managers" on public.recipes;
drop policy if exists "recipes_delete_managers" on public.recipes;
create policy "recipes_delete_managers"
on public.recipes for delete
to authenticated
using (public.current_user_can('fichas') and account_id = public.current_user_account_id());
revoke insert, update on public.recipes from authenticated;

drop policy if exists "recipe_items_select_managers" on public.recipe_items;
create policy "recipe_items_select_managers"
on public.recipe_items for select
to authenticated
using (
  account_id = public.current_user_account_id()
  and (public.current_user_can_view_costs() or public.current_user_can('fichas'))
);
drop policy if exists "recipe_items_write_managers" on public.recipe_items;
revoke insert, update, delete on public.recipe_items from authenticated;

-- configurações: gestores ou quem cuida das fichas (meta de CMV)
drop policy if exists "settings_write_managers" on public.app_settings;
create policy "settings_write_managers"
on public.app_settings for all
to authenticated
using (
  (public.current_user_role() in ('admin', 'gestor') or public.current_user_can('fichas'))
  and account_id = public.current_user_account_id()
)
with check (
  (public.current_user_role() in ('admin', 'gestor') or public.current_user_can('fichas'))
  and account_id = public.current_user_account_id()
  and public.account_has_access(account_id)
);

-- 22. Grants ------------------------------------------------------------

revoke all on public.access_profiles from anon, authenticated;
revoke all on public.stock_locations from anon, authenticated;
revoke all on public.subproduct_sources from anon, authenticated;
revoke all on public.stock_movement_logs from anon, authenticated;
revoke all on public.stock_audits from anon, authenticated;
revoke all on public.stock_audit_items from anon, authenticated;
revoke all on public.stock_audit_logs from anon, authenticated;

grant select on public.access_profiles to authenticated;
grant select on public.stock_locations to authenticated;
grant insert (name, description) on public.stock_locations to authenticated;
grant update (name, description, active) on public.stock_locations to authenticated;
grant select, insert, delete on public.subproduct_sources to authenticated;
grant select on public.stock_movement_logs to authenticated;
grant select on public.stock_audits to authenticated;
grant select on public.stock_audit_items to authenticated;
grant select on public.stock_audit_logs to authenticated;

grant select (
  id, slug, name, category, unit, active, created_at, min_stock_kg,
  kind, purchase_unit, purchase_factor, correction_factor, default_location_id, stock_controlled, notes
) on public.proteins to authenticated;
grant insert (
  slug, name, category, unit, cost, target_yield, min_stock_kg,
  kind, purchase_unit, purchase_factor, correction_factor, default_location_id, stock_controlled, notes
) on public.proteins to authenticated;
grant update (
  name, cost, target_yield, active, category, unit, min_stock_kg,
  purchase_unit, purchase_factor, correction_factor, default_location_id, stock_controlled, notes
) on public.proteins to authenticated;

grant select (
  id, protein_id, gross_qty, net_qty, yield_pct, shift, responsible, notes, recorded_at, created_by,
  voided_at, voided_by, void_reason, updated_at,
  subproduct_id, status, started_at, finished_at, source_location_id, dest_location_id, moves_stock
) on public.batches to authenticated;

grant select (
  id, protein_id, movement_type, quantity, note, created_at,
  location_id, unit_cost, supplier, invoice, transfer_group, batch_id, audit_id,
  canceled_at, canceled_by, cancel_reason
) on public.stock_movements to authenticated;

grant select (id, name, target_markup, notes, active, created_at,
  kind, category, sizes, prices, yield_qty, yield_unit, shelf_life, storage, updated_at, updated_by) on public.recipes to authenticated;
grant select (id, recipe_id, protein_id, quantity, sub_recipe_id, unit, quantities, correction_factor, position)
  on public.recipe_items to authenticated;

grant select (id, name, created_at, active) on public.production_responsibles to authenticated;

-- 23. Views -------------------------------------------------------------

create or replace view public.proteins_for_current_user
with (security_barrier = true)
as
select
  id,
  slug,
  name,
  category,
  unit,
  min_stock_kg,
  case
    when public.current_user_can_view_costs() then cost
    else null::numeric(12, 4)
  end as cost,
  case
    when public.current_user_can_view_targets() then target_yield
    else null::numeric(5, 2)
  end as target_yield,
  active,
  created_at,
  kind,
  purchase_unit,
  purchase_factor,
  correction_factor,
  default_location_id,
  stock_controlled,
  notes
from public.proteins
where public.current_user_role() is not null
  and account_id = public.current_user_account_id();

create or replace view public.batches_for_current_user
with (security_barrier = true)
as
select
  id,
  protein_id,
  gross_qty,
  net_qty,
  yield_pct,
  case
    when public.current_user_can_view_costs() then protein_cost_snapshot
    else null::numeric(10, 2)
  end as protein_cost_snapshot,
  case
    when public.current_user_can_view_costs() then real_cost_kg
    else null::numeric(10, 2)
  end as real_cost_kg,
  shift,
  responsible,
  notes,
  recorded_at,
  created_by,
  voided_at,
  voided_by,
  void_reason,
  updated_at,
  subproduct_id,
  status,
  started_at,
  finished_at,
  source_location_id,
  dest_location_id,
  moves_stock
from public.batches
where public.current_user_role() is not null
  and account_id = public.current_user_account_id();

create or replace view public.latest_batches_for_current_user
with (security_barrier = true)
as
select distinct on (protein_id)
  id,
  protein_id,
  gross_qty,
  net_qty,
  yield_pct,
  case
    when public.current_user_can_view_costs() then protein_cost_snapshot
    else null::numeric(10, 2)
  end as protein_cost_snapshot,
  case
    when public.current_user_can_view_costs() then real_cost_kg
    else null::numeric(10, 2)
  end as real_cost_kg,
  shift,
  responsible,
  notes,
  recorded_at,
  created_by,
  voided_at,
  voided_by,
  void_reason,
  updated_at,
  subproduct_id,
  status,
  started_at,
  finished_at,
  source_location_id,
  dest_location_id,
  moves_stock
from public.batches
where voided_at is null
  and status = 'done'
  and public.current_user_role() is not null
  and account_id = public.current_user_account_id()
order by protein_id, recorded_at desc;

create or replace view public.recipes_for_current_user
with (security_barrier = true)
as
select
  r.id, r.name, r.target_markup, r.notes, r.active, r.created_at,
  r.kind, r.category, r.sizes, r.prices, r.yield_qty, r.yield_unit, r.shelf_life, r.storage,
  r.updated_at,
  coalesce(nullif(btrim(pr.full_name), ''), pr.email) as updated_by_name
from public.recipes r
left join public.profiles pr on pr.id = coalesce(r.updated_by, r.created_by)
where r.account_id = public.current_user_account_id()
  and (public.current_user_can_view_costs() or public.current_user_can('fichas'));

create or replace view public.recipe_items_for_current_user
with (security_barrier = true)
as
select
  ri.id,
  ri.recipe_id,
  ri.protein_id,
  ri.sub_recipe_id,
  coalesce(p.name, sr.name) as protein_name,
  coalesce(p.unit, sr.yield_unit) as protein_unit,
  ri.quantity,
  ri.quantities,
  ri.unit,
  ri.correction_factor,
  ri.position,
  p.cost as protein_cost,
  p.target_yield as protein_target_yield
from public.recipe_items ri
left join public.proteins p on p.id = ri.protein_id
left join public.recipes sr on sr.id = ri.sub_recipe_id
where ri.account_id = public.current_user_account_id()
  and (public.current_user_can_view_costs() or public.current_user_can('fichas'));

create or replace view public.stock_balances_for_current_user
with (security_barrier = true)
as
select
  sm.protein_id as item_id,
  sm.location_id,
  sum(sm.quantity) as on_hand
from public.stock_movements sm
where sm.account_id = public.current_user_account_id()
  and sm.canceled_at is null
  and public.current_user_role() is not null
group by sm.protein_id, sm.location_id;

create or replace view public.stock_levels_for_current_user
with (security_barrier = true)
as
select
  p.id as item_id,
  p.name,
  p.category,
  p.unit,
  p.kind,
  p.min_stock_kg as min_stock,
  coalesce(m.on_hand, 0) as on_hand,
  case
    when p.min_stock_kg is null then 'sem_meta'
    when coalesce(m.on_hand, 0) <= 0 then 'out'
    when coalesce(m.on_hand, 0) < p.min_stock_kg then 'low'
    else 'ok'
  end as status
from public.proteins p
left join (
  select protein_id, sum(quantity) as on_hand
  from public.stock_movements
  where account_id = public.current_user_account_id()
    and canceled_at is null
  group by protein_id
) m on m.protein_id = p.id
where p.account_id = public.current_user_account_id()
  and p.active = true
  and public.current_user_role() is not null;

create or replace view public.stock_movements_for_current_user
with (security_barrier = true)
as
select
  sm.id,
  p.id as item_id,
  p.name as item_name,
  p.category,
  p.unit,
  p.kind,
  sm.movement_type,
  sm.quantity,
  sm.note,
  sm.created_by,
  sm.created_at,
  sm.location_id,
  case when public.current_user_can_view_costs() then sm.unit_cost else null::numeric(12, 4) end as unit_cost,
  sm.supplier,
  sm.invoice,
  sm.transfer_group,
  sm.batch_id,
  sm.audit_id,
  sm.canceled_at,
  sm.cancel_reason,
  coalesce(nullif(btrim(cb.full_name), ''), cb.email) as canceled_by_name,
  coalesce(nullif(btrim(pr.full_name), ''), pr.email, 'Sistema') as created_by_name,
  (select count(*) from public.stock_movement_logs l where l.movement_id = sm.id)::integer as edit_count
from public.stock_movements sm
join public.proteins p on p.id = sm.protein_id
left join public.profiles pr on pr.id = sm.created_by
left join public.profiles cb on cb.id = sm.canceled_by
where sm.account_id = public.current_user_account_id()
  and public.current_user_role() is not null
order by sm.created_at desc;

create or replace view public.stock_audits_for_current_user
with (security_barrier = true)
as
select
  a.id,
  a.location_id,
  a.filter_label,
  a.is_opening,
  a.created_at,
  a.canceled_at,
  a.cancel_reason,
  coalesce(nullif(btrim(pr.full_name), ''), pr.email, 'Sistema') as created_by_name,
  coalesce(nullif(btrim(cb.full_name), ''), cb.email) as canceled_by_name
from public.stock_audits a
left join public.profiles pr on pr.id = a.created_by
left join public.profiles cb on cb.id = a.canceled_by
where a.account_id = public.current_user_account_id()
  and public.current_user_role() is not null;

create or replace view public.stock_movement_logs_for_current_user
with (security_barrier = true)
as
select
  l.id,
  l.movement_id,
  l.reason,
  l.changes,
  l.edited_at,
  coalesce(nullif(btrim(pr.full_name), ''), pr.email, 'Usuário removido') as editor_name
from public.stock_movement_logs l
left join public.profiles pr on pr.id = l.edited_by
where l.account_id = public.current_user_account_id()
  and public.current_user_role() is not null;

create or replace view public.stock_audit_logs_for_current_user
with (security_barrier = true)
as
select
  l.id,
  l.audit_id,
  l.reason,
  l.changes,
  l.edited_at,
  coalesce(nullif(btrim(pr.full_name), ''), pr.email, 'Usuário removido') as editor_name
from public.stock_audit_logs l
left join public.profiles pr on pr.id = l.edited_by
where l.account_id = public.current_user_account_id()
  and public.current_user_role() is not null;

-- profiles: quem usa o sistema enxerga a lista de nomes da própria conta
-- (para mostrar "quem lançou"); só administradores veem e-mail e perfil.
create or replace view public.team_users_for_current_user
with (security_barrier = true)
as
select
  pr.id,
  coalesce(nullif(btrim(pr.full_name), ''), pr.email) as display_name,
  case when public.current_user_is_admin() or pr.id = auth.uid() then pr.email end as email,
  pr.enabled,
  pr.access_profile_id,
  pr.created_at,
  (exists (select 1 from public.batches b where b.created_by = pr.id)
    or exists (select 1 from public.stock_movements m where m.created_by = pr.id)
    or exists (select 1 from public.stock_audits a where a.created_by = pr.id)) as has_records
from public.profiles pr
where pr.account_id = public.current_user_account_id()
  and public.current_user_role() is not null;

revoke all on public.proteins_for_current_user from anon, authenticated;
revoke all on public.batches_for_current_user from anon, authenticated;
revoke all on public.latest_batches_for_current_user from anon, authenticated;
revoke all on public.recipes_for_current_user from anon, authenticated;
revoke all on public.recipe_items_for_current_user from anon, authenticated;
revoke all on public.stock_balances_for_current_user from anon, authenticated;
revoke all on public.stock_levels_for_current_user from anon, authenticated;
revoke all on public.stock_movements_for_current_user from anon, authenticated;
revoke all on public.stock_audits_for_current_user from anon, authenticated;
revoke all on public.stock_movement_logs_for_current_user from anon, authenticated;
revoke all on public.stock_audit_logs_for_current_user from anon, authenticated;
revoke all on public.team_users_for_current_user from anon, authenticated;

grant select on public.proteins_for_current_user to authenticated;
grant select on public.batches_for_current_user to authenticated;
grant select on public.latest_batches_for_current_user to authenticated;
grant select on public.recipes_for_current_user to authenticated;
grant select on public.recipe_items_for_current_user to authenticated;
grant select on public.stock_balances_for_current_user to authenticated;
grant select on public.stock_levels_for_current_user to authenticated;
grant select on public.stock_movements_for_current_user to authenticated;
grant select on public.stock_audits_for_current_user to authenticated;
grant select on public.stock_movement_logs_for_current_user to authenticated;
grant select on public.stock_audit_logs_for_current_user to authenticated;
grant select on public.team_users_for_current_user to authenticated;

-- 24. Funções: quem pode executar ---------------------------------------

revoke all on function public.seed_account_defaults(uuid) from public, anon, authenticated;
revoke all on function public.role_for_access_profile(boolean, text[]) from public, anon;
revoke all on function public.item_balance(uuid, uuid) from public, anon, authenticated;
revoke all on function public.assert_balance_ok(uuid, uuid, numeric) from public, anon, authenticated;
revoke all on function public.assert_location(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ensure_team_member(text, uuid) from public, anon, authenticated;
revoke all on function public.apply_average_cost(uuid, numeric, numeric) from public, anon, authenticated;
revoke all on function public.fill_movement_location() from public, anon, authenticated;
revoke all on function public.guard_stock_location() from public, anon, authenticated;
revoke all on function public.guard_item_update() from public, anon, authenticated;
revoke all on function public.movement_permission(public.stock_movements) from public, anon, authenticated;
revoke all on function public.current_user_can(text) from public, anon;
revoke all on function public.current_user_is_admin() from public, anon;

grant execute on function public.current_user_can(text) to authenticated;
grant execute on function public.current_user_is_admin() to authenticated;
grant execute on function public.current_user_can_view_costs() to authenticated;
grant execute on function public.current_user_can_view_targets() to authenticated;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.start_production(uuid, uuid, numeric, text, text, text, uuid, uuid, numeric, timestamptz, timestamptz)',
    'public.finish_production(uuid, uuid, numeric, numeric, timestamptz, timestamptz, text)',
    'public.void_batch(uuid, text)',
    'public.edit_batch(uuid, uuid, uuid, numeric, numeric, text, text, text, timestamptz, timestamptz, text)',
    'public.register_entry(text, text, jsonb)',
    'public.register_exit(jsonb)',
    'public.register_transfer(uuid, uuid, jsonb)',
    'public.edit_stock_movement(uuid, numeric, numeric, text, uuid, text)',
    'public.cancel_stock_movement(uuid, text)',
    'public.register_audit(text, jsonb)',
    'public.correct_audit(uuid, jsonb, text)',
    'public.cancel_audit(uuid, text)',
    'public.delete_stock_location(uuid)',
    'public.save_recipe(jsonb)',
    'public.save_team_member(uuid, text, boolean)',
    'public.delete_team_member(uuid)',
    'public.save_access_profile(uuid, text, text[], uuid)',
    'public.delete_access_profile(uuid)',
    'public.set_user_access_profile(uuid, uuid)',
    'public.set_user_name(uuid, text)',
    'public.set_user_role(uuid, text)',
    'public.set_user_enabled(uuid, boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;

commit;
