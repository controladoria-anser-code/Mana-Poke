import { useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, ArrowRight, ClipboardCheck, Plus, Scissors, Search } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { brl, dateTime, num } from '../lib/format'
import type { Movement, Protein } from '../types'
import { useWs } from './context'
import { CATEGORY_LABEL, CATEGORY_ORDER, MOVEMENT_LABEL, MOVEMENT_PILL, categoryName, controlled, stockStatus } from './derive'
import { AberturaBanner } from './common'
import { Empty, Modal, PageHead, Seg, useSort } from './ui'

const unitText = (u: string) => (u === 'l' ? 'L' : u)

export function EstoqueView() {
  const ws = useWs()
  const [tipo, setTipo] = useState<'todos' | 'insumo' | 'subproduto'>('todos')
  const [cat, setCat] = useState('todas')
  const [loc, setLoc] = useState('')
  const [search, setSearch] = useState('')
  const locs = ws.activeLocations
  const varios = ws.multi
  const eLoc = ws.location(loc) ? loc : ''

  const base = controlled(ws).filter(
    (x) =>
      (tipo === 'todos' || x.kind === tipo) &&
      (tipo === 'subproduto' || cat === 'todas' || (x.kind === 'insumo' && x.category === cat) || (x.kind === 'subproduto' && tipo === 'todos' && cat === 'proteinas')) &&
      (!eLoc || x.default_location_id === eLoc || Math.abs(ws.balance(x.id, eLoc)) > 1e-9),
  )
  const list = base.filter((x) => x.name.toLowerCase().includes(search.toLowerCase()))
  const cats = CATEGORY_ORDER.filter((c) => controlled(ws).some((i) => i.kind === 'insumo' && i.category === c))
  const { sorted, th } = useSort(
    list,
    {
      n: (x) => x.name,
      c: (x) => categoryName(x),
      t: (x) => (eLoc ? ws.balance(x.id, eLoc) : ws.balance(x.id)),
      m: (x) => x.min_stock_kg,
      ...Object.fromEntries(locs.map((l) => [`l-${l.id}`, (x: Protein) => ws.balance(x.id, l.id)])),
    },
    { key: 'n', dir: 1 },
  )
  const value = list.reduce((sum, x) => sum + Math.max(eLoc ? ws.balance(x.id, eLoc) : ws.balance(x.id), 0) * (x.cost ?? 0), 0)

  const qcell = (v: number, x: Protein, bold?: boolean) =>
    !bold && Math.abs(v) < 1e-9 ? (
      <td className="num">
        <span className="hint">-</span>
      </td>
    ) : (
      <td className={`num${ws.opened && v < 0 ? ' neg' : ''}`}>
        {bold ? <b style={{ fontWeight: 600 }}>{num(v, 3)}</b> : num(v, 3)} {unitText(x.unit)}
      </td>
    )

  return (
    <>
      <PageHead
        eyebrow="Operação"
        title="Estoque"
        lead="O que está na retaguarda agora. Clique num item para ver o histórico de entradas e saídas."
        right={
          <div className="row">
            {ws.can('recebimento') && (
              <button className="btn pri" type="button" onClick={() => ws.setLanc('entrada')}>
                <Plus /> Entrada
              </button>
            )}
            {ws.can('saida') && (
              <button className="btn" type="button" onClick={() => ws.setLanc('saida')}>
                <ArrowRight /> Saída
              </button>
            )}
            {ws.can('transferencia') && varios && (
              <button className="btn" type="button" onClick={() => ws.setLanc('transf')}>
                <ArrowLeftRight /> Transferência
              </button>
            )}
            {ws.can('producao') && (
              <button className="btn" type="button" onClick={() => ws.openProduction()}>
                <Scissors /> Produção
              </button>
            )}
            {ws.can('auditoria') && (
              <button className="btn" type="button" onClick={ws.startAuditAll}>
                <ClipboardCheck /> Contar todos
              </button>
            )}
          </div>
        }
      />
      <AberturaBanner />
      <div className="bar">
        <Seg
          value={tipo}
          onChange={setTipo}
          options={[
            ['todos', 'Tudo'],
            ['insumo', 'Insumos'],
            ['subproduto', 'Subprodutos'],
          ]}
        />
        {varios && (
          <Seg value={eLoc} onChange={setLoc} options={[['', 'Todos os estoques'], ...locs.map((l) => [l.id, l.name] as [string, string])]} />
        )}
      </div>
      <div className="bar">
        {tipo !== 'subproduto' ? (
          <Seg value={cat} onChange={setCat} options={[['todas', 'Todas'], ...cats.map((c) => [c, CATEGORY_LABEL[c]] as [string, string])]} />
        ) : (
          <span />
        )}
        <label className="search">
          <Search size={14} />
          <input placeholder="Buscar item..." value={search} aria-label="Buscar item" onChange={(e) => setSearch(e.target.value)} />
        </label>
      </div>
      {sorted.length ? (
        <>
          <div className="tablewrap">
            <table className="clickrows" style={{ minWidth: 640 + (eLoc ? 0 : locs.length * 110) }}>
              <thead>
                <tr>
                  {th('n', 'Item')}
                  {th('c', 'Categoria')}
                  {eLoc || !varios ? (
                    <>
                      {th('t', 'Em estoque', { num: true, numericDefault: true })}
                      {eLoc && varios && <th className="num">Total</th>}
                    </>
                  ) : (
                    <>
                      {locs.map((l) => th(`l-${l.id}`, l.name, { num: true, numericDefault: true }))}
                      {th('t', 'Total', { num: true, numericDefault: true })}
                    </>
                  )}
                  {th('m', 'Mínimo', { num: true, numericDefault: true })}
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sorted.map((x) => {
                  const total = ws.balance(x.id)
                  const status = stockStatus(total, x.min_stock_kg)
                  return (
                    <tr
                      key={x.id}
                      tabIndex={0}
                      aria-label={`Ver histórico de ${x.name}`}
                      onClick={() => ws.openModal(<ExtratoModal item={x} />)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') ws.openModal(<ExtratoModal item={x} />)
                      }}
                    >
                      <td className="t">
                        <b style={{ fontWeight: 600 }}>{x.name}</b>
                        {x.kind === 'subproduto' && <span className="kind">de {ws.sourcesOf(x.id).map((s) => s.name).join(', ') || '-'}</span>}
                      </td>
                      <td className="t">{categoryName(x)}</td>
                      {eLoc ? (
                        <>
                          {qcell(ws.balance(x.id, eLoc), x, true)}
                          {varios && qcell(total, x)}
                        </>
                      ) : varios ? (
                        <>
                          {locs.map((l) => (
                            <FragmentCell key={l.id}>{qcell(ws.balance(x.id, l.id), x)}</FragmentCell>
                          ))}
                          {qcell(total, x, true)}
                        </>
                      ) : (
                        qcell(total, x, true)
                      )}
                      <td className="num">{x.min_stock_kg == null ? '-' : `${num(x.min_stock_kg)} ${unitText(x.unit)}`}</td>
                      <td>
                        {!ws.opened ? (
                          <span className="hint">-</span>
                        ) : status.tone === 'zero' || status.tone === 'low' ? (
                          <span className={`pill ${status.pill}`}>{status.label}</span>
                        ) : (
                          <span className="hint">OK</span>
                        )}
                      </td>
                      <td className="num">
                        <span className="linkbtn">Histórico</span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="hint" style={{ margin: 0 }}>
            {sorted.length} {sorted.length === 1 ? 'item' : 'itens'}
            {ws.showCosts ? ` · valor ${brl(value)}${eLoc ? ' neste estoque' : ''}` : ''}. Mínimo e situação consideram o total de todos os
            estoques.
          </p>
        </>
      ) : (
        <Empty>Nenhum item encontrado.</Empty>
      )}
    </>
  )
}

function FragmentCell({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}

// ---------------------------------------------------------------------------
// Histórico (extrato) de um item

export function ExtratoModal({ item, location }: { item: Protein; location?: string }) {
  const ws = useWs()
  const [moves, setMoves] = useState<Movement[] | null>(null)
  const [lsel, setLsel] = useState(location ?? '')
  const varios = ws.multi

  useEffect(() => {
    let alive = true
    void (async () => {
      if (!supabase) return
      const rows: Movement[] = []
      for (let from = 0; ; from += 1000) {
        const { data } = await supabase
          .from('stock_movements_for_current_user')
          .select('*')
          .eq('item_id', item.id)
          .order('created_at', { ascending: true })
          .range(from, from + 999)
        rows.push(...((data ?? []) as Movement[]).map((m) => ({ ...m, quantity: Number(m.quantity), unit_cost: m.unit_cost == null ? null : Number(m.unit_cost) })))
        if (!data || data.length < 1000) break
      }
      if (alive) setMoves(rows)
    })()
    return () => {
      alive = false
    }
  }, [item.id])

  const locsX = useMemo(
    () =>
      [...new Set([item.default_location_id, ...ws.locationsOf(item.id), ...(moves ?? []).map((m) => m.location_id)])].filter(
        (l): l is string => !!l && !!ws.location(l),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [moves, item.id],
  )

  const lines = useMemo(() => {
    if (!moves) return []
    const filtered = moves.filter((m) => !lsel || m.location_id === lsel)
    let run = 0
    return filtered
      .map((m) => {
        if (!m.canceled_at) run += m.quantity
        return { m, saldo: run }
      })
      .reverse()
  }, [moves, lsel])

  const total = ws.balance(item.id)
  return (
    <Modal
      wide
      title={item.name}
      sub={`Histórico de movimentações · ${categoryName(item)} · ${unitText(item.unit)}`}
      footer={
        <>
          {ws.can('r-mov') && (
            <button
              className="btn"
              type="button"
              style={{ marginRight: 'auto' }}
              onClick={() => {
                ws.setMovItemFilter(item.id)
                ws.go('r-mov')
              }}
            >
              Corrigir lançamentos
            </button>
          )}
          <button className="btn" type="button" onClick={ws.closeModal}>
            Fechar
          </button>
        </>
      }
    >
      <div className="calc fit">
        {varios &&
          locsX.map((l) => (
            <div key={l}>
              <span>{ws.locationName(l)}</span>
              <b>
                {num(ws.balance(item.id, l), 3)} {unitText(item.unit)}
              </b>
            </div>
          ))}
        <div>
          <span>{varios ? 'Total' : 'Em estoque'}</span>
          <b>
            {num(total, 3)} {unitText(item.unit)}
          </b>
        </div>
        {ws.showCosts && (
          <div>
            <span>Valor</span>
            <b>{brl(Math.max(total, 0) * (item.cost ?? 0))}</b>
          </div>
        )}
      </div>
      {varios && locsX.length > 1 && (
        <div style={{ alignSelf: 'flex-start' }}>
          <Seg value={lsel} onChange={setLsel} options={[['', 'Todos'], ...locsX.map((l) => [l, ws.locationName(l)] as [string, string])]} />
        </div>
      )}
      {moves === null ? (
        <p className="hint">Carregando…</p>
      ) : lines.length ? (
        <>
          <div className="tablewrap">
            <table style={{ minWidth: varios && !lsel ? 700 : 600 }}>
              <thead>
                <tr>
                  <th>Data / hora</th>
                  <th>Lançamento</th>
                  {varios && !lsel && <th>Estoque</th>}
                  <th className="num">Entrada</th>
                  <th className="num">Saída</th>
                  <th className="num">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {lines.map(({ m, saldo }) => (
                  <tr key={m.id} className={m.canceled_at ? 'cx' : ''} title={m.canceled_at ? `Cancelado: ${m.cancel_reason ?? ''}` : ''}>
                    <td>{dateTime(m.created_at)}</td>
                    <td className="t">
                      <span className={`pill ${MOVEMENT_PILL[m.movement_type] ?? 'p-none'}`}>{MOVEMENT_LABEL[m.movement_type]}</span> {m.note ?? ''}
                      <span className="kind">
                        {m.created_by_name}
                        {m.canceled_at ? ' · cancelado' : m.edit_count ? ' · corrigido' : ''}
                      </span>
                    </td>
                    {varios && !lsel && <td className="t">{ws.locationName(m.location_id)}</td>}
                    <td className="num pos">{m.quantity > 0 ? num(m.quantity, 3) : ''}</td>
                    <td className="num neg">{m.quantity < 0 ? num(-m.quantity, 3) : ''}</td>
                    <td className="num">
                      <b style={{ fontWeight: 600 }}>{m.canceled_at ? '' : num(saldo, 3)}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint" style={{ margin: 0 }}>
            Mais recente primeiro. Lançamentos cancelados aparecem riscados e não entram no saldo.
          </p>
        </>
      ) : (
        <Empty>Nenhuma movimentação{lsel ? ' neste estoque' : ''} ainda.</Empty>
      )}
    </Modal>
  )
}
