import { useEffect, useState } from 'react'
import { Pencil, Save } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { brl, dateTime, num, slugify } from '../lib/format'
import type { AuditLog, Protein, StockAudit } from '../types'
import { useWs } from './context'
import { CATEGORY_LABEL, CATEGORY_ORDER, categoryName, controlled } from './derive'
import { Empty, Modal, PageHead, Seg } from './ui'

const unitText = (u: string) => (u === 'l' ? 'L' : u)
type Entry = { item: Protein; loc: string; key: string }

export function AuditoriaView() {
  const ws = useWs()
  const [locSel, setLocSel] = useState('')
  const [tipo, setTipo] = useState<'todos' | 'insumo' | 'subproduto'>('todos')
  const [cat, setCat] = useState('todas')
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [phase, setPhase] = useState<'lista' | 'conf'>('lista')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [seenPreset, setSeenPreset] = useState<number | null>(null)

  // "Contar todos" vindo da tela Estoque
  if (ws.auditPreset && ws.auditPreset.nonce !== seenPreset) {
    setSeenPreset(ws.auditPreset.nonce)
    setLocSel(ws.auditPreset.loc)
    setTipo('todos')
    setCat('todas')
    setCounts({})
    setPhase('lista')
    setError('')
  }

  const active = ws.activeLocations
  const todos = locSel === '*' && ws.multi
  const audLoc = todos
    ? '*'
    : ws.location(locSel)?.active
      ? locSel
      : (active.find((l) => !l.opened) ?? active[0])?.id ?? ''
  const audLs = todos ? active.map((l) => l.id) : audLoc ? [audLoc] : []
  const abre = audLs.some((l) => !ws.location(l)?.opened)
  const fTipo = abre ? 'todos' : tipo
  const fCat = abre ? 'todas' : cat
  const nomeLoc = todos ? 'Todos os estoques' : ws.locationName(audLoc)
  const filtroTxt = [
    !abre && tipo !== 'todos' ? (tipo === 'insumo' ? 'Insumos' : 'Subprodutos') : 'Insumos e subprodutos',
    !abre && tipo !== 'subproduto' && cat !== 'todas' ? CATEGORY_LABEL[cat] : '',
  ]
    .filter(Boolean)
    .join(' · ')

  const groups: Array<[string, Entry[]]> = []
  for (const loc of audLs) {
    const xs = controlled(ws)
      .filter(
        (x) =>
          (x.default_location_id === loc || Math.abs(ws.balance(x.id, loc)) > 1e-9) &&
          (fTipo === 'todos' || x.kind === fTipo) &&
          (fTipo === 'subproduto' || fCat === 'todas' || (x.kind === 'insumo' && x.category === fCat)),
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }))
      .map((item) => ({ item, loc, key: `${item.id}|${loc}` }))
    const prefix = todos ? `${ws.locationName(loc)} · ` : ''
    const subs = xs.filter((e) => e.item.kind === 'subproduto')
    if (subs.length) groups.push([`${prefix}Subprodutos`, subs])
    for (const c of CATEGORY_ORDER) {
      const list = xs.filter((e) => e.item.kind === 'insumo' && e.item.category === c)
      if (list.length) groups.push([`${prefix}${CATEGORY_LABEL[c]}`, list])
    }
  }
  const entries = groups.flatMap((g) => g[1])
  const hasCount = (e: Entry) => counts[e.key] != null && counts[e.key] !== ''
  const counted = entries.filter(hasCount)
  const cats = CATEGORY_ORDER.filter((c) => controlled(ws).some((i) => i.kind === 'insumo' && i.category === c))
  const pending = active.filter((l) => !l.opened)

  function reset() {
    setCounts({})
    setPhase('lista')
    setError('')
  }

  async function downloadSheet() {
    setPdfBusy(true)
    try {
      const [{ jsPDF }, autoTableModule] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
      const autoTable = autoTableModule.default
      const doc = new jsPDF({ unit: 'mm', format: 'a4' })
      const width = doc.internal.pageSize.getWidth()
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(16)
      doc.setTextColor(20)
      doc.text('Folha de contagem', 14, 18)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10)
      doc.setTextColor(90)
      doc.text(`${ws.account?.name ?? ''} · ${nomeLoc} · ${abre ? 'Contagem completa' : filtroTxt} · ${entries.length} itens`, 14, 25)
      doc.text(`Emitida em ${dateTime(new Date().toISOString())} por ${ws.profile.full_name || ws.profile.email}`, 14, 30.5)
      doc.setTextColor(30)
      doc.text('Data da contagem: ____/____/______      Início: ____:____      Fim: ____:____', 14, 40)
      doc.text('Quem contou: ___________________________________________', 14, 47)
      const body: unknown[] = []
      for (const [title, list] of groups) {
        body.push([
          { content: title.toUpperCase(), colSpan: 5, styles: { fillColor: [244, 244, 245], fontStyle: 'bold', textColor: [100, 100, 110], fontSize: 8 } },
        ])
        for (const e of list) body.push([e.item.name, categoryName(e.item), unitText(e.item.unit), '', ''])
      }
      autoTable(doc, {
        startY: 53,
        head: [['Item', 'Categoria', 'Unidade', 'Contado', 'Observação']],
        body: body as never,
        theme: 'grid',
        styles: { font: 'helvetica', fontSize: 9.5, cellPadding: 2.6, textColor: [30, 30, 35], lineColor: [210, 210, 215], lineWidth: 0.2, minCellHeight: 9, valign: 'middle' },
        headStyles: { fillColor: [217, 45, 32], textColor: 255, fontStyle: 'bold' },
        columnStyles: { 0: { cellWidth: 66 }, 1: { cellWidth: 28 }, 2: { cellWidth: 22, halign: 'center' }, 3: { cellWidth: 28 }, 4: { cellWidth: 'auto' } },
        margin: { left: 14, right: 14, bottom: 18 },
      })
      const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY
      let y = finalY + 14
      if (y > 265) {
        doc.addPage()
        y = 24
      }
      doc.setFontSize(10)
      doc.text('Assinatura de quem contou: _______________________________', 14, y)
      doc.text('Conferido por: _______________________________', 14, y + 9)
      const pages = doc.getNumberOfPages()
      for (let i = 1; i <= pages; i++) {
        doc.setPage(i)
        doc.setFontSize(8)
        doc.setTextColor(140)
        doc.text('Contagem cega: a folha não mostra o saldo do sistema. Anote o que encontrar, inclusive zero.', 14, 289)
        doc.text(`${i}/${pages}`, width - 14, 289, { align: 'right' })
      }
      const t = new Date()
      doc.save(`folha-contagem-${slugify(nomeLoc)}-${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}.pdf`)
      ws.toast('Folha de contagem baixada.')
    } catch {
      ws.toast('Não foi possível gerar o PDF agora. Tente de novo.', 'err')
    } finally {
      setPdfBusy(false)
    }
  }

  function goConfirm() {
    const empty = entries.filter((e) => !hasCount(e))
    if (abre && empty.length) return setError(`Com abertura pendente todos os itens precisam de contagem. Use 0 para o que não tem. Faltam ${empty.length}.`)
    if (empty.length === entries.length) return setError('Lance pelo menos um item contado.')
    if (entries.some((e) => hasCount(e) && !(Number(counts[e.key]) >= 0))) return setError('As quantidades contadas não podem ser negativas.')
    setError('')
    setPhase('conf')
    window.scrollTo(0, 0)
  }

  async function save() {
    const byLoc = audLs
      .map((loc) => ({
        location_id: loc,
        items: counted.filter((e) => e.loc === loc).map((e) => ({ item_id: e.item.id, counted: Number(counts[e.key]) })),
      }))
      .filter((g) => g.items.length)
    setBusy(true)
    const opening = audLs.filter((l) => !ws.location(l)?.opened).map((l) => ws.locationName(l))
    const result = await ws.rpc<number>('register_audit', { p_filter: (todos ? 'Contagem geral · ' : '') + filtroTxt, p_groups: byLoc })
    setBusy(false)
    if (!result.ok) return setError(result.error ?? 'Erro ao registrar.')
    const diffs = counted.filter((e) => Math.abs(Number(counts[e.key]) - ws.balance(e.item.id, e.loc)) > 1e-9).length
    ws.toast(
      `${byLoc.length > 1 ? `${byLoc.length} auditorias registradas (uma por estoque)` : 'Auditoria registrada'}: ${
        diffs ? `${diffs} ajuste(s)` : 'nenhuma diferença'
      }.${opening.length ? ` Saldo inicial de ${opening.join(', ')}.` : ''}`,
    )
    reset()
    window.scrollTo(0, 0)
  }

  let totalDiff = 0
  let withDiff = 0
  const confRows = counted.map((e) => {
    const sys = ws.balance(e.item.id, e.loc)
    const c = Number(counts[e.key])
    const d = c - sys
    const v = d * (e.item.cost ?? 0)
    if (Math.abs(d) > 1e-9) {
      withDiff += 1
      totalDiff += v
    }
    return { e, sys, c, d, v }
  })

  return (
    <>
      <PageHead
        eyebrow="Operação"
        title={abre && !todos ? 'Auditoria de abertura' : 'Auditoria'}
        lead={
          todos
            ? 'Contagem de todos os estoques de uma vez. A folha e a lista saem separadas por estoque; ao confirmar, cada estoque ganha a sua auditoria no histórico.'
            : abre
              ? 'Conte o estoque inteiro uma vez. O que for contado vira o saldo inicial deste estoque.'
              : 'Baixe a folha, entregue para quem vai contar, depois lance o que foi contado e confira as diferenças.'
        }
      />
      <section className="panel">
        <h2>1. O que contar</h2>
        <div className="form" style={{ gridTemplateColumns: `repeat(${ws.multi ? 2 : 1}, minmax(0, 1fr))` }}>
          {ws.multi && (
            <div className="f">
              <label htmlFor="aloc">Estoque</label>
              <select
                id="aloc"
                value={todos ? '*' : audLoc}
                disabled={phase === 'conf'}
                onChange={(e) => {
                  setLocSel(e.target.value)
                  reset()
                }}
              >
                <option value="*">Todos os estoques{pending.length ? ' · abertura pendente' : ''}</option>
                {active.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                    {l.opened ? '' : ' · abertura pendente'}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="f">
            <span className="flabel">Filtro</span>
            <div className="row">
              <Seg
                value={fTipo}
                disabled={abre || phase === 'conf'}
                onChange={(v) => {
                  setTipo(v)
                  reset()
                }}
                options={[
                  ['todos', 'Tudo'],
                  ['insumo', 'Insumos'],
                  ['subproduto', 'Subprodutos'],
                ]}
              />
              {fTipo !== 'subproduto' && (
                <Seg
                  value={fCat}
                  disabled={abre || phase === 'conf'}
                  onChange={(v) => {
                    setCat(v)
                    reset()
                  }}
                  options={[['todas', 'Todas'], ...cats.map((c) => [c, CATEGORY_LABEL[c]] as [string, string])]}
                />
              )}
            </div>
          </div>
        </div>
        {abre && (
          <p className="hint" style={{ margin: 0 }}>
            {todos
              ? `Há estoque com abertura pendente (${pending.map((l) => l.name).join(', ')}): a contagem precisa ser completa, por isso os filtros ficam travados.`
              : 'Na abertura o estoque é contado inteiro, por isso os filtros ficam travados.'}
          </p>
        )}
        <div className="bar">
          <span className="hint">
            {entries.length} {entries.length === 1 ? 'linha' : 'linhas'} · {nomeLoc} · {filtroTxt}
          </span>
          <button className="btn" type="button" disabled={!entries.length || pdfBusy} onClick={() => void downloadSheet()}>
            <Save /> {pdfBusy ? 'Gerando PDF…' : 'Baixar folha de contagem (PDF)'}
          </button>
        </div>
        <p className="hint" style={{ margin: 0 }}>
          A folha sai sem o saldo do sistema (contagem cega), com espaço para a quantidade contada, observação e assinatura.
        </p>
      </section>

      <section className="panel">
        <h2>2. {phase === 'conf' ? 'Conferir diferenças' : 'Lançar a contagem'}</h2>
        {!entries.length ? (
          <Empty>Nenhum item neste estoque com esse filtro.</Empty>
        ) : phase === 'lista' ? (
          <>
            <div className="tablewrap">
              <table style={{ minWidth: 520 }}>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Categoria</th>
                    <th>Unidade</th>
                    <th className="num">Contado</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map(([title, list]) => (
                    <GroupRows key={title} title={title}>
                      {list.map((e) => (
                        <tr key={e.key}>
                          <td className="t">{e.item.name}</td>
                          <td className="t">{categoryName(e.item)}</td>
                          <td>{unitText(e.item.unit)}</td>
                          <td className="num">
                            <input
                              className="cnt"
                              type="number"
                              step="0.001"
                              min="0"
                              value={counts[e.key] ?? ''}
                              aria-label={`Contado ${e.item.name}${todos ? ` em ${ws.locationName(e.loc)}` : ''}`}
                              onChange={(ev) => setCounts({ ...counts, [e.key]: ev.target.value })}
                            />
                          </td>
                        </tr>
                      ))}
                    </GroupRows>
                  ))}
                </tbody>
              </table>
            </div>
            {error && <div className="hint err">{error}</div>}
            <div className="bar">
              {abre ? (
                <button
                  className="btn sm ghost"
                  type="button"
                  onClick={() => setCounts(Object.fromEntries(entries.map((e) => [e.key, counts[e.key] ?? String(Math.max(0, ws.balance(e.item.id, e.loc)))])))}
                >
                  Preencher vazios com o saldo atual
                </button>
              ) : (
                <span className="hint">Item em branco fica fora desta auditoria.</span>
              )}
              <button className="btn pri" type="button" onClick={goConfirm}>
                Conferir diferenças
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="tiles t3">
              <div className="tile">
                <span>Itens contados</span>
                <b>{counted.length}</b>
                <small>de {entries.length} da folha</small>
              </div>
              <div className={`tile ${withDiff ? 'warn' : 'okt'}`}>
                <span>Com diferença</span>
                <b>{withDiff}</b>
                <small>{withDiff ? 'viram ajuste ao confirmar' : 'tudo bate com o sistema'}</small>
              </div>
              <div className="tile">
                <span>Diferença em valor</span>
                <b>{ws.showCosts ? brl(totalDiff) : '-'}</b>
                <small>pelo custo médio atual</small>
              </div>
            </div>
            <div className="tablewrap">
              <table style={{ minWidth: todos ? 700 : 600 }}>
                <thead>
                  <tr>
                    <th>Item</th>
                    {todos && <th>Estoque</th>}
                    <th className="num">Sistema</th>
                    <th className="num">Contado</th>
                    <th className="num">Diferença</th>
                    {ws.showCosts && <th className="num">Valor</th>}
                  </tr>
                </thead>
                <tbody>
                  {confRows.map(({ e, sys, c, d, v }) => (
                    <tr key={e.key}>
                      <td className="t">{e.item.name}</td>
                      {todos && <td className="t">{ws.locationName(e.loc)}</td>}
                      <td className="num">
                        {num(sys, 3)} {unitText(e.item.unit)}
                      </td>
                      <td className="num">
                        {num(c, 3)} {unitText(e.item.unit)}
                      </td>
                      <td className={`num${d < -1e-9 ? ' neg' : d > 1e-9 ? ' pos' : ''}`}>
                        {Math.abs(d) < 1e-9 ? '-' : `${d > 0 ? '+' : ''}${num(d, 3)} ${unitText(e.item.unit)}`}
                      </td>
                      {ws.showCosts && <td className={`num${v < 0 ? ' neg' : v > 0 ? ' pos' : ''}`}>{Math.abs(d) < 1e-9 ? '-' : brl(v)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {error && <div className="hint err">{error}</div>}
            <div className="bar">
              <button className="btn" type="button" onClick={() => setPhase('lista')}>
                Voltar e editar
              </button>
              <button className="btn pri" type="button" disabled={busy} onClick={() => void save()}>
                <Save /> {abre && !todos ? 'Salvar saldo inicial' : withDiff ? 'Confirmar ajustes' : 'Registrar auditoria'}
              </button>
            </div>
          </>
        )}
      </section>

      <section className="panel">
        <h2>Histórico de auditorias</h2>
        {ws.audits.length ? (
          <div className="tablewrap">
            <table style={{ minWidth: 760 }}>
              <thead>
                <tr>
                  <th>Data / hora</th>
                  {ws.multi && <th>Estoque</th>}
                  <th>Filtro</th>
                  <th className="num">Itens</th>
                  <th className="num">Com diferença</th>
                  {ws.showCosts && <th className="num">Diferença (R$)</th>}
                  <th>Responsável</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {ws.audits.slice(0, 20).map((a) => {
                  const r = auditSummary(ws, a)
                  return (
                    <tr key={a.id} className={a.canceled_at ? 'cx' : ''}>
                      <td>
                        {dateTime(a.created_at)} {a.is_opening && <span className="pill p-info">Abertura</span>}{' '}
                        {a.canceled_at && <span className="pill p-zero">Cancelada</span>}
                      </td>
                      {ws.multi && <td className="t">{ws.locationName(a.location_id)}</td>}
                      <td className="t">{a.filter_label || '-'}</td>
                      <td className="num">{r.count}</td>
                      <td className="num">{r.withDiff}</td>
                      {ws.showCosts && <td className={`num${r.value < 0 ? ' neg' : r.value > 0 ? ' pos' : ''}`}>{brl(r.value)}</td>}
                      <td className="t">{a.created_by_name}</td>
                      <td>
                        <button className="linkbtn" type="button" onClick={() => ws.openModal(<AuditModal audit={a} />)}>
                          Ver
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>Nenhuma auditoria ainda.</Empty>
        )}
      </section>
    </>
  )
}

function GroupRows({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <tr>
        <td colSpan={4} className="grp">
          {title}
        </td>
      </tr>
      {children}
    </>
  )
}

function auditSummary(ws: ReturnType<typeof useWs>, audit: StockAudit) {
  const items = ws.auditItems.filter((i) => i.audit_id === audit.id)
  let withDiff = 0
  let value = 0
  for (const i of items) {
    const d = i.counted_qty - i.system_qty
    if (Math.abs(d) > 1e-9) {
      withDiff += 1
      value += d * (i.unit_cost ?? 0)
    }
  }
  return { count: items.length, withDiff, value, items }
}

export function AuditModal({ audit, mode = 'view' }: { audit: StockAudit; mode?: 'view' | 'edit' | 'cancel' }) {
  const ws = useWs()
  const summary = auditSummary(ws, audit)
  const [edits, setEdits] = useState<Record<string, string>>(() =>
    Object.fromEntries(summary.items.map((i) => [i.item_id, String(i.counted_qty)])),
  )
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [logs, setLogs] = useState<AuditLog[]>([])
  const editing = mode === 'edit'
  const canceling = mode === 'cancel'
  const canAct = ws.can('auditoria') && !audit.canceled_at
  const adjustments = ws.movements.filter((m) => m.audit_id === audit.id && !m.canceled_at).length

  useEffect(() => {
    let alive = true
    void supabase
      ?.from('stock_audit_logs_for_current_user')
      .select('*')
      .eq('audit_id', audit.id)
      .order('edited_at', { ascending: false })
      .then(({ data }) => {
        if (alive) setLogs((data ?? []) as AuditLog[])
      })
    return () => {
      alive = false
    }
  }, [audit.id])

  async function submit() {
    if (reason.trim().length < 3) return setError('Informe o motivo.')
    setBusy(true)
    let result
    if (canceling) {
      result = await ws.rpc('cancel_audit', { p_audit_id: audit.id, p_reason: reason.trim() }, 'Auditoria cancelada. Ajustes desfeitos.')
    } else {
      const values = summary.items.map((i) => ({ item_id: i.item_id, counted: edits[i.item_id] === '' ? null : Number(edits[i.item_id]) }))
      if (values.some((v) => v.counted == null || !(v.counted >= 0))) {
        setBusy(false)
        return setError('Todo item precisa de um contado (0 ou mais).')
      }
      result = await ws.rpc<number>('correct_audit', { p_audit_id: audit.id, p_items: values, p_reason: reason.trim() })
      if (result.ok) ws.toast(`Auditoria corrigida: ${result.data} ${result.data === 1 ? 'item' : 'itens'}.`)
    }
    setBusy(false)
    if (!result.ok) return setError(result.error ?? 'Erro.')
    ws.closeModal()
  }

  return (
    <Modal
      title={canceling ? 'Cancelar auditoria' : editing ? 'Corrigir auditoria' : `Auditoria${audit.is_opening ? ' de abertura' : ''}`}
      sub={`${ws.locationName(audit.location_id)} · ${dateTime(audit.created_at)} · ${audit.created_by_name} · ${audit.filter_label}`}
      footer={
        editing || canceling ? (
          <>
            <button className="btn" type="button" onClick={() => ws.openModal(<AuditModal audit={audit} />)}>
              Voltar
            </button>
            <button className={`btn ${canceling ? 'dangerfill' : 'pri'}`} type="button" disabled={busy} onClick={() => void submit()}>
              {canceling ? (
                'Cancelar auditoria'
              ) : (
                <>
                  <Save /> Salvar correção
                </>
              )}
            </button>
          </>
        ) : (
          <>
            {canAct && (
              <>
                <button
                  className="btn danger"
                  type="button"
                  style={{ marginRight: 'auto' }}
                  onClick={() => ws.openModal(<AuditModal audit={audit} mode="cancel" />)}
                >
                  Cancelar auditoria
                </button>
                <button className="btn" type="button" onClick={() => ws.openModal(<AuditModal audit={audit} mode="edit" />)}>
                  <Pencil /> Corrigir contagem
                </button>
              </>
            )}
            <button className="btn" type="button" onClick={ws.closeModal}>
              Fechar
            </button>
          </>
        )
      }
    >
      {audit.canceled_at && (
        <div className="alert">
          <div>
            <b>Auditoria cancelada</b> em {dateTime(audit.canceled_at)}
            {audit.canceled_by_name ? ` por ${audit.canceled_by_name}` : ''}: {audit.cancel_reason}. Os ajustes dela foram desfeitos.
          </div>
        </div>
      )}
      {canceling ? (
        <div className="stockline">
          <span>Efeito no estoque</span>
          <b>
            Desfaz os {adjustments} ajustes desta auditoria em {ws.locationName(audit.location_id)}.
            {audit.is_opening && !ws.audits.some((o) => o.id !== audit.id && !o.canceled_at && o.location_id === audit.location_id)
              ? ' O estoque volta para abertura pendente.'
              : ''}
          </b>
        </div>
      ) : (
        <>
          <div className="calc">
            <div>
              <span>Itens contados</span>
              <b>{summary.count}</b>
            </div>
            <div>
              <span>Com diferença</span>
              <b>{summary.withDiff}</b>
            </div>
            <div>
              <span>Diferença</span>
              <b>{ws.showCosts ? brl(summary.value) : '-'}</b>
            </div>
          </div>
          <div className="tablewrap">
            <table style={{ minWidth: 0 }}>
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Sistema</th>
                  <th className="num">Contado</th>
                  <th className="num">Diferença</th>
                  {ws.showCosts && <th className="num">Valor</th>}
                </tr>
              </thead>
              <tbody>
                {summary.items.map((i) => {
                  const item = ws.item(i.item_id)
                  const c = editing ? Number(edits[i.item_id]) : i.counted_qty
                  const d = c - i.system_qty
                  return (
                    <tr key={i.id}>
                      <td className="t">{item?.name ?? '-'}</td>
                      <td className="num">{num(i.system_qty, 3)}</td>
                      <td className="num">
                        {editing ? (
                          <input
                            className="cnt"
                            type="number"
                            step="0.001"
                            min="0"
                            value={edits[i.item_id] ?? ''}
                            aria-label={`Contado ${item?.name ?? ''}`}
                            onChange={(e) => setEdits({ ...edits, [i.item_id]: e.target.value })}
                          />
                        ) : (
                          num(i.counted_qty, 3)
                        )}
                      </td>
                      <td className={`num${d < -1e-9 ? ' neg' : d > 1e-9 ? ' pos' : ''}`}>
                        {!Number.isFinite(d) || Math.abs(d) < 1e-9 ? '-' : `${d > 0 ? '+' : ''}${num(d, 3)}`}
                      </td>
                      {ws.showCosts && <td className="num">{Math.abs(d) < 1e-9 ? '-' : brl(d * (i.unit_cost ?? 0))}</td>}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {editing || canceling ? (
        <>
          <div className="f">
            <label htmlFor="amot">Motivo {canceling ? 'do cancelamento' : 'da correção'}</label>
            <input
              id="amot"
              value={reason}
              placeholder={canceling ? 'Ex.: contagem feita no estoque errado' : 'Ex.: contei a caixa de arroz duas vezes'}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <p className="hint" style={{ margin: 0 }}>
            {canceling
              ? 'Nada é apagado: a auditoria fica riscada no histórico e os ajustes aparecem cancelados.'
              : 'Muda o contado. O ajuste do item é refeito (sistema da época × novo contado) e a mudança fica no histórico.'}
          </p>
        </>
      ) : (
        <>
          {logs.length > 0 && (
            <ul className="rules">
              {logs.map((log) => (
                <li key={log.id}>
                  <b>
                    Corrigida em {dateTime(log.edited_at)} · {log.editor_name}
                  </b>
                  {log.changes} ({log.reason})
                </li>
              ))}
            </ul>
          )}
          <p className="hint" style={{ margin: 0 }}>
            O saldo do sistema é o da hora da auditoria. Cada diferença virou um ajuste ligado a esta auditoria; para mudar, use Corrigir ou
            Cancelar aqui.
          </p>
        </>
      )}
      {error && <div className="hint err">{error}</div>}
    </Modal>
  )
}
