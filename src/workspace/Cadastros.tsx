import { useState } from 'react'
import { Pencil, Plus, Save, Search } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { brl, num, pct, plural, slugify } from '../lib/format'
import type { Protein, StockCategory, StockUnit } from '../types'
import { useWs } from './context'
import { CATEGORY_LABEL, CATEGORY_ORDER, subStats } from './derive'
import { LocationOptions } from './common'
import { CannotDeleteModal, ConfirmModal, Empty, Modal, PageHead, Seg, Switch, useSort } from './ui'

const UNITS: StockUnit[] = ['kg', 'g', 'l', 'ml', 'un']
const unitText = (u: string) => (u === 'l' ? 'L' : u)

function usageReasons(ws: ReturnType<typeof useWs>, item: Protein) {
  const reasons: string[] = []
  const moves = ws.movements.filter((m) => m.item_id === item.id).length
  const lots = ws.batches.filter((b) => (item.kind === 'subproduto' ? b.subproduct_id === item.id : b.protein_id === item.id)).length
  const fichas = ws.fichas.filter((f) => ws.fichaItems.some((l) => l.recipe_id === f.id && l.protein_id === item.id))
  if (moves) reasons.push(plural(moves, 'movimentação', 'movimentações'))
  if (lots) reasons.push(plural(lots, 'lote de produção', 'lotes de produção'))
  if (fichas.length)
    reasons.push(
      `ingrediente em ${plural(fichas.length, 'ficha', 'fichas')} (${fichas
        .slice(0, 3)
        .map((f) => f.name)
        .join(', ')}${fichas.length > 3 ? '…' : ''})`,
    )
  return reasons
}

function askDelete(ws: ReturnType<typeof useWs>, item: Protein, reopen: () => void) {
  const label = item.kind === 'subproduto' ? 'subproduto' : 'insumo'
  const reasons = usageReasons(ws, item)
  const balance = ws.balance(item.id)
  const way =
    Math.abs(balance) > 1e-9
      ? `Para tirar de uso: zere o saldo (${num(balance, 3)} ${unitText(item.unit)}) com saída ou auditoria, depois desligue “${
          item.kind === 'subproduto' ? 'Subproduto' : 'Insumo'
        } ativo”. O histórico continua.`
      : `Para tirar de uso, desligue “${item.kind === 'subproduto' ? 'Subproduto' : 'Insumo'} ativo” e salve. O histórico continua.`
  if (reasons.length) {
    ws.openModal(<CannotDeleteModal name={item.name} reasons={reasons} way={way} onBack={reopen} />)
    return
  }
  ws.openModal(
    <ConfirmModal
      title={`Excluir ${item.name}`}
      text={`O ${label} nunca foi movimentado, então pode ser excluído de vez. Não dá para desfazer.`}
      button={`Excluir ${label}`}
      onConfirm={async () => {
        const result = await ws.mutate(
          () => supabase!.from('proteins').delete().eq('id', item.id),
          `${item.name} excluído.`,
          (code, message) =>
            code === '23503' ? 'Não dá para excluir: já existe lançamento, lote ou ficha usando este item. Desative em vez de excluir.' : message,
        )
        if (!result.ok) return result.error
        ws.closeModal()
      }}
    />,
  )
}

// ---------------------------------------------------------------------------
// Insumos

export function InsumosView() {
  const ws = useWs()
  const [cat, setCat] = useState<string>('todas')
  const [search, setSearch] = useState('')
  const insumos = ws.items.filter((i) => i.kind === 'insumo')
  const cats = CATEGORY_ORDER.filter((c) => insumos.some((i) => i.category === c))
  const list = insumos
    .filter((i) => (cat === 'todas' || i.category === cat) && i.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }))
  const { sorted, th } = useSort(list, {
    n: (i) => i.name,
    c: (i) => CATEGORY_LABEL[i.category],
    u: (i) => i.unit,
    l: (i) => ws.locationName(i.default_location_id),
    cu: (i) => i.cost,
    m: (i) => i.min_stock_kg,
    mt: (i) => i.target_yield,
  })
  const noDest = insumos.filter((i) => i.active && i.category === 'proteinas' && ws.subsOf(i.id).length === 0)

  return (
    <>
      <PageHead
        eyebrow="Cadastros"
        title="Insumos"
        lead="Tudo o que é comprado. Proteínas podem virar subprodutos na produção; o resto vai para o balcão como entrou."
        right={
          <button className="btn pri" type="button" onClick={() => ws.openModal(<InsumoModal />)}>
            <Plus /> Novo insumo
          </button>
        }
      />
      <div className="bar">
        <Seg
          value={cat}
          onChange={setCat}
          options={[['todas', 'Todas'], ...cats.map((c) => [c, CATEGORY_LABEL[c]] as [string, string])]}
        />
        <label className="search">
          <Search size={14} />
          <input placeholder="Buscar insumo..." value={search} aria-label="Buscar insumo" onChange={(e) => setSearch(e.target.value)} />
        </label>
      </div>
      {sorted.length ? (
        <div className="tablewrap">
          <table style={{ minWidth: 1080 }}>
            <thead>
              <tr>
                {th('n', 'Insumo')}
                {th('c', 'Categoria')}
                {th('u', 'Unidade')}
                <th>Compra</th>
                {ws.multi && th('l', 'Estoque padrão')}
                {ws.showCosts && th('cu', 'Custo', { num: true, numericDefault: true })}
                {th('m', 'Mínimo', { num: true, numericDefault: true })}
                {ws.showCosts && th('mt', 'Meta rend.', { num: true, numericDefault: true })}
                <th>Subprodutos</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sorted.map((i) => {
                const subs = ws.subsOf(i.id)
                return (
                  <tr key={i.id} className={i.active ? '' : 'off'}>
                    <td className="t">
                      <b style={{ fontWeight: 600 }}>{i.name}</b>
                      {i.notes && <span className="kind">{i.notes}</span>}
                    </td>
                    <td>{CATEGORY_LABEL[i.category] ?? i.category}</td>
                    <td>{unitText(i.unit)}</td>
                    <td>
                      {i.purchase_unit && i.purchase_factor !== 1
                        ? `${i.purchase_unit} = ${num(i.purchase_factor)} ${unitText(i.unit)}`
                        : i.purchase_unit || unitText(i.unit)}
                    </td>
                    {ws.multi && <td className="t">{i.stock_controlled ? ws.locationName(i.default_location_id) : '-'}</td>}
                    {ws.showCosts && <td className="num">{i.cost != null ? brl(i.cost) : '-'}</td>}
                    <td className="num">{i.min_stock_kg == null ? '-' : `${num(i.min_stock_kg)} ${unitText(i.unit)}`}</td>
                    {ws.showCosts && <td className="num">{i.category === 'proteinas' ? pct(i.target_yield) : '-'}</td>}
                    <td>
                      {!i.stock_controlled ? (
                        <span className="pill p-none">Fora do estoque</span>
                      ) : i.category !== 'proteinas' && !subs.length ? (
                        <span className="hint">-</span>
                      ) : subs.length === 1 ? (
                        subs[0].name
                      ) : subs.length > 1 ? (
                        <span title={subs.map((s) => s.name).join(', ')}>{plural(subs.length, 'subproduto', 'subprodutos')}</span>
                      ) : (
                        <span className="hint">Nenhum (vai direto)</span>
                      )}
                    </td>
                    <td>
                      <span className={`pill ${i.active ? 'p-ok' : 'p-none'}`}>{i.active ? 'Ativo' : 'Inativo'}</span>
                    </td>
                    <td>
                      <div className="tact">
                        <button type="button" aria-label={`Editar ${i.name}`} onClick={() => ws.openModal(<InsumoModal item={i} />)}>
                          <Pencil />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>{insumos.length ? 'Nenhum insumo encontrado.' : 'Nenhum insumo cadastrado ainda.'}</Empty>
      )}
      {noDest.length > 0 && (
        <p className="hint" style={{ margin: 0 }}>
          Proteínas sem subproduto vinculado vão direto para o balcão: {noDest.map((i) => i.name).join(', ')}. Para passarem pela
          produção, vincule um subproduto no cadastro.
        </p>
      )}
    </>
  )
}

type Link = { id: string | null; name: string }

export function InsumoModal({ item }: { item?: Protein }) {
  const ws = useWs()
  const [name, setName] = useState(item?.name ?? '')
  const [category, setCategory] = useState<StockCategory>(item?.category ?? 'proteinas')
  const [unit, setUnit] = useState<StockUnit>(item?.unit ?? 'kg')
  const [purchaseUnit, setPurchaseUnit] = useState(item?.purchase_unit ?? '')
  const [factor, setFactor] = useState(String(item?.purchase_factor ?? 1))
  const [cost, setCost] = useState(item?.cost != null ? String(item.cost) : '')
  const [fc, setFc] = useState(String(item?.correction_factor ?? 1))
  const [min, setMin] = useState(item?.min_stock_kg != null ? String(item.min_stock_kg) : '')
  const [loc, setLoc] = useState(item?.default_location_id ?? ws.activeLocations[0]?.id ?? '')
  const [target, setTarget] = useState(item?.target_yield != null ? String(item.target_yield) : '')
  const [controlled, setControlled] = useState(item?.stock_controlled ?? true)
  const [active, setActive] = useState(item?.active ?? true)
  const [notes, setNotes] = useState(item?.notes ?? '')
  const initialLinks: Link[] = item ? ws.subsOf(item.id).map((s) => ({ id: s.id, name: s.name })) : []
  const [links, setLinks] = useState<Link[]>(initialLinks)
  const [linkOn, setLinkOn] = useState(initialLinks.length > 0)
  const [pick, setPick] = useState('')
  const [newSub, setNewSub] = useState('')
  const [linkErr, setLinkErr] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const isProt = category === 'proteinas'
  const usedLinks = item
    ? links.filter((l) => l.id && ws.batches.some((b) => b.protein_id === item.id && b.subproduct_id === l.id))
    : []
  const existingSubs = ws.items.filter((i) => i.kind === 'subproduto' && i.active)

  const has = (n: string) => links.some((l) => l.name.toLowerCase() === n.toLowerCase())

  async function save() {
    if (!supabase) return
    const db = supabase
    if (!ws.can('insumos')) return setError('Só quem tem acesso a Cadastros › Insumos pode mudar.')
    const clean = name.trim()
    if (!clean) return setError('Dê um nome ao insumo.')
    if (active && ws.items.some((o) => o.id !== item?.id && o.active && o.name.toLowerCase() === clean.toLowerCase()))
      return setError('Já existe um item ativo com esse nome.')
    if (!(Number(factor) > 0)) return setError('A conversão da unidade de compra precisa ser maior que zero.')
    if (!(Number(fc) >= 1)) return setError('O fator de correção precisa ser 1 ou mais (1 = sem perda).')
    if (ws.showCosts && cost !== '' && !(Number(cost) > 0)) return setError('O custo precisa ser maior que zero.')
    if (ws.showCosts && isProt && target !== '' && !(Number(target) > 0 && Number(target) <= 100))
      return setError('A meta de rendimento vai de 1% a 100%.')

    const patch: Record<string, unknown> = {
      name: clean,
      category,
      unit,
      purchase_unit: purchaseUnit.trim() || null,
      purchase_factor: Number(factor),
      correction_factor: Number(fc),
      min_stock_kg: min === '' ? null : Number(min),
      default_location_id: loc || null,
      stock_controlled: controlled,
      notes: notes.trim() || null,
    }
    if (ws.showCosts) {
      patch.cost = cost === '' ? null : Number(cost)
      patch.target_yield = isProt && target !== '' ? Number(target) : isProt ? null : (item?.target_yield ?? null)
    }
    if (item) patch.active = active

    setBusy(true)
    let id = item?.id
    if (item) {
      const { error: err } = await db.from('proteins').update(patch).eq('id', item.id)
      if (err) {
        setBusy(false)
        return setError(err.message)
      }
    } else {
      const { data, error: err } = await db
        .from('proteins')
        .insert({ ...patch, kind: 'insumo', slug: `${slugify(clean)}-${Date.now()}` })
        .select('id')
        .single()
      if (err || !data) {
        setBusy(false)
        return setError(err?.message ?? 'Não foi possível cadastrar.')
      }
      id = data.id as string
    }

    // vínculos com subprodutos
    const finalLinks = isProt && linkOn ? links : []
    const keep = new Set(finalLinks.filter((l) => l.id).map((l) => l.id as string))
    const removed = initialLinks.filter((l) => l.id && !keep.has(l.id))
    for (const r of removed) {
      await db.from('subproduct_sources').delete().eq('subproduct_id', r.id as string).eq('insumo_id', id as string)
    }
    for (const l of finalLinks) {
      let subId = l.id
      if (!subId) {
        const { data, error: err } = await db
          .from('proteins')
          .insert({
            name: l.name,
            slug: `${slugify(l.name)}-${Date.now()}`,
            kind: 'subproduto',
            category: 'proteinas',
            unit: 'kg',
            default_location_id: loc || null,
          })
          .select('id')
          .single()
        if (err || !data) {
          setBusy(false)
          return setError(err?.message ?? 'Não foi possível criar o subproduto.')
        }
        subId = data.id as string
      }
      if (!initialLinks.some((x) => x.id === subId)) {
        const { error: err } = await db.from('subproduct_sources').insert({ subproduct_id: subId, insumo_id: id })
        if (err && err.code !== '23505') {
          setBusy(false)
          return setError(err.message)
        }
      }
    }
    setBusy(false)
    ws.toast(item ? `${clean} atualizado.` : `${clean} cadastrado.`)
    ws.closeModal()
    await ws.reload()
  }

  return (
    <Modal
      title={item ? item.name : 'Novo insumo'}
      sub="Cadastros · insumo"
      footer={
        <>
          {item && ws.can('insumos') && (
            <button
              className="btn danger"
              type="button"
              style={{ marginRight: 'auto' }}
              onClick={() => askDelete(ws, item, () => ws.openModal(<InsumoModal item={item} />))}
            >
              Excluir insumo
            </button>
          )}
          <button className="btn" type="button" onClick={ws.closeModal}>
            Cancelar
          </button>
          <button className="btn pri" type="button" disabled={busy} onClick={() => void save()}>
            <Save /> {item ? 'Salvar' : 'Cadastrar'}
          </button>
        </>
      }
    >
      <div className="form">
        <div className="f full">
          <label htmlFor="pn">Nome</label>
          <input id="pn" value={name} placeholder="Ex.: Salmão fresco" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="f">
          <label htmlFor="pc">Categoria</label>
          <select id="pc" value={category} onChange={(e) => setCategory(e.target.value as StockCategory)}>
            {CATEGORY_ORDER.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </div>
        <div className="f">
          <label htmlFor="pu">Unidade de estoque</label>
          <select id="pu" value={unit} onChange={(e) => setUnit(e.target.value as StockUnit)}>
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {unitText(u)}
              </option>
            ))}
          </select>
        </div>
        <div className="f">
          <label htmlFor="puc">Unidade de compra</label>
          <input id="puc" value={purchaseUnit} placeholder="Ex.: cx 12kg (vazio = mesma)" onChange={(e) => setPurchaseUnit(e.target.value)} />
        </div>
        <div className="f">
          <label htmlFor="pf">1 unidade de compra = ({unitText(unit)})</label>
          <input id="pf" type="number" step="0.01" min="0" value={factor} onChange={(e) => setFactor(e.target.value)} />
        </div>
        {ws.showCosts && (
          <div className="f">
            <label htmlFor="pcu">Custo por {unitText(unit)}</label>
            <input id="pcu" type="number" step="0.01" min="0" value={cost} onChange={(e) => setCost(e.target.value)} />
          </div>
        )}
        <div className="f">
          <label htmlFor="pfc">Fator de correção (FC)</label>
          <input
            id="pfc"
            type="number"
            step="0.01"
            min="1"
            value={fc}
            title="Perda no pré-preparo: 1,1 = compra 1,1 kg para aproveitar 1 kg. Entra no custo das fichas, não no estoque."
            onChange={(e) => setFc(e.target.value)}
          />
        </div>
        <div className="f">
          <label htmlFor="pm">Estoque mínimo ({unitText(unit)})</label>
          <input id="pm" type="number" step="0.01" min="0" value={min} onChange={(e) => setMin(e.target.value)} />
        </div>
        {ws.multi && controlled && (
          <div className="f">
            <label htmlFor="ploc">Estoque padrão</label>
            <select id="ploc" value={loc} onChange={(e) => setLoc(e.target.value)}>
              <LocationOptions current={loc} />
            </select>
          </div>
        )}
        {ws.showCosts && isProt && (
          <div className="f">
            <label htmlFor="pmt">Meta de rendimento (%)</label>
            <input id="pmt" type="number" min="0" max="100" value={target} onChange={(e) => setTarget(e.target.value)} />
          </div>
        )}
        <div className="f full">
          <label htmlFor="pnotes">Observação</label>
          <input id="pnotes" value={notes} placeholder="Opcional" onChange={(e) => setNotes(e.target.value)} />
        </div>
      </div>
      <div className="f">
        <Switch checked={controlled} onChange={setControlled} label="Controla estoque" />
        <span className="hint">Desligado: fica no cadastro e nas fichas, mas fora do estoque (ex.: hortifruti comprado no dia).</span>
      </div>
      {isProt && (
        <div className="f">
          <Switch
            checked={linkOn}
            onChange={setLinkOn}
            disabled={linkOn && usedLinks.length > 0}
            label="Vincular subprodutos"
          />
          <span className="hint">
            {usedLinks.length && linkOn
              ? `Não dá para desativar: ${usedLinks.map((s) => s.name).join(', ')} já ${usedLinks.length === 1 ? 'tem' : 'têm'} lotes de produção.`
              : linkOn
                ? 'Passa pela produção e vira o subproduto escolhido.'
                : 'Desativado: o insumo vai direto para o balcão.'}
          </span>
          {linkOn && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
              <div className="prchips">
                {links.map((l, index) => (
                  <span key={`${l.id}-${l.name}`}>
                    {l.name} <em className="hint" style={{ fontStyle: 'normal' }}>· {l.id ? 'existente' : 'novo'}</em>
                    {!usedLinks.includes(l) && (
                      <button type="button" aria-label={`Remover ${l.name}`} onClick={() => setLinks(links.filter((_, i) => i !== index))}>
                        ×
                      </button>
                    )}
                  </span>
                ))}
              </div>
              <div className="pradd">
                <div className="f">
                  <label htmlFor="npsel">Vincular subproduto que já existe</label>
                  <div className="rowin">
                    <select id="npsel" value={pick} onChange={(e) => setPick(e.target.value)}>
                      <option value="">Selecione</option>
                      {existingSubs.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                          {ws.sourcesOf(s.id).length ? ` (de ${ws.sourcesOf(s.id).map((o) => o.name).join(', ')})` : ''}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => {
                        setLinkErr('')
                        const s = ws.item(pick)
                        if (!s) return
                        if (has(s.name)) return setLinkErr('Esse subproduto já está na lista.')
                        setLinks([...links, { id: s.id, name: s.name }])
                        setPick('')
                      }}
                    >
                      Vincular
                    </button>
                  </div>
                </div>
                <div className="f">
                  <label htmlFor="npnew">Ou criar subproduto novo</label>
                  <div className="rowin">
                    <input id="npnew" placeholder="Ex.: Salmão cortado" value={newSub} onChange={(e) => setNewSub(e.target.value)} />
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => {
                        setLinkErr('')
                        const v = newSub.trim()
                        if (!v) return
                        if (has(v)) return setLinkErr('Esse subproduto já está na lista.')
                        const existing = existingSubs.find((s) => s.name.toLowerCase() === v.toLowerCase())
                        if (existing) return setLinkErr(`Já existe o subproduto “${existing.name}”. Use “Vincular subproduto que já existe”.`)
                        setLinks([...links, { id: null, name: v }])
                        setNewSub('')
                      }}
                    >
                      <Plus /> Criar
                    </button>
                  </div>
                </div>
              </div>
              {linkErr && <div className="hint err">{linkErr}</div>}
            </div>
          )}
        </div>
      )}
      {item && (
        <div className="f">
          <Switch checked={active} onChange={setActive} label="Insumo ativo" />
          <span className="hint">Inativo some das entradas, estoques e produção. O histórico continua.</span>
        </div>
      )}
      {error && <div className="hint err">{error}</div>}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Subprodutos

export function SubprodutosView() {
  const ws = useWs()
  const subs = ws.items
    .filter((i) => i.kind === 'subproduto')
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }))
  const { sorted, th } = useSort(subs, {
    n: (s) => s.name,
    o: (s) => ws.sourcesOf(s.id).map((o) => o.name).join(', '),
    l: (s) => subStats(ws, s.id).count,
    r: (s) => subStats(ws, s.id).yieldPct,
    c: (s) => s.cost ?? ws.costCtx.estimateSubproduct(s.id),
    m: (s) => s.min_stock_kg,
    sa: (s) => ws.balance(s.id),
  })
  return (
    <>
      <PageHead
        eyebrow="Cadastros"
        title="Subprodutos"
        lead="O que sai da produção a partir de uma proteína, já limpo, cortado ou cozido. Tem estoque próprio e sai por saída para o balcão."
        right={
          <button className="btn pri" type="button" onClick={() => ws.openModal(<SubprodutoModal />)}>
            <Plus /> Novo subproduto
          </button>
        }
      />
      {sorted.length ? (
        <div className="tablewrap">
          <table style={{ minWidth: 900 }}>
            <thead>
              <tr>
                {th('n', 'Subproduto')}
                {th('o', 'Insumo')}
                {th('l', 'Lotes', { num: true, numericDefault: true })}
                {th('r', 'Rend. médio', { num: true, numericDefault: true })}
                {ws.showCosts && th('c', 'Custo médio/kg', { num: true, numericDefault: true })}
                {th('m', 'Mínimo', { num: true, numericDefault: true })}
                {th('sa', 'Saldo', { num: true, numericDefault: true })}
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sorted.map((s) => {
                const stats = subStats(ws, s.id)
                const estimate = s.cost == null ? ws.costCtx.estimateSubproduct(s.id) : null
                return (
                  <tr key={s.id} className={s.active ? '' : 'off'}>
                    <td className="t">
                      <b style={{ fontWeight: 600 }}>{s.name}</b>
                    </td>
                    <td className="t">{ws.sourcesOf(s.id).map((o) => o.name).join(', ') || '-'}</td>
                    <td className="num">{stats.count}</td>
                    <td className="num">{pct(stats.yieldPct)}</td>
                    {ws.showCosts && (
                      <td className="num">{s.cost != null ? brl(s.cost) : estimate != null ? `${brl(estimate)}*` : '-'}</td>
                    )}
                    <td className="num">{s.min_stock_kg == null ? '-' : `${num(s.min_stock_kg)} kg`}</td>
                    <td className="num">{num(ws.balance(s.id), 3)} kg</td>
                    <td>
                      <span className={`pill ${s.active ? 'p-ok' : 'p-none'}`}>{s.active ? 'Ativo' : 'Inativo'}</span>
                    </td>
                    <td>
                      <div className="tact">
                        <button type="button" aria-label={`Editar ${s.name}`} onClick={() => ws.openModal(<SubprodutoModal item={s} />)}>
                          <Pencil />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>Nenhum subproduto ainda.</Empty>
      )}
      <p className="hint" style={{ margin: 0 }}>
        O custo médio/kg é o custo médio ponderado das produções. * Estimado (custo do insumo ÷ rendimento) enquanto não houver produção.
      </p>
    </>
  )
}

export function SubprodutoModal({ item }: { item?: Protein }) {
  const ws = useWs()
  const prots = ws.items.filter((i) => i.active && i.kind === 'insumo' && i.category === 'proteinas')
  const sources = item ? ws.sourcesOf(item.id) : []
  const [name, setName] = useState(item?.name ?? '')
  const [origin, setOrigin] = useState(sources[0]?.id ?? '')
  const [min, setMin] = useState(item?.min_stock_kg != null ? String(item.min_stock_kg) : '')
  const [loc, setLoc] = useState(item?.default_location_id ?? ws.activeLocations[0]?.id ?? '')
  const [active, setActive] = useState(item?.active ?? true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    if (!supabase) return
    const db = supabase
    if (!ws.can('subprodutos')) return setError('Só quem tem acesso a Cadastros › Subprodutos pode mudar.')
    const clean = name.trim()
    if (!clean) return setError('Dê um nome ao subproduto.')
    if (!origin) return setError('Escolha de qual insumo ele vem.')
    if (active && ws.items.some((o) => o.id !== item?.id && o.active && o.name.toLowerCase() === clean.toLowerCase()))
      return setError('Já existe um item ativo com esse nome.')
    const patch: Record<string, unknown> = { name: clean, min_stock_kg: min === '' ? null : Number(min), default_location_id: loc || null }
    setBusy(true)
    let id = item?.id
    if (item) {
      const { error: err } = await db.from('proteins').update({ ...patch, active }).eq('id', item.id)
      if (err) {
        setBusy(false)
        return setError(err.message)
      }
    } else {
      const { data, error: err } = await db
        .from('proteins')
        .insert({ ...patch, kind: 'subproduto', category: 'proteinas', unit: 'kg', slug: `${slugify(clean)}-${Date.now()}` })
        .select('id')
        .single()
      if (err || !data) {
        setBusy(false)
        return setError(err?.message ?? 'Não foi possível cadastrar.')
      }
      id = data.id as string
    }
    if (!sources.some((s) => s.id === origin)) {
      if (sources[0]) await db.from('subproduct_sources').delete().eq('subproduct_id', id as string).eq('insumo_id', sources[0].id)
      const { error: err } = await db.from('subproduct_sources').insert({ subproduct_id: id, insumo_id: origin })
      if (err && err.code !== '23505') {
        setBusy(false)
        return setError(err.message)
      }
    }
    setBusy(false)
    ws.toast(item ? `${clean} atualizado.` : `${clean} cadastrado, vindo de ${ws.item(origin)?.name}.`)
    ws.closeModal()
    await ws.reload()
  }

  return (
    <Modal
      title={item ? item.name : 'Novo subproduto'}
      sub="Cadastros · subproduto"
      footer={
        <>
          {item && ws.can('subprodutos') && (
            <button
              className="btn danger"
              type="button"
              style={{ marginRight: 'auto' }}
              onClick={() => askDelete(ws, item, () => ws.openModal(<SubprodutoModal item={item} />))}
            >
              Excluir subproduto
            </button>
          )}
          <button className="btn" type="button" onClick={ws.closeModal}>
            Cancelar
          </button>
          <button className="btn pri" type="button" disabled={busy} onClick={() => void save()}>
            <Save /> {item ? 'Salvar' : 'Cadastrar'}
          </button>
        </>
      }
    >
      <div className="form">
        <div className="f full">
          <label htmlFor="sn">Nome</label>
          <input id="sn" value={name} placeholder="Ex.: Atum em cubos" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="f">
          <label htmlFor="so">Insumo</label>
          <select id="so" value={origin} onChange={(e) => setOrigin(e.target.value)}>
            <option value="">Selecione</option>
            {prots.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="f">
          <label htmlFor="sm">Estoque mínimo (kg)</label>
          <input id="sm" type="number" step="0.01" min="0" value={min} onChange={(e) => setMin(e.target.value)} />
        </div>
        {ws.multi && (
          <div className="f">
            <label htmlFor="sloc">Estoque padrão</label>
            <select id="sloc" value={loc} onChange={(e) => setLoc(e.target.value)}>
              <LocationOptions current={loc} />
            </select>
          </div>
        )}
      </div>
      {sources.length > 1 && (
        <p className="hint" style={{ margin: 0 }}>
          Também vem de: {sources.slice(1).map((s) => s.name).join(', ')}. Para mudar isso, edite o insumo.
        </p>
      )}
      {item && (
        <div className="f">
          <Switch checked={active} onChange={setActive} label="Subproduto ativo" />
          <span className="hint">Inativo some da produção e da saída. O histórico continua.</span>
        </div>
      )}
      <p className="hint" style={{ margin: 0 }}>
        Unidade: kg. O custo do subproduto é calculado pela produção: custo do insumo ÷ rendimento do lote.
      </p>
      {error && <div className="hint err">{error}</div>}
    </Modal>
  )
}
