import { useEffect, useMemo, useState } from 'react'
import { Fish, History, Pencil, Save, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { brl, dateTime, duration, num, pct } from '../lib/format'
import { isWithinRange, usePeriodFilter } from '../lib/period'
import type { Movement, MovementLog } from '../types'
import { DashboardTab } from '../components/DashboardTab'
import { PeriodFilterBar } from '../components/PeriodFilter'
import { useNow } from '../hooks/useNow'
import { useWs } from './context'
import { MOVEMENT_LABEL, MOVEMENT_PILL, controlled, metricBatches, minutesBetween, productionAlerts, stockAlerts, subStats, yieldOf } from './derive'
import { AuditModal } from './Auditoria'
import { Empty, Modal, PageHead, ReasonModal, Seg } from './ui'

const unitText = (u: string) => (u === 'l' ? 'L' : u)

// ---------------------------------------------------------------------------
// Rendimento

export function RendimentoView() {
  const ws = useWs()
  const period = usePeriodFilter('30d')
  const inWindow = metricBatches(ws)

  const people = useMemo(() => {
    const by = new Map<string, { n: number; gross: number; net: number; minutes: number }>()
    for (const b of ws.doneBatches) {
      if (b.voided_at || !b.started_at || !b.finished_at) continue
      const minutes = minutesBetween(b.started_at, b.finished_at) ?? 0
      if (minutes <= 0) continue
      const p = by.get(b.responsible ?? '-') ?? { n: 0, gross: 0, net: 0, minutes: 0 }
      p.n += 1
      p.gross += b.gross_qty
      p.net += b.net_qty
      p.minutes += minutes
      by.set(b.responsible ?? '-', p)
    }
    return [...by.entries()].sort((a, b) => b[1].gross / b[1].minutes - a[1].gross / a[1].minutes)
  }, [ws.doneBatches])

  const insumos = ws.items
    .filter((i) => i.active && i.kind === 'insumo')
    .map((i) => ({ item: i, lots: inWindow.filter((b) => b.protein_id === i.id) }))
    .filter((x) => x.lots.length > 0)
    .sort((a, b) => a.item.name.localeCompare(b.item.name, 'pt-BR'))

  const trendBatches = ws.doneBatches.filter((b) => !b.voided_at)
  const periodBatches = period.range ? trendBatches.filter((b) => isWithinRange(b.recorded_at, period.range!.fromMs, period.range!.toMs)) : []

  return (
    <>
      <PageHead
        eyebrow="Relatórios"
        title="Rendimento"
        lead={`Rendimento real dos lotes dos últimos ${ws.yieldWindowDays} dias contra a meta de cada insumo.`}
      />
      <section className="panel">
        <h2>Produtividade por pessoa</h2>
        {people.length ? (
          <>
            <div className="tablewrap">
              <table style={{ minWidth: 640 }}>
                <thead>
                  <tr>
                    <th>Quem</th>
                    <th className="num">Produções</th>
                    <th className="num">Bruto</th>
                    <th className="num">Tempo total</th>
                    <th className="num">Kg bruto por hora</th>
                    <th className="num">Rendimento</th>
                  </tr>
                </thead>
                <tbody>
                  {people.map(([name, p]) => (
                    <tr key={name}>
                      <td className="t">
                        <b>{name}</b>
                      </td>
                      <td className="num">{p.n}</td>
                      <td className="num">{num(p.gross, 2)} kg</td>
                      <td className="num">{duration(p.minutes)}</td>
                      <td className="num">{num(p.gross / (p.minutes / 60), 2)}</td>
                      <td className="num">{pct((p.net / p.gross) * 100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint" style={{ margin: 0 }}>
              Só entram produções com início e fim registrados. Compare kg por hora dentro do mesmo tipo de corte: cortar salmão e desfiar
              frango têm ritmos diferentes.
            </p>
          </>
        ) : (
          <Empty>Ainda não há produções com início e fim. Elas aparecem aqui depois de iniciadas e finalizadas no tablet.</Empty>
        )}
      </section>

      {insumos.length ? (
        <div className="grid">
          {insumos.map(({ item, lots }) => {
            const y = yieldOf(lots)
            const target = item.target_yield
            const ok = target == null || (y.yieldPct ?? 0) >= target
            const subs = ws.subsOf(item.id)
            return (
              <article key={item.id} className={`card ${ok ? 'good' : 'zero'}`}>
                <div className="ctop">
                  <div className="cicon">
                    <Fish size={16} />
                  </div>
                  <div className="ctitle">
                    <h3>{item.name}</h3>
                    <small>
                      {lots.length} {lots.length === 1 ? 'lote' : 'lotes'} nos últimos {ws.yieldWindowDays} dias
                    </small>
                  </div>
                  {target != null && <span className={`pill ${ok ? 'p-ok' : 'p-zero'}`}>{ok ? 'Acima da meta' : 'Abaixo da meta'}</span>}
                </div>
                <div className="boxes">
                  <div className="box">
                    <span>Real</span>
                    <b className={ok ? 'okc' : ''}>{pct(y.yieldPct)}</b>
                  </div>
                  <div className="box">
                    <span>Meta</span>
                    <b>{target != null ? pct(target) : '-'}</b>
                  </div>
                </div>
                <div className="meter">
                  <i style={{ width: `${Math.min(100, y.yieldPct ?? 0)}%`, background: ok ? 'var(--ok)' : 'var(--bad)' }} />
                  {target != null && <em style={{ left: `${target}%` }} />}
                </div>
                {subs.length > 1 ? (
                  <div className="ptab">
                    <div>
                      <span>Subproduto</span>
                      <span>Rend.</span>
                      <span>{ws.showCosts ? 'Custo/kg' : ''}</span>
                    </div>
                    {subs.map((s) => {
                      const t = subStats(ws, s.id, item.id)
                      return (
                        <div key={s.id}>
                          <span>{s.name}</span>
                          <span className={`rend ${t.yieldPct != null && (target == null || t.yieldPct >= target) ? 'up' : 'dn'}`}>{pct(t.yieldPct)}</span>
                          <span>{ws.showCosts && t.net && item.cost != null ? brl((item.cost * t.gross) / t.net) : ''}</span>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <span className="hint">{subs.length ? `Vira ${subs[0].name}` : 'Sem subproduto vinculado'}</span>
                )}
                {ws.showCosts && item.cost != null && y.yieldPct && (
                  <div className="cfoot">
                    <div>
                      <small>Custo bruto {brl(item.cost)}/kg</small>
                      <b>{brl(item.cost / (y.yieldPct / 100))}/kg líquido</b>
                    </div>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      ) : (
        <Empty>Nenhum lote nos últimos {ws.yieldWindowDays} dias.</Empty>
      )}

      <div className="sech">
        <div>
          <h2>Tendência</h2>
          <p>Rendimento ao longo do tempo e desempenho por insumo no período.</p>
        </div>
        <PeriodFilterBar
          customFrom={period.customFrom}
          customTo={period.customTo}
          periodMode={period.periodMode}
          setCustomFrom={period.setCustomFrom}
          setCustomTo={period.setCustomTo}
          setPeriodMode={period.setPeriodMode}
        />
      </div>
      <div className="legacy">
        <DashboardTab
          periodBatches={periodBatches}
          proteins={ws.items.filter((i) => i.kind === 'insumo')}
          range={period.range}
          showTargets={ws.showCosts}
          trendBatches={trendBatches}
        />
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------
// Movimentações

type DateFilter = { mode: 'todas' | 'dia' | 'periodo'; d1: string; d2: string }

const isoToday = () => {
  const t = new Date()
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}
const isoMinus = (days: number) => {
  const t = new Date()
  t.setDate(t.getDate() - days)
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}
const isoBr = (iso: string) => (iso ? iso.split('-').reverse().join('/') : '')

const TYPE_FILTER: Array<[string, string]> = [
  ['todos', 'Todas'],
  ['entrada', 'Entrada'],
  ['producao', 'Produção'],
  ['saida', 'Saída'],
  ['transferencia', 'Transferência'],
  ['ajuste', 'Auditoria'],
]

export function MovimentacoesView() {
  const ws = useWs()
  const [type, setType] = useState('todos')
  const [loc, setLoc] = useState('')
  const [dates, setDates] = useState<DateFilter>({ mode: 'todas', d1: '', d2: '' })
  const [rows, setRows] = useState<Movement[] | null>(null)
  const item = ws.item(ws.movItemFilter)

  useEffect(() => {
    let alive = true
    void (async () => {
      if (!supabase) return
      let q = supabase.from('stock_movements_for_current_user').select('*').order('created_at', { ascending: false }).limit(2000)
      if (item) q = q.eq('item_id', item.id)
      if (type === 'ajuste') q = q.in('movement_type', ['ajuste', 'saldo_inicial'])
      else if (type !== 'todos') q = q.eq('movement_type', type)
      if (dates.mode !== 'todas') {
        let a = dates.d1
        let b = dates.mode === 'dia' ? dates.d1 : dates.d2
        if (a && b && a > b) [a, b] = [b, a]
        if (a) q = q.gte('created_at', new Date(`${a}T00:00:00`).toISOString())
        if (b) q = q.lte('created_at', new Date(`${b}T23:59:59.999`).toISOString())
      }
      const { data } = await q
      if (alive) setRows(((data ?? []) as Movement[]).map((m) => ({ ...m, quantity: Number(m.quantity), unit_cost: m.unit_cost == null ? null : Number(m.unit_cost) })))
    })()
    return () => {
      alive = false
    }
  }, [item, type, dates, ws.movements])

  const all = rows ?? []
  const byGroup = new Map<string, Movement[]>()
  for (const m of all) if (m.transfer_group) byGroup.set(m.transfer_group, [...(byGroup.get(m.transfer_group) ?? []), m])
  const list = all.filter((m) => {
    if (m.transfer_group && m.quantity > 0) return false
    if (!loc) return true
    if (m.location_id === loc) return true
    return !!m.transfer_group && (byGroup.get(m.transfer_group) ?? []).some((o) => o.location_id === loc)
  })
  const live = list.filter((m) => !m.canceled_at && !m.transfer_group)
  const inValue = live.filter((m) => m.quantity > 0).reduce((s, m) => s + m.quantity * (m.unit_cost ?? 0), 0)
  const outValue = live.filter((m) => m.quantity < 0).reduce((s, m) => s - m.quantity * (m.unit_cost ?? 0), 0)
  const showTransf = ws.multi || all.some((m) => m.transfer_group)

  const quick = (key: string) => {
    const h = isoToday()
    const map: Record<string, DateFilter> = {
      hoje: { mode: 'dia', d1: h, d2: '' },
      ontem: { mode: 'dia', d1: isoMinus(1), d2: '' },
      '7d': { mode: 'periodo', d1: isoMinus(6), d2: h },
      mes: { mode: 'periodo', d1: `${h.slice(0, 8)}01`, d2: h },
    }
    setDates(map[key])
  }

  return (
    <>
      <PageHead
        eyebrow="Relatórios"
        title="Movimentações"
        lead="Tudo que entrou e saiu da retaguarda. Lançamentos errados podem ser corrigidos ou cancelados; o histórico guarda quem mudou, quando e por quê."
      />
      <div className="bar">
        <div className="row">
          <Seg value={type} onChange={setType} options={TYPE_FILTER.filter(([k]) => k !== 'transferencia' || showTransf)} />
          {ws.multi && (
            <select className="inlsel" aria-label="Estoque" value={loc} onChange={(e) => setLoc(e.target.value)}>
              <option value="">Todos os estoques</option>
              {ws.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          )}
          {item && (
            <span className="pill p-info">
              {item.name}{' '}
              <button type="button" aria-label="Tirar filtro de item" style={{ border: 0, background: 'none', cursor: 'pointer', color: 'inherit', padding: '0 0 0 4px' }} onClick={() => ws.setMovItemFilter('')}>
                ×
              </button>
            </span>
          )}
        </div>
        <span className="hint">{rows === null ? 'Carregando…' : `${list.length} registros`}</span>
      </div>
      <div className="bar">
        <div className="row">
          <Seg
            value={dates.mode}
            label="Data"
            onChange={(mode) =>
              setDates({
                mode,
                d1: mode === 'dia' ? dates.d1 || isoToday() : mode === 'periodo' ? dates.d1 || `${isoToday().slice(0, 8)}01` : '',
                d2: mode === 'periodo' ? dates.d2 || isoToday() : '',
              })
            }
            options={[
              ['todas', 'Todas as datas'],
              ['dia', 'Um dia'],
              ['periodo', 'Período'],
            ]}
          />
          {dates.mode !== 'todas' && (
            <input className="inlsel" type="date" aria-label={dates.mode === 'dia' ? 'Data' : 'De'} value={dates.d1} onChange={(e) => setDates({ ...dates, d1: e.target.value })} />
          )}
          {dates.mode === 'periodo' && (
            <>
              <span className="hint">até</span>
              <input className="inlsel" type="date" aria-label="Até" value={dates.d2} onChange={(e) => setDates({ ...dates, d2: e.target.value })} />
            </>
          )}
        </div>
        {dates.mode !== 'todas' && (
          <div className="row">
            {[
              ['hoje', 'Hoje'],
              ['ontem', 'Ontem'],
              ['7d', 'Últimos 7 dias'],
              ['mes', 'Este mês'],
            ].map(([k, l]) => (
              <button key={k} className="btn sm ghost" type="button" onClick={() => quick(k)}>
                {l}
              </button>
            ))}
          </div>
        )}
      </div>
      {dates.mode !== 'todas' && list.length > 0 && ws.showCosts && (
        <p className="hint" style={{ margin: 0 }}>
          {dates.mode === 'dia' ? isoBr(dates.d1) : `${isoBr(dates.d1) || 'início'} a ${isoBr(dates.d2) || 'hoje'}`} · entradas no estoque {brl(inValue)} · saídas do
          estoque {brl(outValue)} (sem transferências e cancelados, pelo custo do lançamento)
        </p>
      )}
      {rows === null ? null : list.length ? (
        <div className="tablewrap">
          <table style={{ minWidth: ws.multi ? 1100 : 980 }}>
            <thead>
              <tr>
                <th>Data / hora</th>
                <th>Item</th>
                <th>Tipo</th>
                {ws.multi && <th>Estoque</th>}
                <th className="num">Quantidade</th>
                {ws.showCosts && <th className="num">Custo/un</th>}
                {ws.showCosts && <th className="num">Valor</th>}
                <th>Responsável</th>
                <th>Observação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((m) => {
                const pair = m.transfer_group ? (byGroup.get(m.transfer_group) ?? []).find((o) => o.id !== m.id) : undefined
                return (
                  <tr key={m.id} className={m.canceled_at ? 'cx' : ''}>
                    <td>{dateTime(m.created_at)}</td>
                    <td className="t">
                      {m.item_name}
                      <span className="kind">{m.kind === 'subproduto' ? 'Subproduto' : 'Insumo'}</span>
                    </td>
                    <td>
                      <span className={`pill ${MOVEMENT_PILL[m.movement_type] ?? 'p-none'}`}>{MOVEMENT_LABEL[m.movement_type]}</span>
                    </td>
                    {ws.multi && <td className="t">{pair ? `${ws.locationName(m.location_id)} → ${ws.locationName(pair.location_id)}` : ws.locationName(m.location_id)}</td>}
                    <td className={`num${pair ? '' : m.quantity < 0 ? ' neg' : ' pos'}`}>
                      {pair ? num(-m.quantity, 3) : `${m.quantity > 0 ? '+' : ''}${num(m.quantity, 3)}`} {unitText(m.unit)}
                    </td>
                    {ws.showCosts && <td className="num">{m.unit_cost != null ? brl(m.unit_cost) : '-'}</td>}
                    {ws.showCosts && <td className="num">{m.unit_cost != null ? brl((pair ? -1 : 1) * m.quantity * m.unit_cost) : '-'}</td>}
                    <td className="t">{m.created_by_name}</td>
                    <td className="t">{m.note || '-'}</td>
                    <td>
                      <MovementActions m={m} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>Nenhuma movimentação {dates.mode !== 'todas' ? 'nesse período com esse filtro' : 'desse tipo'}.</Empty>
      )}
      {rows !== null && rows.length >= 2000 && (
        <p className="hint" style={{ margin: 0 }}>
          Mostrando as 2.000 mais recentes. Use o filtro de data para ver períodos anteriores.
        </p>
      )}
    </>
  )
}

const PERM_FOR: Record<string, 'recebimento' | 'saida' | 'transferencia' | 'auditoria'> = {
  entrada: 'recebimento',
  saida: 'saida',
  transferencia: 'transferencia',
  ajuste: 'auditoria',
  saldo_inicial: 'auditoria',
}

function MovementActions({ m }: { m: Movement }) {
  const ws = useWs()
  if (m.canceled_at)
    return (
      <span className="pill p-zero" title={`Cancelado em ${dateTime(m.canceled_at)}${m.canceled_by_name ? ` por ${m.canceled_by_name}` : ''}: ${m.cancel_reason ?? ''}`}>
        Cancelado
      </span>
    )
  const edited = m.edit_count > 0 && (
    <button className="linkbtn" type="button" title="Ver correções" onClick={() => ws.openModal(<MovementLogModal movement={m} />)}>
      <History size={12} /> Editado
    </button>
  )
  if (m.movement_type === 'producao' || m.batch_id)
    return (
      <div className="tact">
        {edited}
        <span className="hint" title="Corrija pelo lote, na tela de Produção">
          pelo lote
        </span>
      </div>
    )
  if (m.audit_id) {
    const audit = ws.audits.find((a) => a.id === m.audit_id)
    return (
      <div className="tact">
        {edited}
        {ws.can('auditoria') && audit && (
          <button className="linkbtn" type="button" title="Corrija ou cancele pela auditoria" onClick={() => ws.openModal(<AuditModal audit={audit} />)}>
            pela auditoria
          </button>
        )}
      </div>
    )
  }
  if (!ws.can(PERM_FOR[m.movement_type] ?? 'auditoria')) return <div className="tact">{edited}</div>
  return (
    <div className="tact">
      {edited}
      <button type="button" aria-label="Corrigir lançamento" title="Corrigir" onClick={() => ws.openModal(<MovementEditModal movement={m} />)}>
        <Pencil />
      </button>
      <button
        type="button"
        aria-label="Cancelar lançamento"
        title="Cancelar"
        onClick={() =>
          ws.openModal(
            <ReasonModal
              title={`Cancelar ${m.transfer_group ? 'transferência entre estoques' : MOVEMENT_LABEL[m.movement_type].toLowerCase()}`}
              sub={dateTime(m.created_at)}
              effect={
                m.transfer_group
                  ? `${m.item_name}: ${num(Math.abs(m.quantity), 3)} ${unitText(m.unit)} voltam para ${ws.locationName(m.location_id)}.`
                  : `${m.quantity > 0 ? 'Sai' : 'Volta'} ${num(Math.abs(m.quantity), 3)} ${unitText(m.unit)} ${m.quantity > 0 ? 'de' : 'para'} ${m.item_name}${
                      ws.multi ? ` (${ws.locationName(m.location_id)})` : ''
                    }.`
              }
              placeholder="Ex.: entrega devolvida ao fornecedor"
              button="Cancelar lançamento"
              onSubmit={async (reason) => {
                const result = await ws.rpc('cancel_stock_movement', { p_movement_id: m.id, p_reason: reason }, 'Lançamento cancelado.')
                if (!result.ok) return result.error
                ws.closeModal()
              }}
            />,
          )
        }
      >
        <X />
      </button>
    </div>
  )
}

function MovementLogModal({ movement }: { movement: Movement }) {
  const ws = useWs()
  const [logs, setLogs] = useState<MovementLog[] | null>(null)
  useEffect(() => {
    let alive = true
    void supabase
      ?.from('stock_movement_logs_for_current_user')
      .select('*')
      .eq('movement_id', movement.id)
      .order('edited_at', { ascending: false })
      .then(({ data }) => {
        if (alive) setLogs((data ?? []) as MovementLog[])
      })
    return () => {
      alive = false
    }
  }, [movement.id])
  return (
    <Modal title="Correções do lançamento" sub={`${movement.item_name} · ${dateTime(movement.created_at)}`}>
      {logs === null ? (
        <p className="hint">Carregando…</p>
      ) : logs.length ? (
        <ul className="rules">
          {logs.map((l) => (
            <li key={l.id}>
              <b>
                {dateTime(l.edited_at)} · {l.editor_name}
              </b>
              {l.changes} ({l.reason})
            </li>
          ))}
        </ul>
      ) : (
        <Empty>Sem correções.</Empty>
      )}
      <div className="row">
        <button className="btn" type="button" onClick={ws.closeModal}>
          Fechar
        </button>
      </div>
    </Modal>
  )
}

function MovementEditModal({ movement: m }: { movement: Movement }) {
  const ws = useWs()
  const sign = m.movement_type === 'saida' || m.transfer_group ? -1 : m.movement_type === 'entrada' ? 1 : 0
  const [qty, setQty] = useState(String(sign ? Math.abs(m.quantity) : m.quantity))
  const [cost, setCost] = useState(m.unit_cost != null ? String(Number(m.unit_cost.toFixed(4))) : '')
  const [loc, setLoc] = useState(m.location_id)
  const [note, setNote] = useState(m.note ?? '')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const q = sign ? sign * Math.abs(Number(qty)) : Number(qty)
  const have = ws.balance(m.item_id, m.location_id)

  async function save() {
    if (!q) return setError('A quantidade não pode ser zero. Para desfazer o lançamento, use Cancelar.')
    if (reason.trim().length < 3) return setError('Informe o motivo da correção.')
    setBusy(true)
    const result = await ws.rpc(
      'edit_stock_movement',
      {
        p_movement_id: m.id,
        p_quantity: q,
        p_unit_cost: m.movement_type === 'entrada' && cost !== '' ? Number(cost) : null,
        p_note: note,
        p_location_id: m.transfer_group ? null : loc,
        p_reason: reason.trim(),
      },
      'Lançamento corrigido.',
    )
    setBusy(false)
    if (!result.ok) return setError(result.error ?? 'Erro.')
    ws.closeModal()
  }

  return (
    <Modal
      title={`Corrigir ${m.transfer_group ? 'transferência' : MOVEMENT_LABEL[m.movement_type].toLowerCase()}`}
      sub={`${m.item_name} · ${dateTime(m.created_at)} · ${m.created_by_name}${ws.multi ? ` · ${ws.locationName(m.location_id)}` : ''}`}
      footer={
        <>
          <button className="btn" type="button" onClick={ws.closeModal}>
            Cancelar
          </button>
          <button className="btn pri" type="button" disabled={busy} onClick={() => void save()}>
            <Save /> Salvar correção
          </button>
        </>
      }
    >
      <div className="form">
        <div className="f">
          <label htmlFor="mq">
            Quantidade ({unitText(m.unit)}){sign === 0 ? ' · use negativo para saída' : ''}
          </label>
          <input id="mq" type="number" step="0.001" value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        {m.movement_type === 'entrada' && ws.showCosts ? (
          <div className="f">
            <label htmlFor="mc">Custo por {unitText(m.unit)}</label>
            <input id="mc" type="number" step="0.01" min="0" value={cost} onChange={(e) => setCost(e.target.value)} />
          </div>
        ) : (
          <div />
        )}
        {ws.multi && !m.transfer_group && (
          <div className="f full">
            <label htmlFor="mloc">Estoque</label>
            <select id="mloc" value={loc} onChange={(e) => setLoc(e.target.value)}>
              {ws.locations
                .filter((l) => l.active || l.id === m.location_id)
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
            </select>
          </div>
        )}
        <div className="f full">
          <label htmlFor="mo">Observação</label>
          <input id="mo" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="f full">
          <label htmlFor="mm">Motivo da correção</label>
          <input id="mm" placeholder="Ex.: digitei 30 em vez de 3" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </div>
      <div className="stockline">
        <span>Saldo de {m.item_name}</span>
        <b>
          {loc !== m.location_id
            ? `${ws.locationName(m.location_id)}: ${num(have, 3)} → ${num(have - m.quantity, 3)} · ${ws.locationName(loc)}: ${num(ws.balance(m.item_id, loc), 3)} → ${num(
                ws.balance(m.item_id, loc) + (q || 0),
                3,
              )}`
            : `${num(have, 3)} → ${num(have - m.quantity + (q || 0), 3)}`}{' '}
          {unitText(m.unit)}
        </b>
      </div>
      <p className="hint" style={{ margin: 0 }}>
        O lançamento original fica no histórico, com quem corrigiu e quando. O custo médio do item não é recalculado por correções.
      </p>
      {error && <div className="hint err">{error}</div>}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Custos

export function CustosView() {
  const ws = useWs()
  const now = useNow()
  const inWindow = metricBatches(ws)
  const prodCost = inWindow.reduce((s, b) => s + (b.protein_cost_snapshot ?? 0) * b.gross_qty, 0)
  const prodNet = inWindow.reduce((s, b) => s + b.net_qty, 0)
  const stockValue = controlled(ws).reduce((s, i) => s + Math.max(ws.balance(i.id), 0) * (i.cost ?? 0), 0)
  const since = now.getTime() - ws.yieldWindowDays * 86_400_000
  const entries = ws.movements
    .filter((m) => !m.canceled_at && m.movement_type === 'entrada' && new Date(m.created_at).getTime() >= since)
    .reduce((s, m) => s + m.quantity * (m.unit_cost ?? 0), 0)
  const rows = ws.items
    .filter((i) => i.active && i.kind === 'insumo' && i.cost != null)
    .map((i) => ({ item: i, y: yieldOf(inWindow.filter((b) => b.protein_id === i.id)) }))
    .filter((r) => r.y.yieldPct)
    .sort((a, b) => (b.item.cost as number) / (b.y.yieldPct as number) - (a.item.cost as number) / (a.y.yieldPct as number))

  if (!ws.showCosts)
    return (
      <>
        <PageHead eyebrow="Relatórios" title="Custos" />
        <Empty>Seu perfil não tem a permissão “Ver custos, preços e metas”.</Empty>
      </>
    )

  return (
    <>
      <PageHead eyebrow="Relatórios" title="Custos" lead={`Custo de produção, custo por kg líquido e valor em estoque. Período: últimos ${ws.yieldWindowDays} dias.`} />
      <div className="tiles">
        <div className="tile">
          <span>Custo de produção</span>
          <b>{brl(prodCost)}</b>
          <small>últimos {ws.yieldWindowDays} dias</small>
        </div>
        <div className="tile">
          <span>Custo médio/kg líquido</span>
          <b>{prodNet ? brl(prodCost / prodNet) : '-'}</b>
          <small>produção do período</small>
        </div>
        <div className="tile infot">
          <span>Valor em estoque</span>
          <b>{brl(stockValue)}</b>
          <small>insumos e subprodutos</small>
        </div>
        <div className="tile">
          <span>Entradas no período</span>
          <b>{brl(entries)}</b>
          <small>pelas entradas lançadas</small>
        </div>
      </div>
      <section className="panel">
        <h2>Custo por proteína</h2>
        {rows.length ? (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Insumo / subproduto</th>
                  <th className="num">Custo bruto/kg</th>
                  <th className="num">Rendimento</th>
                  <th className="num">Custo/kg líquido</th>
                </tr>
              </thead>
              <tbody>
                {rows.flatMap(({ item, y }) => {
                  const subs = ws.subsOf(item.id)
                  return [
                    <tr key={item.id}>
                      <td className="t">
                        <b>{item.name}</b>
                      </td>
                      <td className="num">{brl(item.cost)}</td>
                      <td className="num">{pct(y.yieldPct)}</td>
                      <td className="num">{brl((item.cost as number) / ((y.yieldPct as number) / 100))}</td>
                    </tr>,
                    ...(subs.length > 1
                      ? subs.map((s) => {
                          const t = subStats(ws, s.id, item.id)
                          return (
                            <tr key={`${item.id}-${s.id}`}>
                              <td className="t" style={{ paddingLeft: 30 }}>
                                ↳ {s.name}
                              </td>
                              <td />
                              <td className="num">{pct(t.yieldPct)}</td>
                              <td className="num">{t.net ? brl(((item.cost as number) * t.gross) / t.net) : '-'}</td>
                            </tr>
                          )
                        })
                      : []),
                  ]
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>Sem produção no período.</Empty>
        )}
      </section>
    </>
  )
}

// ---------------------------------------------------------------------------
// Alertas

export function AlertasView() {
  const ws = useWs()
  const stock = stockAlerts(ws)
  const prod = productionAlerts(ws)
  const [threshold, setThreshold] = useState(String(ws.alertThreshold))
  const [windowDays, setWindowDays] = useState(String(ws.yieldWindowDays))
  const canSettings = ws.can('custos')

  async function saveSetting(key: string, value: string, min: number, max: number, label: string) {
    const v = Number(value)
    if (!Number.isInteger(v) || v < min || v > max) return ws.toast(`${label}: use um número inteiro entre ${min} e ${max}.`, 'err')
    const db = supabase
    if (!db) return
    const result = await ws.mutate(() => db.from('app_settings').upsert({ key, value: String(v) }), `${label} atualizado.`)
    if (!result.ok) ws.toast(result.error ?? 'Erro.', 'err')
  }

  return (
    <>
      <PageHead eyebrow="Relatórios" title="Alertas" lead="Estoque abaixo do mínimo, proteínas paradas e rendimento abaixo da meta." />
      <section className="panel">
        <h2>Estoque</h2>
        {!ws.opened ? (
          <Empty>Os alertas de estoque começam depois da auditoria de abertura.</Empty>
        ) : stock.length ? (
          <div className="alist">
            {stock.map((x) => {
              const total = ws.balance(x.id)
              return (
                <div key={x.id} className="aitem">
                  <div>
                    <b>{x.name}</b>
                    <small>
                      {total < 0 ? 'Saldo negativo' : 'Abaixo do mínimo'}: {num(total, 3)} {unitText(x.unit)}
                      {x.min_stock_kg != null ? ` · mínimo ${num(x.min_stock_kg)} ${unitText(x.unit)}` : ''}
                    </small>
                  </div>
                  {x.kind === 'insumo' && ws.can('recebimento') ? (
                    <button className="btn sm" type="button" onClick={() => ws.setLanc('entrada')}>
                      Registrar entrada
                    </button>
                  ) : x.kind === 'subproduto' && ws.can('producao') ? (
                    <button className="btn sm" type="button" onClick={() => ws.openProduction(ws.sourcesOf(x.id)[0]?.id)}>
                      Iniciar produção
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>
        ) : (
          <Empty>Nenhum item abaixo do mínimo.</Empty>
        )}
      </section>
      <section className="panel">
        <h2>Produção</h2>
        {prod.length ? (
          <div className="alist">
            {prod.map((a) => (
              <div key={`${a.proteinId}-${a.title}`} className="aitem">
                <div>
                  <b>{a.title}</b>
                  <small>{a.desc}</small>
                </div>
                {ws.can('producao') && ws.subsOf(a.proteinId).length > 0 && (
                  <button className="btn sm" type="button" onClick={() => ws.openProduction(a.proteinId)}>
                    Iniciar produção
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <Empty>Nenhum alerta de produção.</Empty>
        )}
        {canSettings && (
          <div className="form" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 220px))' }}>
            <div className="f">
              <label htmlFor="athr">Parado depois de (dias sem lote)</label>
              <input id="athr" type="number" min="1" value={threshold} onChange={(e) => setThreshold(e.target.value)} onBlur={() => void saveSetting('alert_threshold', threshold, 1, 365, 'Limite de alerta')} />
            </div>
            <div className="f">
              <label htmlFor="awin">Janela do rendimento (dias)</label>
              <input id="awin" type="number" min="1" max="365" value={windowDays} onChange={(e) => setWindowDays(e.target.value)} onBlur={() => void saveSetting('yield_window_days', windowDays, 1, 365, 'Janela de rendimento')} />
            </div>
          </div>
        )}
        <p className="hint" style={{ margin: 0 }}>
          Só entram em “parado” os insumos com meta de rendimento. Ajuste o limite de dias por cozinha.
        </p>
      </section>
    </>
  )
}
