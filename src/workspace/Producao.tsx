import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, History, Pencil, Plus, Save, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { brl, dateTime, duration, num, pct, SHIFT_LABEL, shiftFromHour, timeOnly, toLocalInput } from '../lib/format'
import type { Batch, BatchEditLog, BatchRow, Shift } from '../types'
import { useWs } from './context'
import { minutesBetween } from './derive'
import { AberturaBanner } from './common'
import { Empty, Modal, PageHead, ReasonModal, useSort } from './ui'

export const PROD_LIMIT_HOURS = 3

// ---------------------------------------------------------------------------
// Cards de produção em andamento (cronômetro)

export function ProductionCards() {
  const ws = useWs()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])
  const open = ws.openBatches
  if (!open.length) return null
  return (
    <section className="panel">
      <div className="sech">
        <div>
          <h2>
            Em andamento <span className="pill p-info">{open.length}</span>
          </h2>
          <p>Toque em Finalizar quando terminar e pesar o líquido. O tablet fica livre para outras produções.</p>
        </div>
      </div>
      <div className="pcards">
        {open.map((b) => {
          const insumo = ws.item(b.protein_id)
          const sub = ws.item(b.subproduct_id)
          const startMs = new Date(b.started_at ?? b.recorded_at).getTime()
          const minutes = (now - startMs) / 60000
          const late = minutes > PROD_LIMIT_HOURS * 60
          return (
            <article key={b.id} className={`pcard${late ? ' late' : ''}`}>
              <div className="pctop">
                <b>{b.responsible}</b>
                <span className="pctime">{duration(minutes)}</span>
              </div>
              <div className="pcwhat">
                {insumo?.name ?? '-'} → {sub?.name ?? '-'}
              </div>
              <small>
                Bruto {num(b.gross_qty, 3)} kg · início {timeOnly(b.started_at ?? b.recorded_at)}
                {ws.multi && b.source_location_id ? ` · de ${ws.locationName(b.source_location_id)}` : ''}
              </small>
              {late && <small className="pclate">Aberta há mais de {PROD_LIMIT_HOURS} h. Esqueceram de finalizar?</small>}
              {ws.can('producao') && (
                <div className="pcact">
                  <button className="btn sm" type="button" onClick={() => ws.openModal(<CancelLotModal batch={b} />)}>
                    Cancelar
                  </button>
                  <button className="btn sm pri" type="button" onClick={() => ws.openModal(<FinishModal batch={b} />)}>
                    Finalizar
                  </button>
                </div>
              )}
            </article>
          )
        })}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Tabela de lotes

export function LotsTable({ rows, full }: { rows: BatchRow[]; full?: boolean }) {
  const ws = useWs()
  const lots = rows.filter((b): b is Batch => b.status === 'done' && b.net_qty != null)
  const { sorted, th } = useSort(lots, {
    d: (b) => b.recorded_at,
    ins: (b) => ws.item(b.protein_id)?.name,
    sub: (b) => ws.item(b.subproduct_id)?.name ?? '',
    b: (b) => b.gross_qty,
    l: (b) => b.net_qty,
    r: (b) => b.yield_pct,
    c: (b) => (b.protein_cost_snapshot ?? 0) * b.gross_qty,
    ck: (b) => b.real_cost_kg,
    t: (b) => b.shift,
    q: (b) => b.responsible,
    tm: (b) => minutesBetween(b.started_at, b.finished_at),
  })
  if (!lots.length) return <Empty>Nenhum lote.</Empty>
  const showCost = ws.showCosts
  return (
    <div className="tablewrap">
      <table style={{ minWidth: full ? 1300 : 860 }}>
        <thead>
          <tr>
            {th('d', 'Data / hora')}
            {th('ins', 'Insumo')}
            {th('sub', 'Subproduto')}
            {th('b', 'Bruto', { num: true, numericDefault: true })}
            {th('l', 'Líquido', { num: true, numericDefault: true })}
            {th('r', 'Rendimento', { numericDefault: true })}
            {showCost && th('c', 'Custo do lote', { num: true, numericDefault: true })}
            {showCost && th('ck', 'Custo/kg líq.', { num: true, numericDefault: true })}
            {th('t', 'Turno')}
            {full && th('q', 'Quem')}
            {full && th('tm', 'Tempo', { num: true, numericDefault: true })}
            {full && <th className="num">Kg/h</th>}
            {full && <th>Obs.</th>}
            {full && <th>Situação</th>}
          </tr>
        </thead>
        <tbody>
          {sorted.map((b) => {
            const insumo = ws.item(b.protein_id)
            const sub = ws.item(b.subproduct_id)
            const target = insumo?.target_yield
            const minutes = minutesBetween(b.started_at, b.finished_at)
            return (
              <tr key={b.id} className={b.voided_at ? 'cx' : ''}>
                <td>{dateTime(b.recorded_at)}</td>
                <td className="t">{insumo?.name ?? '-'}</td>
                <td className="t">{sub ? sub.name : <span className="hint">sem subproduto</span>}</td>
                <td className="num">{num(b.gross_qty, 3)} kg</td>
                <td className="num">{num(b.net_qty, 3)} kg</td>
                <td>
                  <span className={`rend ${target == null || b.yield_pct >= target ? 'up' : 'dn'}`}>{pct(b.yield_pct)}</span>
                </td>
                {showCost && <td className="num">{b.protein_cost_snapshot != null ? brl(b.protein_cost_snapshot * b.gross_qty) : '-'}</td>}
                {showCost && <td className="num">{b.real_cost_kg != null ? brl(b.real_cost_kg) : '-'}</td>}
                <td>{SHIFT_LABEL[b.shift] ?? b.shift}</td>
                {full && <td className="t">{b.responsible ?? '-'}</td>}
                {full && <td className="num">{duration(minutes)}</td>}
                {full && <td className="num">{minutes && minutes > 0 ? num(b.gross_qty / (minutes / 60), 1) : '-'}</td>}
                {full && <td className="t">{b.notes || '-'}</td>}
                {full && (
                  <td>
                    <LotActions batch={b} />
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function LotActions({ batch }: { batch: Batch }) {
  const ws = useWs()
  if (batch.voided_at) {
    return (
      <span className="pill p-zero" title={`Cancelado em ${dateTime(batch.voided_at)}: ${batch.void_reason ?? ''}`}>
        Cancelado
      </span>
    )
  }
  return (
    <div className="tact">
      <button className="linkbtn" type="button" title="Histórico de correções" onClick={() => ws.openModal(<LotHistoryModal batch={batch} />)}>
        <History size={13} />
      </button>
      {ws.can('producao') ? (
        <>
          <button type="button" aria-label="Corrigir lote" title="Corrigir" onClick={() => ws.openModal(<LotEditModal batch={batch} />)}>
            <Pencil />
          </button>
          <button type="button" aria-label="Cancelar lote" title="Cancelar" onClick={() => ws.openModal(<CancelLotModal batch={batch} />)}>
            <X />
          </button>
        </>
      ) : (
        <span className="pill p-ok">Válido</span>
      )}
    </div>
  )
}

function LotHistoryModal({ batch }: { batch: Batch }) {
  const ws = useWs()
  const [logs, setLogs] = useState<BatchEditLog[] | null>(null)
  useEffect(() => {
    let alive = true
    void supabase
      ?.from('batch_edit_logs_for_current_user')
      .select('*')
      .eq('batch_id', batch.id)
      .order('edited_at', { ascending: false })
      .then(({ data }) => {
        if (alive) setLogs((data ?? []) as BatchEditLog[])
      })
    return () => {
      alive = false
    }
  }, [batch.id])
  return (
    <Modal title="Histórico do lote" sub={`${ws.item(batch.protein_id)?.name ?? ''} · ${dateTime(batch.recorded_at)}`}>
      {logs === null ? (
        <p className="hint">Carregando…</p>
      ) : logs.length ? (
        <ul className="rules">
          {logs.map((log) => (
            <li key={log.id}>
              <b>
                {dateTime(log.edited_at)} · {log.editor_name}
              </b>
              {log.changed_fields.join(', ')} — {log.reason}
            </li>
          ))}
        </ul>
      ) : (
        <Empty>Este lote nunca foi corrigido.</Empty>
      )}
    </Modal>
  )
}

export function CancelLotModal({ batch }: { batch: BatchRow }) {
  const ws = useWs()
  const insumo = ws.item(batch.protein_id)
  const sub = ws.item(batch.subproduct_id)
  const effect =
    batch.status === 'open'
      ? `Produção em andamento: volta ${num(batch.gross_qty, 3)} kg para ${insumo?.name}.`
      : batch.moves_stock
        ? `Volta ${num(batch.gross_qty, 3)} kg para ${insumo?.name}${sub ? ` e sai ${num(batch.net_qty, 3)} kg de ${sub.name}` : ''}.`
        : 'Este lote não movimentou estoque; só sai do rendimento.'
  return (
    <ReasonModal
      title={`Cancelar ${batch.status === 'open' ? 'produção em andamento' : 'lote'} de ${insumo?.name ?? ''}`}
      sub={dateTime(batch.recorded_at)}
      effect={effect}
      placeholder="Ex.: lote lançado duas vezes"
      button="Cancelar lançamento"
      onSubmit={async (reason) => {
        const result = await ws.rpc('void_batch', { p_batch_id: batch.id, p_reason: reason }, 'Lançamento cancelado.')
        if (!result.ok) return result.error
        ws.closeModal()
      }}
    />
  )
}

// ---------------------------------------------------------------------------
// Iniciar produção

function TeamChips({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  const ws = useWs()
  const [extra, setExtra] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const names = [...ws.team.filter((t) => t.active).map((t) => t.name), ...extra].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  const add = () => {
    const clean = draft.trim().replace(/\s+/g, ' ')
    if (!clean) return
    const existing = names.find((n) => n.toLowerCase() === clean.toLowerCase())
    if (!existing) setExtra((list) => [...list, clean])
    onChange(existing ?? clean)
    setDraft('')
  }
  return (
    <div className="f">
      <span className="flabel">Quem está produzindo</span>
      <div className="chips">
        {names.map((name) => (
          <button key={name} type="button" className={value === name ? 'on' : ''} onClick={() => onChange(name)}>
            {name}
          </button>
        ))}
      </div>
      <div className="rowin" style={{ maxWidth: 340, marginTop: 6 }}>
        <input
          value={draft}
          placeholder={names.length ? 'Outro nome' : 'Seu nome'}
          aria-label="Adicionar nome"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
        />
        <button type="button" className="btn sm" onClick={add}>
          <Plus /> Adicionar
        </button>
      </div>
    </div>
  )
}

function todayAt(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number)
  const t = new Date()
  t.setHours(h, m, 0, 0)
  return t.getTime()
}

export function StartProductionModal({ preInsumo }: { preInsumo?: string }) {
  const ws = useWs()
  const insumos = ws.items.filter((i) => i.active && i.kind === 'insumo' && ws.subsOf(i.id).length > 0)
  const withoutSub = ws.items.filter(
    (i) => i.active && i.kind === 'insumo' && i.category === 'proteinas' && ws.subsOf(i.id).length === 0,
  )
  const [who, setWho] = useState('')
  const [insumoId, setInsumoId] = useState(insumos.some((i) => i.id === preInsumo) ? (preInsumo as string) : '')
  const [subId, setSubId] = useState('')
  const [gross, setGross] = useState('')
  const [shift, setShift] = useState<Shift>(shiftFromHour())
  const [srcLoc, setSrcLoc] = useState('')
  const [dstLoc, setDstLoc] = useState('')
  const [done, setDone] = useState(false)
  const [net, setNet] = useState('')
  const [hIni, setHIni] = useState('')
  const [hFim, setHFim] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const insumo = ws.item(insumoId)
  const subs = insumo ? ws.subsOf(insumo.id) : []
  const sub = subs.find((s) => s.id === subId) ?? (subs.length === 1 ? subs[0] : undefined)
  const src = srcLoc || (insumo ? ws.bestLocation(insumo) : ws.activeLocations[0]?.id ?? '')
  const dst = dstLoc || (sub ? ws.bestLocation(sub) : ws.activeLocations[0]?.id ?? '')
  const g = Number(gross)
  const n = done ? Number(net) : 0
  const ratio = done && g > 0 && n > 0 ? n / g : 0
  const have = insumo ? ws.balance(insumo.id, src) : 0
  const srcOpened = !!ws.location(src)?.opened
  const insufficient = !!insumo && srcOpened && g > 0 && have - g < -1e-9
  const label = (loc: string) => (ws.multi ? ` (${ws.locationName(loc)})` : '')

  let block = ''
  if (!who) block = `Toque no nome de quem vai produzir${ws.team.length ? '' : ' (ou adicione o seu)'}.`
  else if (insumo && !sub) block = 'Escolha qual subproduto este lote vai gerar.'

  async function submit() {
    if (!insumo || !sub || !(g > 0) || (done && !(n > 0))) return
    if (done && n > g) return setError('Líquido maior que o bruto. Confira a pesagem.')
    let started: string | null = null
    let finished: string | null = null
    if (done && hIni && hFim) {
      const a = todayAt(hIni)
      let b = todayAt(hFim)
      if (b < a) b += 86_400_000
      started = new Date(a).toISOString()
      finished = new Date(b).toISOString()
    }
    setBusy(true)
    const result = await ws.rpc(
      'start_production',
      {
        p_protein_id: insumo.id,
        p_subproduct_id: sub.id,
        p_gross_qty: g,
        p_shift: shift,
        p_responsible: who,
        p_notes: notes,
        p_source_location_id: src,
        p_dest_location_id: dst,
        p_net_qty: done ? n : null,
        p_started_at: started,
        p_finished_at: finished,
      },
      done
        ? `Produção lançada: −${num(g, 3)} kg de ${insumo.name}, +${num(n, 3)} kg de ${sub.name}.`
        : `Produção iniciada por ${who}: ${num(g, 3)} kg de ${insumo.name}.`,
    )
    setBusy(false)
    if (!result.ok) return setError(result.error ?? 'Erro ao lançar.')
    ws.closeModal()
    if (!done) ws.go('producao')
  }

  return (
    <Modal
      title="Iniciar produção"
      sub="Proteína → subproduto"
      footer={
        <>
          <button className="btn" type="button" onClick={ws.closeModal}>
            Cancelar
          </button>
          <button
            className="btn pri"
            type="button"
            disabled={busy || !!block || !insumo || !sub || !(g > 0) || (done && !(n > 0)) || insufficient}
            onClick={() => void submit()}
          >
            {done ? (
              <>
                <Save /> Salvar produção
              </>
            ) : (
              <>
                <ArrowRight /> Iniciar produção
              </>
            )}
          </button>
        </>
      }
    >
      <TeamChips value={who} onChange={setWho} />
      <div className="f">
        <span className="flabel">Insumo</span>
        {insumos.length ? (
          <div className="chips">
            {insumos.map((i) => (
              <button
                key={i.id}
                type="button"
                className={insumoId === i.id ? 'on' : ''}
                onClick={() => {
                  setInsumoId(i.id)
                  setSubId('')
                  setSrcLoc('')
                  setDstLoc('')
                }}
              >
                {i.name}
              </button>
            ))}
          </div>
        ) : (
          <div className="hint">Nenhum insumo tem subproduto vinculado. Vincule em Cadastros › Insumos.</div>
        )}
        {withoutSub.length > 0 && (
          <span className="hint">Não aparecem aqui por não terem subproduto: {withoutSub.map((i) => i.name).join(', ')}.</span>
        )}
      </div>
      {insumo && (
        <div className="f">
          <span className="flabel">Vira qual subproduto</span>
          <div className="chips">
            {subs.map((s) => (
              <button key={s.id} type="button" className={sub?.id === s.id ? 'on' : ''} onClick={() => setSubId(s.id)}>
                {s.name}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="form">
        <div className="f">
          <label htmlFor="qb">Bruto (kg)</label>
          <input id="qb" type="number" step="0.001" min="0" value={gross} onChange={(e) => setGross(e.target.value)} />
        </div>
        <div className="f">
          <label htmlFor="tu">Turno</label>
          <select id="tu" value={shift} onChange={(e) => setShift(e.target.value as Shift)}>
            <option value="manha">Manhã</option>
            <option value="tarde">Tarde</option>
            <option value="noite">Noite</option>
          </select>
        </div>
      </div>
      {ws.multi && (
        <div className="form">
          <div className="f">
            <label htmlFor="pli">Tirar o insumo de</label>
            <select id="pli" value={src} onChange={(e) => setSrcLoc(e.target.value)}>
              {ws.activeLocations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
          <div className="f">
            <label htmlFor="pls">Guardar o subproduto em</label>
            <select id="pls" value={dst} onChange={(e) => setDstLoc(e.target.value)}>
              {ws.activeLocations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      <div className="f">
        <label className="switch">
          <input type="checkbox" role="switch" checked={done} onChange={(e) => setDone(e.target.checked)} />
          <span className="track">
            <span className="knob" />
          </span>
          <span>Lançar produção que já terminou</span>
        </label>
        <span className="hint">Para quando esqueceram de iniciar no tablet. Informe o líquido e, se souber, os horários.</span>
      </div>
      {done && (
        <>
          <div className="form">
            <div className="f">
              <label htmlFor="qp">Líquido (kg)</label>
              <input id="qp" type="number" step="0.001" min="0" value={net} onChange={(e) => setNet(e.target.value)} />
            </div>
            <div className="f" />
            <div className="f">
              <label htmlFor="hini">Início (opcional)</label>
              <input id="hini" type="time" value={hIni} onChange={(e) => setHIni(e.target.value)} />
            </div>
            <div className="f">
              <label htmlFor="hfim">Fim (opcional)</label>
              <input id="hfim" type="time" value={hFim} onChange={(e) => setHFim(e.target.value)} />
            </div>
          </div>
          <div className="calc">
            <div>
              <span>Rendimento</span>
              <b>{ratio ? pct(ratio * 100) : '-'}</b>
            </div>
            <div>
              <span>Perda</span>
              <b>{ratio ? `${num(g - n, 3)} kg` : '-'}</b>
            </div>
            <div>
              <span>Custo/kg líquido</span>
              <b>{ratio && insumo?.cost != null ? brl(insumo.cost / ratio) : '-'}</b>
            </div>
          </div>
        </>
      )}
      <div className="f">
        <label htmlFor="ob">Observação</label>
        <input id="ob" placeholder="Opcional" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {insumo && sub && (
        <div className="stockline">
          <span>{done ? 'Ao salvar' : 'Ao iniciar'}</span>
          <b>
            {insumo.name}
            {label(src)} {num(have, 3)} → {num(have - (g || 0), 3)} kg
            {done
              ? ` · ${sub.name}${label(dst)} ${num(ws.balance(sub.id, dst), 3)} → ${num(ws.balance(sub.id, dst) + (n || 0), 3)} kg`
              : '. O subproduto entra no estoque ao finalizar.'}
          </b>
        </div>
      )}
      {block && <div className="hint">{block}</div>}
      {done && n > g && g > 0 && <div className="alert">Líquido maior que o bruto. Confira a pesagem.</div>}
      {insufficient && insumo && (
        <div className="alert">
          <div>
            <b>Sem saldo suficiente.</b> {insumo.name} tem {num(have, 3)} kg{ws.multi ? ` em ${ws.locationName(src)}` : ''} e este lote usa{' '}
            {num(g, 3)} kg. {ws.multi && ws.locationsOf(insumo.id).some((l) => l !== src) ? 'Confira se o insumo está em outro estoque, ou ' : 'Provavelmente '}
            falta lançar uma entrada.
          </div>
          {ws.can('recebimento') && (
            <div className="row">
              <button className="btn sm" type="button" onClick={() => ws.setLanc('entrada')}>
                Ir para entrada
              </button>
            </div>
          )}
        </div>
      )}
      {error && <div className="hint err">{error}</div>}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Finalizar produção

export function FinishModal({ batch }: { batch: BatchRow }) {
  const ws = useWs()
  const insumo = ws.item(batch.protein_id)
  const subs = insumo ? ws.subsOf(insumo.id) : []
  const [subId, setSubId] = useState(batch.subproduct_id ?? '')
  const [gross, setGross] = useState(String(batch.gross_qty))
  const [net, setNet] = useState('')
  const [ini, setIni] = useState(toLocalInput(new Date(batch.started_at ?? batch.recorded_at).getTime()))
  const [fim, setFim] = useState(() => toLocalInput(Date.now()))
  const [notes, setNotes] = useState(batch.notes ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const g = Number(gross)
  const n = Number(net)
  const a = ini ? new Date(ini).getTime() : NaN
  const b = fim ? new Date(fim).getTime() : NaN
  const minutes = (b - a) / 60000
  const sub = ws.item(subId)

  async function submit() {
    if (!(g > 0) || !(n > 0)) return setError('Informe bruto e líquido maiores que zero.')
    if (n > g) return setError('Líquido maior que o bruto. Confira a pesagem.')
    if (!(a > 0) || !(b > 0)) return setError('Informe início e fim.')
    if (b < a) return setError('O fim está antes do início.')
    if (b > Date.now() + 60_000) return setError('O fim não pode ser no futuro.')
    setBusy(true)
    const result = await ws.rpc(
      'finish_production',
      {
        p_batch_id: batch.id,
        p_subproduct_id: subId || null,
        p_gross_qty: g,
        p_net_qty: n,
        p_started_at: new Date(a).toISOString(),
        p_finished_at: new Date(b).toISOString(),
        p_notes: notes,
      },
      `${batch.responsible} finalizou: ${num(n, 3)} kg de ${sub?.name ?? 'subproduto'} em ${duration(minutes)} (rend. ${pct((n / g) * 100)}).`,
    )
    setBusy(false)
    if (!result.ok) return setError(result.error ?? 'Erro ao finalizar.')
    ws.closeModal()
  }

  return (
    <Modal
      title="Finalizar produção"
      sub={`${batch.responsible} · ${insumo?.name ?? ''} · iniciada ${dateTime(batch.started_at ?? batch.recorded_at)}`}
      footer={
        <>
          <button className="btn" type="button" onClick={ws.closeModal}>
            Voltar
          </button>
          <button className="btn pri" type="button" disabled={busy} onClick={() => void submit()}>
            <Save /> Finalizar e dar entrada
          </button>
        </>
      }
    >
      {subs.length > 1 ? (
        <div className="f">
          <span className="flabel">Subproduto</span>
          <div className="chips">
            {subs.map((s) => (
              <button key={s.id} type="button" className={s.id === subId ? 'on' : ''} onClick={() => setSubId(s.id)}>
                {s.name}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="stockline">
          <span>Subproduto</span>
          <b>{sub?.name ?? '-'}</b>
        </div>
      )}
      <div className="form">
        <div className="f">
          <label htmlFor="fb">Bruto (kg)</label>
          <input id="fb" type="number" step="0.001" min="0" value={gross} onChange={(e) => setGross(e.target.value)} />
        </div>
        <div className="f">
          <label htmlFor="fl">Líquido (kg)</label>
          <input id="fl" type="number" step="0.001" min="0" autoFocus value={net} onChange={(e) => setNet(e.target.value)} />
        </div>
        <div className="f">
          <label htmlFor="fini">Início</label>
          <input id="fini" type="datetime-local" value={ini} onChange={(e) => setIni(e.target.value)} />
        </div>
        <div className="f">
          <label htmlFor="ffim">Fim</label>
          <input id="ffim" type="datetime-local" value={fim} onChange={(e) => setFim(e.target.value)} />
        </div>
      </div>
      <div className="calc">
        <div>
          <span>Rendimento</span>
          <b>{g > 0 && n > 0 ? pct((n / g) * 100) : '-'}</b>
        </div>
        <div>
          <span>Tempo</span>
          <b>{minutes > 0 ? duration(minutes) : '-'}</b>
        </div>
        <div>
          <span>Kg por hora</span>
          <b>{minutes > 0 && g > 0 ? `${num(g / (minutes / 60), 2)} kg/h` : '-'}</b>
        </div>
      </div>
      <div className="f">
        <label htmlFor="fo">Observação</label>
        <input id="fo" placeholder="Opcional" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <p className="hint" style={{ margin: 0 }}>
        Se esqueceram de finalizar na hora, corrija o horário de fim. A mudança fica registrada.
      </p>
      {error && <div className="hint err">{error}</div>}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Corrigir lote

export function LotEditModal({ batch }: { batch: Batch }) {
  const ws = useWs()
  const insumo = ws.item(batch.protein_id)
  const options = [...new Set([...(insumo ? ws.subsOf(insumo.id).map((s) => s.id) : []), ...(batch.subproduct_id ? [batch.subproduct_id] : [])])]
  const [subId, setSubId] = useState(batch.subproduct_id ?? '')
  const [gross, setGross] = useState(String(batch.gross_qty))
  const [net, setNet] = useState(String(batch.net_qty))
  const [shift, setShift] = useState<Shift>(batch.shift)
  const [notes, setNotes] = useState(batch.notes ?? '')
  const [who, setWho] = useState(batch.responsible ?? '')
  const [ini, setIni] = useState(batch.started_at ? toLocalInput(new Date(batch.started_at).getTime()) : '')
  const [fim, setFim] = useState(batch.finished_at ? toLocalInput(new Date(batch.finished_at).getTime()) : '')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const g = Number(gross)
  const n = Number(net)
  const names = [...new Set([batch.responsible ?? '', ...ws.team.filter((t) => t.active).map((t) => t.name)].filter(Boolean))]

  async function submit() {
    if (!(g > 0) || !(n > 0)) return setError('Informe bruto e líquido maiores que zero.')
    if (n > g) return setError('Líquido maior que o bruto. Confira a pesagem.')
    if (reason.trim().length < 3) return setError('Informe o motivo da correção.')
    const a = ini ? new Date(ini).toISOString() : null
    const b = fim ? new Date(fim).toISOString() : null
    if (a && b && b < a) return setError('O fim está antes do início.')
    setBusy(true)
    const result = await ws.rpc(
      'edit_batch',
      {
        p_batch_id: batch.id,
        p_protein_id: batch.protein_id,
        p_subproduct_id: subId || null,
        p_gross_qty: g,
        p_net_qty: n,
        p_shift: shift,
        p_responsible: who,
        p_notes: notes,
        p_started_at: a,
        p_finished_at: b,
        p_reason: reason.trim(),
      },
      'Lote corrigido.',
    )
    setBusy(false)
    if (!result.ok) return setError(result.error ?? 'Erro ao corrigir.')
    ws.closeModal()
  }

  return (
    <Modal
      title="Corrigir lote"
      sub={`${insumo?.name ?? ''} · ${dateTime(batch.recorded_at)} · ${batch.responsible ?? ''}`}
      footer={
        <>
          <button className="btn" type="button" onClick={ws.closeModal}>
            Cancelar
          </button>
          <button className="btn pri" type="button" disabled={busy} onClick={() => void submit()}>
            <Save /> Salvar correção
          </button>
        </>
      }
    >
      {options.length > 0 && (
        <div className="f">
          <span className="flabel">Subproduto</span>
          <div className="chips">
            {options.map((id) => (
              <button key={id} type="button" className={subId === id ? 'on' : ''} onClick={() => setSubId(id)}>
                {ws.item(id)?.name}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="form">
        <div className="f">
          <label htmlFor="lb">Bruto (kg)</label>
          <input id="lb" type="number" step="0.001" min="0" value={gross} onChange={(e) => setGross(e.target.value)} />
        </div>
        <div className="f">
          <label htmlFor="ll">Líquido (kg)</label>
          <input id="ll" type="number" step="0.001" min="0" value={net} onChange={(e) => setNet(e.target.value)} />
        </div>
        <div className="f">
          <label htmlFor="lt">Turno</label>
          <select id="lt" value={shift} onChange={(e) => setShift(e.target.value as Shift)}>
            <option value="manha">Manhã</option>
            <option value="tarde">Tarde</option>
            <option value="noite">Noite</option>
          </select>
        </div>
        <div className="f">
          <label htmlFor="lo">Observação</label>
          <input id="lo" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="f">
          <label htmlFor="lq">Quem produziu</label>
          <select id="lq" value={who} onChange={(e) => setWho(e.target.value)}>
            {names.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </div>
        <div className="f" />
        {batch.started_at && (
          <>
            <div className="f">
              <label htmlFor="lini">Início</label>
              <input id="lini" type="datetime-local" value={ini} onChange={(e) => setIni(e.target.value)} />
            </div>
            <div className="f">
              <label htmlFor="lfim">Fim</label>
              <input id="lfim" type="datetime-local" value={fim} onChange={(e) => setFim(e.target.value)} />
            </div>
          </>
        )}
        <div className="f full">
          <label htmlFor="lm">Motivo da correção</label>
          <input id="lm" placeholder="Ex.: pesagem do líquido errada" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </div>
      <div className="stockline">
        <span>Rendimento</span>
        <b>
          {pct(batch.yield_pct)} → {g > 0 && n > 0 ? pct((n / g) * 100) : '-'}
        </b>
      </div>
      {error && <div className="hint err">{error}</div>}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Tela Produção

export function ProducaoView() {
  const ws = useWs()
  const [fIns, setFIns] = useState('')
  const [fSub, setFSub] = useState('')
  const insumosComLote = useMemo(
    () =>
      [...new Set(ws.doneBatches.map((b) => b.protein_id))]
        .map((id) => ws.item(id))
        .filter((i): i is NonNullable<typeof i> => !!i)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ws.doneBatches, ws.items],
  )
  const subsFiltro = ws.items
    .filter((i) => i.kind === 'subproduto' && (!fIns || ws.sourcesOf(i.id).some((s) => s.id === fIns)))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  const rows = ws.doneBatches.filter((b) => (!fIns || b.protein_id === fIns) && (!fSub || b.subproduct_id === fSub))
  return (
    <>
      <PageHead
        eyebrow="Operação"
        title="Produção"
        lead="Transforma a proteína em subproduto. Ao iniciar, baixa o peso bruto do insumo; ao finalizar, dá entrada do peso líquido no subproduto e registra o tempo."
        right={
          ws.can('producao') && (
            <button className="btn pri" type="button" onClick={() => ws.openProduction()}>
              <Plus /> Iniciar produção
            </button>
          )
        }
      />
      <AberturaBanner />
      <ProductionCards />
      <h2 style={{ fontSize: 16, margin: '6px 0 0' }}>Lotes finalizados</h2>
      <div className="form">
        <div className="f">
          <label htmlFor="fins">Insumo</label>
          <select
            id="fins"
            value={fIns}
            onChange={(e) => {
              setFIns(e.target.value)
              setFSub('')
            }}
          >
            <option value="">Todos</option>
            {insumosComLote.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </div>
        <div className="f">
          <label htmlFor="fsub">Subproduto</label>
          <select id="fsub" value={fSub} onChange={(e) => setFSub(e.target.value)}>
            <option value="">Todos</option>
            {subsFiltro.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <LotsTable rows={rows} full />
      <p className="hint" style={{ margin: 0 }}>
        Lotes lançados antes da produção em duas etapas não têm horário de início e fim, por isso aparecem sem tempo. Lotes sem
        subproduto são anteriores aos subprodutos.
      </p>
    </>
  )
}
