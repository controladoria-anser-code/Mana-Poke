import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'

// Simula o mínimo do Supabase que o schema usa: schema auth, auth.uid(),
// roles anon/authenticated. auth.uid() lê o "usuário logado" de uma setting.
export const authStub = `
create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb default '{}'::jsonb
);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.uid', true), '')::uuid
$$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
grant usage on schema public to authenticated;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
`

const repoRoot = new URL('../../', import.meta.url)

export function readSql(relative: string) {
  return readFileSync(new URL(relative, repoRoot), 'utf8')
}

// gen_random_uuid() já é nativo no Postgres 13+; o PGlite não traz pgcrypto.
export async function runSql(db: PGlite, sql: string) {
  const clean = sql.split('\r\n').join('\n').replace('create extension if not exists pgcrypto;', '')
  await db.exec(clean)
}

export async function freshDb() {
  const db = new PGlite()
  await db.exec(authStub)
  return db
}

export async function asUser<T>(db: PGlite, uid: string, fn: () => Promise<T>) {
  await db.exec(`select set_config('test.uid', '${uid}', false); set role authenticated;`)
  try {
    return await fn()
  } finally {
    await db.exec(`reset role; select set_config('test.uid', '', false);`)
  }
}

export async function createUser(db: PGlite, id: string, email: string, meta: Record<string, unknown>) {
  await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [id, email, meta])
}
