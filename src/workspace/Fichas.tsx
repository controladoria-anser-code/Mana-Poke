import { useMemo, useState } from 'react'
import { Pencil, Plus, Save, Search, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { brl, dateTime, num, pct } from '../lib/format'
import { bigUnit, cmvStatus, convert, fichaCost, isPackaging, lineCost, unitCost, unitLabel, unitsFor, usedIn, worstCmv } from '../lib/costs'
import type { Ficha, FichaItem, RecipeKind } from '../types'
import { useWs } from './context'
import { CATEGORY_LABEL, CATEGORY_ORDER } from './derive'
import { ConfirmModal, CannotDeleteModal, Empty, Modal, PageHead, Seg } from './ui'

const pctv = (v: number) => (Number.isFinite(v) ? pct(v) : '-')
const shortName = (name: string) => name.replace(/\s*\((base|receita)\)\s*$/i, '')

function composition(ws: ReturnType<typeof useWs>, ficha: Ficha) {
  return (ws.costCtx.fichaItems.get(ficha.id) ?? [])
    .filter((l) => !isPackaging(ws.costCtx, l))
    .map((l) => shortName(l.protein_name))
    .join(', ')
}

const mainSize = (f: Ficha) => {
  const i = f.sizes.findIndex((t) => /marola/i.test(t))
  if (i >= 0) return i
  const j = f.prices.findIndex((p) => Number(p) > 0)
  return j >= 0 ? j : 0
}

export function FichasView() {
  const ws = useWs()
  const [kind, setKind] = useState<RecipeKind>('prato')
  const [vis, setVis] = useState<'cards' | 'tabela'>('cards')
  const [cat, setCat] = useState('')
  const [order, setOrder] = useState<'cmv' | 'nome' | 'cat'>('cmv')
  const [search, setSearch] = useState('')
  const [meta, setMeta] = useState(String(ws.cmvTarget))
  const [metaFrom, setMetaFrom] = useState(ws.cmvTarget)
  if (metaFrom !== ws.cmvTarget) {
    setMetaFrom(ws.cmvTarget)
    setMeta(String(ws.cmvTarget))
  }

  const ctx = ws.costCtx
  const pratos = ws.fichas.filter((f) => f.kind === 'prato')
  const preparos = ws.fichas.filter((f) => f.kind === 'preparo')
  const cats = [...new Set(pratos.map((f) => f.category || 'Sem categoria'))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  const fCat = cats.includes(cat) ? cat : ''
  const cards = kind === 'prato' && vis === 'cards'
  const byName = (a: Ficha, b: Ficha) => (a.category ?? '').localeCompare(b.category ?? '', 'pt-BR') || a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })
  const list = (kind === 'prato' ? pratos.filter((f) => !fCat || (f.category || 'Sem categoria') === fCat) : preparos)
    .filter((f) => f.name.toLowerCase().includes(search.toLowerCase()))
    .sort(
      cards && order === 'cmv'
        ? (a, b) => worstCmv(ctx, b) - worstCmv(ctx, a) || byName(a, b)
        : cards && order === 'nome'
          ? (a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })
          : byName,
    )
  const canEdit = ws.can('fichas')

  async function saveMeta() {
    const v = Number(meta)
    if (!(v > 0 && v <= 100)) {
      setMeta(String(ws.cmvTarget))
      return
    }
    const db = supabase
    if (!db) return
    const result = await ws.mutate(() => db.from('app_settings').upsert({ key: 'cmv_target', value: String(v) }), `Meta de CMV: ${num(v, 1)}%.`)
    if (!result.ok) ws.toast(result.error ?? 'Erro ao salvar a meta.', 'err')
  }

  const openEditor = (id: string | null) => {
    ws.setFichaDraftId(id)
    ws.setLanc('ficha')
  }

  return (
    <>
      <PageHead
        eyebrow="Cadastros"
        title="Fichas técnicas"
        lead="O padrão de cada prato e de cada preparo: ingredientes, quantidades e custo. O custo é recalculado com o custo atual dos insumos."
        right={
          canEdit && (
            <button className="btn pri" type="button" onClick={() => openEditor(null)}>
              <Plus /> Nova ficha
            </button>
          )
        }
      />
      <div className="bar">
        <div className="row">
          <Seg
            value={kind}
            onChange={setKind}
            options={[
              ['prato', `Pratos (${pratos.length})`],
              ['preparo', `Preparos (${preparos.length})`],
            ]}
          />
          {kind === 'prato' && (
            <Seg
              value={vis}
              onChange={setVis}
              label="Visualização"
              options={[
                ['cards', 'Cards'],
                ['tabela', 'Tabela'],
              ]}
            />
          )}
        </div>
        <div className="row">
          <label className="hint" htmlFor="fmeta" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            Meta de CMV
            <input
              id="fmeta"
              className="inlsel"
              style={{ width: 68 }}
              type="number"
              min="1"
              max="100"
              step="0.5"
              value={meta}
              disabled={!canEdit}
              onChange={(e) => setMeta(e.target.value)}
              onBlur={() => void saveMeta()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              }}
            />
            %
          </label>
          <label className="search">
            <Search size={14} />
            <input placeholder="Buscar ficha..." value={search} aria-label="Buscar ficha" onChange={(e) => setSearch(e.target.value)} />
          </label>
        </div>
      </div>
      {kind === 'prato' && pratos.length > 0 && (
        <div className="bar">
          {cats.length > 1 ? <Seg value={fCat} onChange={setCat} options={[['', 'Todas'], ...cats.map((c) => [c, c] as [string, string])]} /> : <span />}
          {cards && (
            <label className="hint" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              Ordenar
              <select className="inlsel" value={order} onChange={(e) => setOrder(e.target.value as typeof order)}>
                <option value="cmv">Maior CMV primeiro</option>
                <option value="nome">Nome</option>
                <option value="cat">Categoria</option>
              </select>
            </label>
          )}
        </div>
      )}
      {list.length ? (
        <>
          {cards ? (
            <FichaCards list={list} />
          ) : kind === 'prato' ? (
            <div className="tablewrap">
              <table className="clickrows" style={{ minWidth: 1040 }}>
                <thead>
                  <tr>
                    <th>Prato</th>
                    <th>Categoria</th>
                    <th>Tamanho</th>
                    <th className="num">Ingredientes</th>
                    <th className="num">Custo total</th>
                    <th className="num">Preço de venda</th>
                    <th className="num">CMV</th>
                    <th className="num">Custo-alvo</th>
                    <th className="num">Margem</th>
                    <th>Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {list.flatMap((f) =>
                    f.sizes.map((size, si) => {
                      const c = fichaCost(ctx, f, si)
                      const p = Number(f.prices[si]) || 0
                      const st = cmvStatus(c.ingredients, p, ws.cmvTarget)
                      return (
                        <tr key={`${f.id}-${si}`} tabIndex={0} onClick={() => ws.openModal(<FichaViewModal ficha={f} />)}>
                          <td className="t">{si === 0 ? <b style={{ fontWeight: 600 }}>{f.name}</b> : <span className="hint">↳ {f.name}</span>}</td>
                          <td className="t">{f.category || '-'}</td>
                          <td className="t">{f.sizes.length === 1 && size === 'Único' ? '-' : size}</td>
                          <td className="num">{c.bad ? <span className="pill p-low">Conferir</span> : `${brl(c.ingredients)}${c.estimated ? '*' : ''}`}</td>
                          <td className="num">{c.bad ? '-' : brl(c.total)}</td>
                          <td className="num">{p ? brl(p) : '-'}</td>
                          <td className="num">{p && !c.bad ? pctv((c.ingredients / p) * 100) : '-'}</td>
                          <td className="num">{p ? brl((p * ws.cmvTarget) / 100) : '-'}</td>
                          <td className="num">{p && !c.bad ? brl(p - c.total) : '-'}</td>
                          <td>
                            <span className={`pill p-${st.tone}`}>{st.label}</span>
                          </td>
                        </tr>
                      )
                    }),
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="tablewrap">
              <table className="clickrows" style={{ minWidth: 820 }}>
                <thead>
                  <tr>
                    <th>Preparo</th>
                    <th>Categoria</th>
                    <th className="num">Rende</th>
                    <th className="num">Custo total</th>
                    <th className="num">Custo por unidade</th>
                    <th>Validade</th>
                    <th className="num">Usado em</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((f) => {
                    const c = fichaCost(ctx, f, 0)
                    const big = bigUnit(f.yield_unit)
                    const per = Number(f.yield_qty) > 0 ? c.total / convert(Number(f.yield_qty), f.yield_unit, big) : NaN
                    const users = usedIn(ctx, f.id).length
                    return (
                      <tr key={f.id} tabIndex={0} onClick={() => ws.openModal(<FichaViewModal ficha={f} />)}>
                        <td className="t">
                          <b style={{ fontWeight: 600 }}>{f.name}</b>
                        </td>
                        <td className="t">{f.category || '-'}</td>
                        <td className="num">{f.yield_qty ? `${num(f.yield_qty, 3)} ${unitLabel(f.yield_unit)}` : '-'}</td>
                        <td className="num">{c.bad ? <span className="pill p-low">Conferir</span> : `${brl(c.total)}${c.estimated ? '*' : ''}`}</td>
                        <td className="num">{Number.isFinite(per) && !c.bad ? `${brl(per)}/${unitLabel(big)}` : '-'}</td>
                        <td className="t">{f.shelf_life || '-'}</td>
                        <td className="num">
                          {users} {users === 1 ? 'ficha' : 'fichas'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="hint" style={{ margin: 0 }}>
            {kind === 'prato'
              ? `CMV = ingredientes (sem embalagem) ÷ preço de venda. Custo-alvo = preço × meta de CMV (${num(ws.cmvTarget, 1)}%). Margem = preço − custo total (com embalagem).`
              : 'Preparo é uma base feita na cozinha. Entra como ingrediente em outras fichas, pelo custo por unidade do rendimento.'}{' '}
            {list.some((f) => fichaCost(ctx, f, 0).estimated) ? '* Usa custo estimado de subproduto ainda sem produção (custo do insumo ÷ rendimento).' : ''}
          </p>
        </>
      ) : (
        <Empty>
          {ws.fichas.length || search
            ? 'Nenhuma ficha encontrada.'
            : `Nenhuma ficha cadastrada. ${
                kind === 'prato'
                  ? 'Comece pelos preparos (molhos, arroz temperado) se os pratos usarem bases.'
                  : 'Preparos são bases como molhos e arroz temperado, usadas dentro dos pratos.'
              }`}
        </Empty>
      )}
    </>
  )
}

function FichaCards({ list }: { list: Ficha[] }) {
  const ws = useWs()
  const ctx = ws.costCtx
  return (
    <div className="fcards">
      {list.map((f) => {
        const sp = mainSize(f)
        const cP = fichaCost(ctx, f, sp)
        const pP = Number(f.prices[sp]) || 0
        const flag = f.sizes.some((_, si) => {
          const c = fichaCost(ctx, f, si)
          return c.bad || c.estimated
        })
        const above = f.sizes.filter((_, si) => {
          const p = Number(f.prices[si]) || 0
          return p && cmvStatus(fichaCost(ctx, f, si).ingredients, p, ws.cmvTarget).tone === 'zero'
        }).length
        return (
          <button key={f.id} className="fcard" type="button" aria-label={`Ver ficha de ${f.name}`} onClick={() => ws.openModal(<FichaViewModal ficha={f} />)}>
            <div className="fctop">
              <div style={{ minWidth: 0 }}>
                <h3>{f.name}</h3>
                <small>{f.category || 'Sem categoria'}</small>
              </div>
              {above ? (
                <span className="pill p-zero">
                  {above} {above === 1 ? 'tamanho acima' : 'tamanhos acima'}
                </span>
              ) : f.prices.some((p) => Number(p) > 0) ? (
                <span className="pill p-ok">Dentro da meta</span>
              ) : (
                <span className="pill p-none">Sem preço</span>
              )}
            </div>
            <p className="fccomp">{composition(ws, f) || 'Sem ingredientes'}</p>
            <div className="fcsizes" style={{ gridTemplateColumns: `repeat(${f.sizes.length}, minmax(0, 1fr))` }}>
              {f.sizes.map((size, si) => {
                const c = fichaCost(ctx, f, si)
                const p = Number(f.prices[si]) || 0
                const tone = p && !c.bad ? cmvStatus(c.ingredients, p, ws.cmvTarget).tone : 'none'
                return (
                  <div key={size} className={`fcs ${tone === 'ok' ? 'ok' : tone === 'zero' ? 'bad' : ''}`}>
                    <span>{f.sizes.length === 1 && size === 'Único' ? 'CMV' : size}</span>
                    <b>{p && !c.bad ? pctv((c.ingredients / p) * 100) : '-'}</b>
                    <small>{c.bad ? 'conferir' : brl(c.ingredients)}</small>
                  </div>
                )
              })}
            </div>
            <div className="fcfoot">
              <span>
                {pP && !cP.bad ? (
                  <>
                    Margem {f.sizes.length > 1 ? `${f.sizes[sp]} ` : ''}
                    <b>{brl(pP - cP.total)}</b>
                  </>
                ) : (
                  <span className="hint">Sem preço no {f.sizes[sp]}</span>
                )}
              </span>
              {flag && <span className="hint">* custo a conferir</span>}
            </div>
          </button>
        )
      })}
    </div>
  )
}

export function FichaViewModal({ ficha }: { ficha: Ficha }) {
  const ws = useWs()
  const ctx = ws.costCtx
  const prato = ficha.kind === 'prato'
  const n = prato ? ficha.sizes.length : 1
  const one = n === 1
  const lines = ctx.fichaItems.get(ficha.id) ?? []
  const users = usedIn(ctx, ficha.id)
  const big = bigUnit(ficha.yield_unit)
  const res = ficha.sizes.slice(0, n).map((_, si) => ({ c: fichaCost(ctx, ficha, si), p: Number(ficha.prices[si]) || 0 }))
  const row = (label: React.ReactNode, cell: (r: (typeof res)[number]) => React.ReactNode) => (
    <tr>
      <td className="t">{label}</td>
      {res.map((r, i) => (
        <td key={i} className="num">
          {cell(r)}
        </td>
      ))}
    </tr>
  )
  return (
    <Modal
      wide
      title={ficha.name}
      sub={`${prato ? 'Prato' : 'Preparo'} · ${ficha.category || 'sem categoria'} · atualizada em ${dateTime(ficha.updated_at)}${
        ficha.updated_by_name ? ` por ${ficha.updated_by_name}` : ''
      }`}
      footer={
        <>
          <button className="btn" type="button" style={{ marginRight: 'auto' }} onClick={ws.closeModal}>
            Fechar
          </button>
          {ws.can('fichas') && (
            <button
              className="btn pri"
              type="button"
              onClick={() => {
                ws.setFichaDraftId(ficha.id)
                ws.setLanc('ficha')
              }}
            >
              <Pencil /> Editar ficha
            </button>
          )}
        </>
      }
    >
      {prato ? (
        <p className="hint" style={{ fontSize: 13, margin: 0 }}>
          {composition(ws, ficha)}
        </p>
      ) : (
        <div className="calc fit">
          <div>
            <span>Rende</span>
            <b>{ficha.yield_qty ? `${num(ficha.yield_qty, 3)} ${unitLabel(ficha.yield_unit)}` : '-'}</b>
          </div>
          <div>
            <span>Custo total</span>
            <b>{brl(res[0].c.total)}</b>
          </div>
          <div>
            <span>Custo por {unitLabel(big)}</span>
            <b>{Number(ficha.yield_qty) > 0 ? brl(res[0].c.total / convert(Number(ficha.yield_qty), ficha.yield_unit, big)) : '-'}</b>
          </div>
          <div>
            <span>Validade</span>
            <b style={{ fontSize: 15 }}>{ficha.shelf_life || '-'}</b>
          </div>
          <div>
            <span>Armazenamento</span>
            <b style={{ fontSize: 15 }}>{ficha.storage || '-'}</b>
          </div>
        </div>
      )}
      <div className="tablewrap">
        <table style={{ minWidth: prato && !one ? 420 + n * 80 : 480 }}>
          <thead>
            <tr>
              <th>Ingrediente</th>
              {prato ? ficha.sizes.map((s) => <th key={s} className="num">{one ? 'Quantidade' : s}</th>) : <th className="num">Quantidade</th>}
              <th className="num" title="Fator de correção">
                FC
              </th>
              {one && <th className="num">Custo</th>}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const uc = unitCost(ctx, l)
              const fc = (Number(l.correction_factor) || 1) * (uc.correction || 1)
              const r = lineCost(ctx, l, 0)
              return (
                <tr key={l.id}>
                  <td className="t">
                    {l.protein_name}{' '}
                    {l.sub_recipe_id ? <span className="pill p-info">preparo</span> : isPackaging(ctx, l) ? <span className="pill p-none">embalagem</span> : null}
                  </td>
                  {ficha.sizes.slice(0, n).map((_, si) => (
                    <td key={si} className="num">
                      {l.quantities[si] != null ? `${num(Number(l.quantities[si]), 3)} ${unitLabel(l.unit)}` : '-'}
                    </td>
                  ))}
                  <td className="num">{fc !== 1 ? num(fc, 2) : '-'}</td>
                  {one && <td className="num">{r.bad ? 'conferir' : brl(r.cost)}</td>}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {prato && (
        <div className="tablewrap">
          <table style={{ minWidth: 420 + n * 80 }}>
            <thead>
              <tr>
                <th />
                {ficha.sizes.map((s) => (
                  <th key={s} className="num">
                    {one ? '' : s}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {row(<>Ingredientes <span className="hint">(sem embalagem)</span></>, (r) => (r.c.bad ? '-' : brl(r.c.ingredients)))}
              {row('Embalagens', (r) => (r.c.packaging ? brl(r.c.packaging) : '-'))}
              {row(<b>Custo total</b>, (r) => <b>{r.c.bad ? '-' : brl(r.c.total)}</b>)}
              {row('Preço de venda', (r) => (r.p ? brl(r.p) : '-'))}
              {row(<>CMV <span className="hint">(meta {num(ws.cmvTarget, 1)}%)</span></>, (r) =>
                r.p && !r.c.bad ? <span className={`pill p-${cmvStatus(r.c.ingredients, r.p, ws.cmvTarget).tone}`}>{pctv((r.c.ingredients / r.p) * 100)}</span> : '-',
              )}
              {row('Custo-alvo', (r) => (r.p ? brl((r.p * ws.cmvTarget) / 100) : '-'))}
              {row('Margem de contribuição', (r) => (r.p && !r.c.bad ? brl(r.p - r.c.total) : '-'))}
            </tbody>
          </table>
        </div>
      )}
      {ficha.notes && (
        <div>
          <span className="flabel">Modo de preparo e observações</span>
          <p style={{ margin: '4px 0 0', fontSize: 13.5, whiteSpace: 'pre-wrap' }}>{ficha.notes}</p>
        </div>
      )}
      {users.length > 0 && <p className="hint" style={{ margin: 0 }}>Usado em: {users.map((u) => u.name).join(', ')}.</p>}
      {res.some((r) => r.c.estimated) && (
        <p className="hint" style={{ margin: 0 }}>
          Há subproduto ainda sem produção: custo estimado pelo custo do insumo ÷ rendimento.
        </p>
      )}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Editor (painel lateral)

type DraftLine = { key: string; unit: string; fc: string; q: string[] }
type Draft = {
  id: string | null
  kind: RecipeKind
  name: string
  category: string
  sizes: string[]
  prices: string[]
  yieldQty: string
  yieldUnit: 'g' | 'ml' | 'un'
  shelf: string
  storage: string
  notes: string
  lines: DraftLine[]
}

const keyOf = (l: Pick<FichaItem, 'protein_id' | 'sub_recipe_id'>) => (l.sub_recipe_id ? `f:${l.sub_recipe_id}` : l.protein_id ? `p:${l.protein_id}` : '')
const asLine = (d: DraftLine, recipeId: string): FichaItem => ({
  id: '',
  recipe_id: recipeId,
  protein_id: d.key.startsWith('p:') ? d.key.slice(2) : null,
  sub_recipe_id: d.key.startsWith('f:') ? d.key.slice(2) : null,
  protein_name: '',
  quantities: d.q.map((v) => (v === '' ? null : Number(v))),
  unit: d.unit,
  correction_factor: Number(d.fc) || 1,
  position: 0,
})

function draftFrom(ws: ReturnType<typeof useWs>, id: string | null | undefined, defaultKind: RecipeKind): Draft {
  const f = id ? ws.fichas.find((x) => x.id === id) : undefined
  if (!f)
    return {
      id: null,
      kind: defaultKind,
      name: '',
      category: '',
      sizes: ['Único'],
      prices: [''],
      yieldQty: '',
      yieldUnit: 'g',
      shelf: '',
      storage: 'Refrigeração',
      notes: '',
      lines: [{ key: '', unit: 'g', fc: '1', q: [''] }],
    }
  const lines = (ws.costCtx.fichaItems.get(f.id) ?? []).map((l) => ({
    key: keyOf(l),
    unit: l.unit,
    fc: String(l.correction_factor ?? 1),
    q: f.sizes.map((_, i) => (l.quantities[i] == null ? '' : String(l.quantities[i]))),
  }))
  return {
    id: f.id,
    kind: f.kind,
    name: f.name,
    category: f.category ?? '',
    sizes: [...f.sizes],
    prices: f.sizes.map((_, i) => (f.prices[i] == null ? '' : String(f.prices[i]))),
    yieldQty: f.yield_qty == null ? '' : String(f.yield_qty),
    yieldUnit: f.yield_unit,
    shelf: f.shelf_life ?? '',
    storage: f.storage ?? 'Refrigeração',
    notes: f.notes ?? '',
    lines: lines.length ? lines : [{ key: '', unit: 'g', fc: '1', q: f.sizes.map(() => '') }],
  }
}

export function FichaEditorDrawer() {
  const ws = useWs()
  const openId = ws.lanc === 'ficha' ? ws.fichaDraftId : undefined
  const open = ws.lanc === 'ficha'
  const [draft, setDraft] = useState<Draft | null>(null)
  const [sizeDraft, setSizeDraft] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadedFor, setLoadedFor] = useState<string | null | undefined>(undefined)

  if (open && loadedFor !== openId) {
    setLoadedFor(openId)
    setDraft(draftFrom(ws, openId, 'prato'))
    setError('')
  }
  if (!open && loadedFor !== undefined) setLoadedFor(undefined)

  const ctx = ws.costCtx
  const self = draft?.id ?? '__draft__'
  const options = useMemo(() => {
    const items = ws.items
    return {
      subs: items.filter((i) => i.kind === 'subproduto'),
      preps: ws.fichas.filter((f) => f.kind === 'preparo' && f.id !== draft?.id).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      insumos: items.filter((i) => i.kind === 'insumo'),
    }
  }, [ws.items, ws.fichas, draft?.id])

  if (!open || !draft) return null
  const D = draft
  const prato = D.kind === 'prato'
  const n = prato ? D.sizes.length : 1
  const one = n === 1
  const update = (patch: Partial<Draft>) => setDraft({ ...D, ...patch })
  const users = D.id ? usedIn(ctx, D.id) : []
  const cats = [...new Set(ws.fichas.map((f) => f.category).filter(Boolean))] as string[]
  const tempLines = D.lines.map((l) => asLine(l, self))
  const seen = new Set([self, ...(D.id ? [D.id] : [])])
  const costs = Array.from({ length: n }, (_, si) => fichaCost(ctx, { id: self }, si, seen, tempLines))
  const estimated = costs.some((c) => c.estimated)
  const bad = costs.some((c) => c.bad)

  const unitFor = (key: string) => (key ? unitCost(ctx, { protein_id: key.startsWith('p:') ? key.slice(2) : null, sub_recipe_id: key.startsWith('f:') ? key.slice(2) : null }).unit : 'g')

  function setLine(index: number, patch: Partial<DraftLine>) {
    update({ lines: D.lines.map((l, i) => (i === index ? { ...l, ...patch } : l)) })
  }

  function addSize() {
    const v = sizeDraft.trim()
    if (!v) return
    if (D.sizes.some((s) => s.toLowerCase() === v.toLowerCase())) return setError('Esse tamanho já existe.')
    setError('')
    if (D.sizes.length === 1 && D.sizes[0] === 'Único') update({ sizes: [v] })
    else update({ sizes: [...D.sizes, v], prices: [...D.prices, ''], lines: D.lines.map((l) => ({ ...l, q: [...l.q, ''] })) })
    setSizeDraft('')
  }

  async function save() {
    const name = D.name.trim()
    if (!name) return setError('Dê um nome à ficha.')
    const lines = D.lines.filter((l) => l.key || l.q.some((v) => v !== ''))
    if (!lines.length) return setError('Adicione pelo menos um ingrediente.')
    if (lines.some((l) => !l.key)) return setError('Toda linha precisa de ingrediente. Remova as linhas vazias.')
    if (lines.some((l) => l.q.slice(0, n).every((v) => !(Number(v) > 0))))
      return setError('Todo ingrediente precisa de quantidade maior que zero em pelo menos um tamanho.')
    if (lines.some((l) => !(Number(l.fc) >= 1))) return setError('O fator de correção precisa ser 1 ou mais (1 = sem perda).')
    if (new Set(lines.map((l) => l.key)).size !== lines.length) return setError('O mesmo ingrediente aparece em duas linhas. Junte numa linha só.')
    if (!prato && !(Number(D.yieldQty) > 0)) return setError('Informe quanto o preparo rende.')
    setBusy(true)
    const payload = {
      id: D.id,
      kind: D.kind,
      name,
      category: D.category.trim(),
      sizes: prato ? D.sizes : ['Único'],
      prices: prato ? D.prices.map((v) => (v === '' ? null : Number(v))) : [null],
      yield_qty: prato ? null : Number(D.yieldQty),
      yield_unit: D.yieldUnit,
      shelf_life: D.shelf,
      storage: D.storage,
      notes: D.notes,
      items: lines.map((l) => ({
        protein_id: l.key.startsWith('p:') ? l.key.slice(2) : null,
        sub_recipe_id: l.key.startsWith('f:') ? l.key.slice(2) : null,
        unit: l.unit,
        correction_factor: Number(l.fc) || 1,
        quantities: l.q.slice(0, n).map((v) => (v === '' ? null : Number(v))),
      })),
    }
    const result = await ws.rpc('save_recipe', { p_recipe: payload }, D.id ? `Ficha ${name} atualizada.` : `Ficha ${name} cadastrada.`)
    setBusy(false)
    if (!result.ok) return setError(result.error ?? 'Erro ao salvar.')
    ws.setLanc(null)
  }

  function askDelete() {
    if (!D.id) return
    if (users.length) {
      ws.openModal(
        <CannotDeleteModal
          name={D.name}
          reasons={[`ingrediente em ${users.length} ${users.length === 1 ? 'ficha' : 'fichas'}: ${users.map((u) => u.name).join(', ')}`]}
          way="Tire este preparo dessas fichas antes."
        />,
      )
      return
    }
    const id = D.id
    ws.openModal(
      <ConfirmModal
        title={`Excluir ${D.name}`}
        text="A ficha será excluída de vez. Não dá para desfazer."
        button="Excluir ficha"
        onConfirm={async () => {
          const db = supabase
          if (!db) return
          const result = await ws.mutate(() => db.from('recipes').delete().eq('id', id), 'Ficha excluída.')
          if (!result.ok) return result.error
          ws.closeModal()
          ws.setLanc(null)
        }}
      />,
    )
  }

  const title = D.id ? D.name || 'Ficha técnica' : prato ? 'Nova ficha de prato' : 'Nova ficha de preparo'
  return (
    <>
      <div className="ovl sov" />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Ficha técnica">
        <div className="lhead">
          <div>
            <div className="eyebrow">Cadastros · ficha técnica</div>
            <h2>{title}</h2>
            <small>
              {prato
                ? 'Ingredientes e quantidades por tamanho. O custo usa o custo atual de cada insumo.'
                : 'Base feita na cozinha. O custo por unidade do rendimento entra nas fichas que usam este preparo.'}
            </small>
          </div>
          <button className="x" type="button" aria-label="Fechar" onClick={() => ws.setLanc(null)}>
            <X />
          </button>
        </div>
        <div className="lbody">
          <div className="form" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            <div className="f">
              <span className="flabel">Tipo</span>
              <Seg
                value={D.kind}
                onChange={(k) => {
                  if (k === 'prato' && users.length) return setError('Este preparo é usado em outras fichas e não pode virar prato.')
                  if (k === 'preparo') update({ kind: k, sizes: [D.sizes[0]], prices: [D.prices[0]], lines: D.lines.map((l) => ({ ...l, q: [l.q[0]] })) })
                  else update({ kind: k })
                }}
                options={[
                  ['prato', 'Prato'],
                  ['preparo', 'Preparo'],
                ]}
              />
            </div>
            <div className="f">
              <label htmlFor="fnm">Nome</label>
              <input id="fnm" value={D.name} placeholder={prato ? 'Ex.: Poke Perfeito' : 'Ex.: Molho tarê'} onChange={(e) => update({ name: e.target.value })} />
            </div>
            <div className="f">
              <label htmlFor="fcat">Categoria</label>
              <input id="fcat" list="fcats" value={D.category} placeholder={prato ? 'Ex.: Pokes da casa' : 'Ex.: Molhos'} onChange={(e) => update({ category: e.target.value })} />
              <datalist id="fcats">
                {cats.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          </div>
          {prato ? (
            <div className="f">
              <span className="flabel">Tamanhos</span>
              <div className="row">
                <div className="prchips">
                  {D.sizes.map((s, si) => (
                    <span key={s}>
                      {s}
                      {D.sizes.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remover tamanho ${s}`}
                          onClick={() =>
                            update({
                              sizes: D.sizes.filter((_, i) => i !== si),
                              prices: D.prices.filter((_, i) => i !== si),
                              lines: D.lines.map((l) => ({ ...l, q: l.q.filter((_, i) => i !== si) })),
                            })
                          }
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                <div className="rowin" style={{ maxWidth: 300 }}>
                  <input
                    value={sizeDraft}
                    placeholder={one && D.sizes[0] === 'Único' ? 'Ex.: Maninha (troca o Único)' : 'Novo tamanho'}
                    aria-label="Novo tamanho"
                    onChange={(e) => setSizeDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        addSize()
                      }
                    }}
                  />
                  <button type="button" className="btn sm" onClick={addSize}>
                    <Plus /> Tamanho
                  </button>
                </div>
              </div>
              <span className="hint">Cada tamanho tem a sua quantidade de cada ingrediente e o seu preço.</span>
            </div>
          ) : (
            <div className="form" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
              <div className="f">
                <label htmlFor="frd">Rende</label>
                <input id="frd" type="number" step="0.001" min="0" value={D.yieldQty} placeholder="Ex.: 2500" onChange={(e) => update({ yieldQty: e.target.value })} />
              </div>
              <div className="f">
                <label htmlFor="fru">Unidade</label>
                <select id="fru" value={D.yieldUnit} onChange={(e) => update({ yieldUnit: e.target.value as Draft['yieldUnit'] })}>
                  <option value="g">g</option>
                  <option value="ml">ml</option>
                  <option value="un">un</option>
                </select>
              </div>
              <div className="f">
                <label htmlFor="fval">Validade</label>
                <input id="fval" value={D.shelf} placeholder="Ex.: 2 dias" onChange={(e) => update({ shelf: e.target.value })} />
              </div>
              <div className="f">
                <label htmlFor="farm">Armazenamento</label>
                <select id="farm" value={D.storage} onChange={(e) => update({ storage: e.target.value })}>
                  {['Refrigeração', 'Freezer', 'Ambiente'].map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </div>
            </div>
          )}
          <div className="tablewrap">
            <table className="lines" style={{ minWidth: prato && !one ? 500 + n * 62 : 640 }}>
              <thead>
                <tr>
                  <th style={{ width: prato && !one ? '21%' : '40%' }}>Ingrediente</th>
                  {prato ? D.sizes.map((s) => <th key={s}>{one ? 'Quantidade' : s}</th>) : <th style={{ width: '13%' }}>Quantidade</th>}
                  <th style={{ width: '10%' }}>Unid.</th>
                  <th className="num" style={{ width: '5%' }} title="Fator de correção do insumo, já incluído no custo">
                    FC
                  </th>
                  {one && (
                    <th className="num" style={{ width: '13%' }}>
                      Custo
                    </th>
                  )}
                  <th />
                </tr>
              </thead>
              <tbody>
                {D.lines.map((l, index) => {
                  const uc = l.key ? unitCost(ctx, asLine(l, self), seen) : null
                  const units = uc ? unitsFor(uc.unit) : ['g']
                  const r = lineCost(ctx, asLine(l, self), 0, seen)
                  return (
                    <tr key={index}>
                      <td>
                        <select
                          aria-label={`Ingrediente ${index + 1}`}
                          value={l.key}
                          onChange={(e) => {
                            const u = unitsFor(unitFor(e.target.value))
                            setLine(index, { key: e.target.value, unit: u.includes('g') ? 'g' : u.includes('ml') ? 'ml' : u[0] })
                          }}
                        >
                          <option value="">Selecione</option>
                          {options.subs.length > 0 && (
                            <optgroup label="Subprodutos">
                              {options.subs
                                .filter((s) => s.active || `p:${s.id}` === l.key)
                                .map((s) => (
                                  <option key={s.id} value={`p:${s.id}`}>
                                    {s.name}
                                  </option>
                                ))}
                            </optgroup>
                          )}
                          {options.preps.length > 0 && (
                            <optgroup label="Preparos">
                              {options.preps.map((f) => (
                                <option key={f.id} value={`f:${f.id}`}>
                                  {f.name}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {CATEGORY_ORDER.map((c) => {
                            const list = options.insumos.filter((i) => i.category === c && (i.active || `p:${i.id}` === l.key))
                            if (!list.length) return null
                            return (
                              <optgroup key={c} label={`Insumos · ${CATEGORY_LABEL[c]}`}>
                                {list.map((i) => (
                                  <option key={i.id} value={`p:${i.id}`}>
                                    {i.name}
                                  </option>
                                ))}
                              </optgroup>
                            )
                          })}
                        </select>
                      </td>
                      {D.sizes.slice(0, n).map((s, si) => (
                        <td key={s}>
                          <input
                            style={{ minWidth: 52 }}
                            type="number"
                            step="0.001"
                            min="0"
                            value={l.q[si] ?? ''}
                            aria-label={`Quantidade ${index + 1}${prato && !one ? ` ${s}` : ''}`}
                            onChange={(e) => setLine(index, { q: l.q.map((v, i) => (i === si ? e.target.value : v)) })}
                          />
                        </td>
                      ))}
                      <td>
                        <select aria-label={`Unidade ${index + 1}`} value={units.includes(l.unit) ? l.unit : units[0]} onChange={(e) => setLine(index, { unit: e.target.value })}>
                          {units.map((u) => (
                            <option key={u} value={u}>
                              {unitLabel(u)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="num">
                        {Number(l.fc) !== 1 ? (
                          <input
                            type="number"
                            step="0.01"
                            min="1"
                            value={l.fc}
                            style={{ width: 64 }}
                            title="FC desta linha (fichas antigas). O FC agora fica no cadastro do insumo."
                            aria-label={`Fator de correção da linha ${index + 1}`}
                            onChange={(e) => setLine(index, { fc: e.target.value })}
                          />
                        ) : uc && uc.correction !== 1 ? (
                          <span title="Fator de correção do cadastro do insumo, já incluído no custo">{num(uc.correction, 2)}</span>
                        ) : (
                          <span className="hint">-</span>
                        )}
                      </td>
                      {one && <td className="num">{!l.key || !Number(l.q[0]) ? '-' : r.bad ? 'Conferir' : brl(r.cost)}</td>}
                      <td className="del">
                        <button
                          type="button"
                          aria-label={`Remover ingrediente ${index + 1}`}
                          disabled={D.lines.length < 2}
                          onClick={() => update({ lines: D.lines.filter((_, i) => i !== index) })}
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4 + n + (one ? 1 : 0)}>
                    <button className="btn sm ghost" type="button" onClick={() => update({ lines: [...D.lines, { key: '', unit: 'g', fc: '1', q: D.sizes.map(() => '') }] })}>
                      <Plus /> Adicionar ingrediente
                    </button>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="tablewrap">
            <table style={{ minWidth: prato ? 420 + n * 90 : 420 }}>
              <thead>
                <tr>
                  <th />
                  {prato ? D.sizes.map((s) => <th key={s} className="num">{one ? '' : s}</th>) : <th className="num" />}
                </tr>
              </thead>
              <tbody>
                {prato && (
                  <>
                    <tr>
                      <td className="t">
                        Ingredientes <span className="hint">(sem embalagem)</span>
                      </td>
                      {costs.map((c, i) => (
                        <td key={i} className="num">
                          {c.bad ? '-' : brl(c.ingredients)}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="t">Embalagens</td>
                      {costs.map((c, i) => (
                        <td key={i} className="num">
                          {c.bad ? '-' : c.packaging ? brl(c.packaging) : '-'}
                        </td>
                      ))}
                    </tr>
                  </>
                )}
                <tr>
                  <td className="t">Custo total</td>
                  {costs.map((c, i) => (
                    <td key={i} className="num">
                      <b style={{ fontWeight: 600 }}>{c.bad ? 'Conferir' : brl(c.total)}</b>
                    </td>
                  ))}
                </tr>
                {prato ? (
                  <>
                    <tr>
                      <td className="t">Preço de venda</td>
                      {D.sizes.map((s, si) => (
                        <td key={s} className="num">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="R$"
                            aria-label={`Preço ${s}`}
                            style={{ width: 96, textAlign: 'right' }}
                            value={D.prices[si] ?? ''}
                            onChange={(e) => update({ prices: D.prices.map((v, i) => (i === si ? e.target.value : v)) })}
                          />
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="t">
                        CMV <span className="hint">(ingredientes ÷ preço · meta {num(ws.cmvTarget, 1)}%)</span>
                      </td>
                      {costs.map((c, i) => {
                        const p = Number(D.prices[i]) || 0
                        return (
                          <td key={i} className="num">
                            {p && !c.bad ? <span className={`pill p-${cmvStatus(c.ingredients, p, ws.cmvTarget).tone}`}>{pctv((c.ingredients / p) * 100)}</span> : '-'}
                          </td>
                        )
                      })}
                    </tr>
                    <tr>
                      <td className="t">
                        Custo-alvo <span className="hint">(preço × meta)</span>
                      </td>
                      {D.prices.map((v, i) => (
                        <td key={i} className="num">
                          {Number(v) > 0 ? brl((Number(v) * ws.cmvTarget) / 100) : '-'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="t">
                        Margem de contribuição <span className="hint">(preço − custo total)</span>
                      </td>
                      {costs.map((c, i) => {
                        const p = Number(D.prices[i]) || 0
                        return (
                          <td key={i} className="num">
                            {p && !c.bad ? brl(p - c.total) : '-'}
                          </td>
                        )
                      })}
                    </tr>
                  </>
                ) : (
                  <tr>
                    <td className="t">Custo por unidade do rendimento</td>
                    <td className="num">
                      {(() => {
                        const big = bigUnit(D.yieldUnit)
                        const per = Number(D.yieldQty) > 0 ? costs[0].total / convert(Number(D.yieldQty), D.yieldUnit, big) : NaN
                        return Number.isFinite(per) && !costs[0].bad ? `${brl(per)} por ${unitLabel(big)}` : 'Informe o rendimento'
                      })()}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="f">
            <label htmlFor="fmodo">Modo de preparo e observações</label>
            <textarea id="fmodo" rows={3} placeholder="Opcional" value={D.notes} onChange={(e) => update({ notes: e.target.value })} />
          </div>
          {users.length > 0 && <p className="hint" style={{ margin: 0 }}>Usado em: {users.map((u) => u.name).join(', ')}. Mudanças aqui mudam o custo dessas fichas.</p>}
          {(bad || estimated) && (
            <p className="hint" style={{ margin: 0 }}>
              {bad ? 'Algum ingrediente está com unidade incompatível, sem custo ou é preparo sem rendimento: confira as linhas marcadas. ' : ''}
              {estimated ? 'Há subproduto ainda sem produção: o custo dele é estimado pelo custo do insumo ÷ rendimento.' : ''}
            </p>
          )}
          {error && <div className="hint err">{error}</div>}
        </div>
        <div className="lfoot">
          <div className="row">
            {D.id && (
              <button className="btn danger" type="button" onClick={askDelete}>
                Excluir
              </button>
            )}
            {D.id && (
              <button
                className="btn"
                type="button"
                onClick={() => {
                  update({ id: null, name: `${D.name} (cópia)` })
                  ws.toast('Cópia criada. Ajuste e salve.')
                }}
              >
                Duplicar
              </button>
            )}
          </div>
          <button className="btn pri" type="button" disabled={busy} onClick={() => void save()}>
            <Save /> {D.id ? 'Salvar ficha' : 'Cadastrar ficha'}
          </button>
        </div>
      </aside>
    </>
  )
}
