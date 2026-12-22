import { useEffect, useState } from 'react'
import { ArrowRight, Plus, Save, X } from 'lucide-react'
import { brl, num } from '../lib/format'
import type { Protein } from '../types'
import { useWs, type LancKind } from './context'
import { controlled, goesToProduction } from './derive'
import { ItemOptions } from './common'

const unitText = (u: string) => (u === 'l' ? 'L' : u)

type EntryLine = { item: string; qty: string; unit: 'compra' | 'estoque'; cost: string; loc: string }
type MoveLine = { item: string; qty: string; loc: string }

const META: Record<LancKind, { title: string; sub: string }> = {
  entrada: { title: 'Entrada', sub: 'Insumos que chegaram do fornecedor. Lance a entrega inteira de uma vez.' },
  saida: { title: 'Saída', sub: 'Para o balcão de montagem. O que sai não volta para o estoque.' },
  transf: { title: 'Transferência', sub: 'De um estoque para outro. O total não muda: sai de um e entra no outro.' },
}

// O painel fica sempre montado: fechar sem salvar guarda o rascunho.
export function LancamentosDrawer() {
  const ws = useWs()
  const kind = ws.lanc === 'ficha' ? null : ws.lanc
  const [entry, setEntry] = useState({ forn: '', nf: '', lines: [{ item: '', qty: '', unit: 'compra', cost: '', loc: '' }] as EntryLine[] })
  const [exit, setExit] = useState<MoveLine[]>([{ item: '', qty: '', loc: '' }])
  const [transf, setTransf] = useState({ from: '', to: '', lines: [{ item: '', qty: '', loc: '' }] as MoveLine[] })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!kind) return
    document.body.style.overflow = 'hidden'
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') ws.setLanc(null)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', onKey)
    }
  }, [kind, ws])

  if (!kind) return null
  const perm = kind === 'entrada' ? 'recebimento' : kind === 'saida' ? 'saida' : 'transferencia'
  if (!ws.can(perm)) return null

  let body: React.ReactNode
  let foot: React.ReactNode

  if (kind === 'entrada') {
    const items = ws.items.filter((i) => i.active && i.kind === 'insumo' && i.stock_controlled)
    const lineLoc = (l: EntryLine) => {
      const it = ws.item(l.item)
      return l.loc && ws.location(l.loc)?.active ? l.loc : it ? ws.bestLocation(it) : ws.activeLocations[0]?.id ?? ''
    }
    const factorOf = (l: EntryLine) => {
      const it = ws.item(l.item)
      return it && l.unit === 'compra' ? it.purchase_factor : 1
    }
    const qtyOf = (l: EntryLine) => (Number(l.qty) || 0) * factorOf(l)
    const total = entry.lines.reduce((sum, l) => sum + (Number(l.qty) || 0) * (Number(l.cost) || 0), 0)
    const setLine = (index: number, patch: Partial<EntryLine>) =>
      setEntry({ ...entry, lines: entry.lines.map((l, i) => (i === index ? { ...l, ...patch } : l)) })

    body = (
      <>
        <div className="formhead">
          <div className="f">
            <label htmlFor="rforn">Fornecedor</label>
            <input id="rforn" value={entry.forn} placeholder="Ex.: Atacadão" onChange={(e) => setEntry({ ...entry, forn: e.target.value })} />
          </div>
          <div className="f">
            <label htmlFor="rnf">Nota fiscal</label>
            <input id="rnf" value={entry.nf} placeholder="Opcional" onChange={(e) => setEntry({ ...entry, nf: e.target.value })} />
          </div>
          <div className="f">
            <label>Registrado por</label>
            <input value={`${ws.profile.full_name || ws.profile.email} · agora`} disabled />
          </div>
        </div>
        <div className="tablewrap">
          <table className="lines" style={{ minWidth: ws.multi ? 860 : 740 }}>
            <thead>
              <tr>
                <th style={{ width: ws.multi ? '24%' : '30%' }}>Insumo</th>
                <th style={{ width: '10%' }}>Quantidade</th>
                <th style={{ width: '13%' }}>Unidade</th>
                {ws.showCosts && <th style={{ width: '12%' }}>Custo por unidade</th>}
                {ws.multi && <th style={{ width: '18%' }}>Estoque</th>}
                <th className="num">Entra</th>
                <th className="num">Saldo{ws.multi ? ' no estoque' : ''}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {entry.lines.map((l, index) => {
                const it = ws.item(l.item)
                const q = qtyOf(l)
                const loc = lineLoc(l)
                return (
                  <tr key={index}>
                    <td>
                      <select
                        aria-label={`Insumo da linha ${index + 1}`}
                        value={l.item}
                        onChange={(e) => {
                          const next = ws.item(e.target.value)
                          setLine(index, {
                            item: e.target.value,
                            unit: next && next.purchase_factor !== 1 ? 'compra' : 'estoque',
                            cost: '',
                            loc: next ? ws.bestLocation(next) : '',
                          })
                        }}
                      >
                        <ItemOptions items={items} value={l.item} />
                      </select>
                    </td>
                    <td>
                      <input type="number" step="0.001" min="0" aria-label={`Quantidade da linha ${index + 1}`} value={l.qty} onChange={(e) => setLine(index, { qty: e.target.value })} />
                    </td>
                    <td>
                      <select aria-label={`Unidade da linha ${index + 1}`} value={l.unit} onChange={(e) => setLine(index, { unit: e.target.value as EntryLine['unit'] })}>
                        {it ? (
                          <>
                            {it.purchase_factor !== 1 && <option value="compra">{it.purchase_unit || `${num(it.purchase_factor)} ${unitText(it.unit)}`}</option>}
                            <option value="estoque">{unitText(it.unit)}</option>
                          </>
                        ) : (
                          <option>-</option>
                        )}
                      </select>
                    </td>
                    {ws.showCosts && (
                      <td>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          aria-label={`Custo da linha ${index + 1}`}
                          value={l.cost}
                          placeholder={it?.cost != null ? brl(it.cost * factorOf(l)) : ''}
                          onChange={(e) => setLine(index, { cost: e.target.value })}
                        />
                      </td>
                    )}
                    {ws.multi && (
                      <td>
                        <select aria-label={`Estoque da linha ${index + 1}`} value={loc} onChange={(e) => setLine(index, { loc: e.target.value })}>
                          {ws.activeLocations.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.name}
                            </option>
                          ))}
                        </select>
                      </td>
                    )}
                    <td className="num">{it && q ? `${num(q, 3)} ${unitText(it.unit)}` : '-'}</td>
                    <td className="num">{it && q ? `${num(ws.balance(it.id, loc), 3)} → ${num(ws.balance(it.id, loc) + q, 3)}` : '-'}</td>
                    <td className="del">
                      <button
                        type="button"
                        aria-label={`Remover linha ${index + 1}`}
                        disabled={entry.lines.length < 2}
                        onClick={() => setEntry({ ...entry, lines: entry.lines.filter((_, i) => i !== index) })}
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
                <td colSpan={8}>
                  <button
                    className="btn sm ghost"
                    type="button"
                    onClick={() =>
                      setEntry({ ...entry, lines: [...entry.lines, { item: '', qty: '', unit: 'compra', cost: '', loc: entry.lines.at(-1)?.loc ?? '' }] })
                    }
                  >
                    <Plus /> Adicionar item
                  </button>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </>
    )
    foot = (
      <>
        <span className="hint">{ws.showCosts ? <>Total da entrega: <b>{brl(total)}</b></> : `${entry.lines.filter((l) => l.item).length} itens`}</span>
        <button
          className="btn pri"
          type="button"
          disabled={busy}
          onClick={async () => {
            const ok = entry.lines.filter((l) => l.item || l.qty)
            if (!ok.length) return setError('Adicione pelo menos um insumo.')
            if (ok.some((l) => !l.item || !(Number(l.qty) > 0))) return setError('Toda linha precisa de insumo e quantidade maior que zero.')
            setBusy(true)
            const result = await ws.rpc(
              'register_entry',
              {
                p_supplier: entry.forn,
                p_invoice: entry.nf,
                p_lines: ok.map((l) => ({
                  item_id: l.item,
                  quantity: qtyOf(l),
                  unit_cost: l.cost === '' ? null : Number(l.cost) / factorOf(l),
                  location_id: lineLoc(l),
                })),
              },
              `Entrada registrada: ${ok.length} ${ok.length === 1 ? 'item' : 'itens'}.`,
            )
            setBusy(false)
            if (!result.ok) return setError(result.error ?? 'Erro ao registrar.')
            setError('')
            setEntry({ forn: '', nf: '', lines: [{ item: '', qty: '', unit: 'compra', cost: '', loc: '' }] })
            ws.setLanc(null)
          }}
        >
          <Save /> Registrar entrada
        </button>
      </>
    )
  } else {
    const entre = kind === 'transf'
    const lines = entre ? transf.lines : exit
    const setLines = (next: MoveLine[]) => (entre ? setTransf({ ...transf, lines: next }) : setExit(next))
    const from = entre ? (ws.location(transf.from)?.active ? transf.from : ws.activeLocations[0]?.id ?? '') : ''
    const to = entre
      ? ws.location(transf.to)?.active && transf.to !== from
        ? transf.to
        : ws.activeLocations.find((l) => l.id !== from)?.id ?? ''
      : ''
    const items: Protein[] = entre
      ? controlled(ws)
      : controlled(ws).filter((i) => i.kind === 'subproduto' || !goesToProduction(ws, i))
    const lineLoc = (l: MoveLine) => {
      if (entre) return from
      const it = ws.item(l.item)
      return l.loc && ws.location(l.loc)?.active ? l.loc : it ? ws.bestLocation(it) : ws.activeLocations[0]?.id ?? ''
    }
    const colLoc = !entre && ws.multi
    const okLoc = (it: Protein, loc: string, q: number) => !ws.location(loc)?.opened || ws.balance(it.id, loc) - q >= -1e-9

    body = (
      <>
        {entre && (
          <div className="form">
            <div className="f">
              <label htmlFor="trde">De</label>
              <select id="trde" value={from} onChange={(e) => setTransf({ ...transf, from: e.target.value })}>
                {ws.activeLocations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="f">
              <label htmlFor="trpara">Para</label>
              <select id="trpara" value={to} onChange={(e) => setTransf({ ...transf, to: e.target.value })}>
                {ws.activeLocations
                  .filter((l) => l.id !== from)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>
        )}
        <div className="tablewrap">
          <table className="lines" style={{ minWidth: colLoc ? 700 : 600 }}>
            <thead>
              <tr>
                <th style={{ width: colLoc ? '34%' : '42%' }}>Item</th>
                {colLoc && <th style={{ width: '20%' }}>Sai de</th>}
                <th style={{ width: '14%' }}>Quantidade</th>
                <th>Unidade</th>
                <th className="num">{entre ? `Em ${ws.locationName(from)}` : ws.multi ? 'No estoque' : 'Em estoque'}</th>
                <th className="num">Fica</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, index) => {
                const it = ws.item(l.item)
                const q = Number(l.qty) || 0
                const loc = lineLoc(l)
                const neg = !!it && !okLoc(it, loc, q)
                const set = (patch: Partial<MoveLine>) => setLines(lines.map((x, i) => (i === index ? { ...x, ...patch } : x)))
                return (
                  <tr key={index}>
                    <td>
                      <select
                        aria-label={`Item da linha ${index + 1}`}
                        value={l.item}
                        onChange={(e) => {
                          const next = ws.item(e.target.value)
                          set({ item: e.target.value, loc: next ? ws.bestLocation(next) : '' })
                        }}
                      >
                        <ItemOptions items={items} value={l.item} />
                      </select>
                    </td>
                    {colLoc && (
                      <td>
                        <select aria-label={`Estoque da linha ${index + 1}`} value={loc} onChange={(e) => set({ loc: e.target.value })}>
                          {ws.activeLocations.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.name}
                            </option>
                          ))}
                        </select>
                      </td>
                    )}
                    <td>
                      <input type="number" step="0.001" min="0" aria-label={`Quantidade da linha ${index + 1}`} value={l.qty} onChange={(e) => set({ qty: e.target.value })} />
                    </td>
                    <td>{it ? unitText(it.unit) : '-'}</td>
                    <td className="num">{it ? `${num(ws.balance(it.id, loc), 3)} ${unitText(it.unit)}` : '-'}</td>
                    <td className={`num${neg ? ' neg' : ''}`}>{it && q ? `${num(ws.balance(it.id, loc) - q, 3)} ${unitText(it.unit)}` : '-'}</td>
                    <td className="del">
                      <button type="button" aria-label={`Remover linha ${index + 1}`} disabled={lines.length < 2} onClick={() => setLines(lines.filter((_, i) => i !== index))}>
                        ×
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={colLoc ? 7 : 6}>
                  <button className="btn sm ghost" type="button" onClick={() => setLines([...lines, { item: '', qty: '', loc: '' }])}>
                    <Plus /> Adicionar item
                  </button>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div className="hint">
          {entre
            ? 'Qualquer insumo ou subproduto controlado pode mudar de estoque, inclusive proteína que ainda vai para a produção.'
            : 'Proteínas que viram subproduto não aparecem como insumo aqui: o que sai para o balcão é o subproduto.'}
        </div>
      </>
    )
    const filled = lines.filter((l) => l.item).length
    foot = (
      <>
        <span className="hint">
          {filled} {filled === 1 ? 'item' : 'itens'}
        </span>
        <button
          className="btn pri"
          type="button"
          disabled={busy}
          onClick={async () => {
            const ok = lines.filter((l) => l.item || l.qty)
            if (!ok.length) return setError('Adicione pelo menos um item.')
            if (ok.some((l) => !l.item || !(Number(l.qty) > 0))) return setError('Toda linha precisa de item e quantidade maior que zero.')
            const keys = ok.map((l) => `${l.item}|${lineLoc(l)}`)
            if (new Set(keys).size !== keys.length) return setError('O mesmo item aparece em duas linhas. Junte as quantidades numa linha só.')
            if (entre && !to) return setError('Cadastre outro estoque para fazer transferências.')
            const short = ok.find((l) => !okLoc(ws.item(l.item) as Protein, lineLoc(l), Number(l.qty)))
            if (short) {
              const it = ws.item(short.item) as Protein
              return setError(
                `${it.name}: ${ws.multi ? `${ws.locationName(lineLoc(short))} tem` : 'o estoque tem'} ${num(ws.balance(it.id, lineLoc(short)), 3)} ${unitText(it.unit)}. Se o saldo estiver errado, faça uma auditoria.`,
              )
            }
            setBusy(true)
            const result = entre
              ? await ws.rpc(
                  'register_transfer',
                  { p_from_location_id: from, p_to_location_id: to, p_lines: ok.map((l) => ({ item_id: l.item, quantity: Number(l.qty) })) },
                  `Transferência registrada: ${ok.length} ${ok.length === 1 ? 'item' : 'itens'} de ${ws.locationName(from)} para ${ws.locationName(to)}.`,
                )
              : await ws.rpc(
                  'register_exit',
                  { p_lines: ok.map((l) => ({ item_id: l.item, quantity: Number(l.qty), location_id: lineLoc(l) })) },
                  `Saída registrada: ${ok.length} ${ok.length === 1 ? 'item' : 'itens'} para o balcão.`,
                )
            setBusy(false)
            if (!result.ok) return setError(result.error ?? 'Erro ao registrar.')
            setError('')
            if (entre) setTransf({ from: transf.from, to: transf.to, lines: [{ item: '', qty: '', loc: '' }] })
            else setExit([{ item: '', qty: '', loc: '' }])
            ws.setLanc(null)
          }}
        >
          <ArrowRight /> {entre ? 'Registrar transferência' : 'Registrar saída'}
        </button>
      </>
    )
  }

  return (
    <>
      <div className="ovl sov" onMouseDown={() => ws.setLanc(null)} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={META[kind].title}>
        <div className="lhead">
          <div>
            <div className="eyebrow">Lançamento</div>
            <h2>{META[kind].title}</h2>
            <small>{META[kind].sub}</small>
          </div>
          <button className="x" type="button" aria-label="Fechar" onClick={() => ws.setLanc(null)}>
            <X />
          </button>
        </div>
        <div className="lbody">
          {!ws.opened && (
            <div className="hint" style={{ background: 'var(--bg2)', border: '1px solid var(--line)', borderRadius: 9, padding: '9px 11px' }}>
              Auditoria de abertura pendente: ainda não bloqueia lançamento sem saldo.
            </div>
          )}
          {body}
          {error && <div className="hint err">{error}</div>}
        </div>
        <div className="lfoot">{foot}</div>
      </aside>
    </>
  )
}
