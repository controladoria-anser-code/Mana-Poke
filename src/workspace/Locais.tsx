import { useState } from 'react'
import { Pencil, Plus, Save } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { brl, dateTime, plural } from '../lib/format'
import type { StockLocation } from '../types'
import { useWs } from './context'
import { CannotDeleteModal, ConfirmModal, Modal, PageHead, Switch } from './ui'

export function LocaisView() {
  const ws = useWs()
  const list = [...ws.locations].sort(
    (a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }),
  )
  return (
    <>
      <PageHead
        eyebrow="Cadastros"
        title="Estoques"
        lead="Os lugares onde o estoque fica guardado: câmara fria, estoque seco, depósito. Cada item tem saldo separado por estoque."
        right={
          <button className="btn pri" type="button" onClick={() => ws.openModal(<LocalModal />)}>
            <Plus /> Novo estoque
          </button>
        }
      />
      <div className="tablewrap">
        <table style={{ minWidth: 820 }}>
          <thead>
            <tr>
              <th>Estoque</th>
              <th className="num">Itens com saldo</th>
              {ws.showCosts && <th className="num">Valor guardado</th>}
              <th className="num">Padrão de</th>
              <th>Última auditoria</th>
              <th>Situação</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((l) => {
              const held = ws.items.filter((i) => Math.abs(ws.balance(i.id, l.id)) > 1e-9)
              const value = held.reduce((sum, i) => sum + Math.max(ws.balance(i.id, l.id), 0) * (i.cost ?? 0), 0)
              const asDefault = ws.items.filter((i) => i.active && i.default_location_id === l.id).length
              const lastAudit = ws.audits.find((a) => a.location_id === l.id && !a.canceled_at)
              return (
                <tr key={l.id} className={l.active ? '' : 'off'}>
                  <td className="t">
                    <b style={{ fontWeight: 600 }}>{l.name}</b>
                    {l.description && <span className="kind">{l.description}</span>}
                  </td>
                  <td className="num">{held.length}</td>
                  {ws.showCosts && <td className="num">{brl(value)}</td>}
                  <td className="num">{plural(asDefault, 'item', 'itens')}</td>
                  <td>
                    {lastAudit ? dateTime(lastAudit.created_at) : l.opened ? <span className="hint">Começou vazio</span> : <span className="pill p-low">Abertura pendente</span>}
                  </td>
                  <td>
                    <span className={`pill ${l.active ? 'p-ok' : 'p-none'}`}>{l.active ? 'Ativo' : 'Inativo'}</span>
                  </td>
                  <td>
                    <div className="tact">
                      <button type="button" aria-label={`Editar ${l.name}`} onClick={() => ws.openModal(<LocalModal location={l} />)}>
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
      <p className="hint" style={{ margin: 0 }}>
        “Padrão de” é quantos itens entram neste estoque quando ninguém escolhe outro (definido no cadastro de cada insumo e
        subproduto). Com um estoque só, as telas escondem a escolha de estoque.
      </p>
    </>
  )
}

function LocalModal({ location }: { location?: StockLocation }) {
  const ws = useWs()
  const [name, setName] = useState(location?.name ?? '')
  const [desc, setDesc] = useState(location?.description ?? '')
  const [active, setActive] = useState(location?.active ?? true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const used = location
    ? ws.movements.some((m) => m.location_id === location.id) ||
      ws.audits.some((a) => a.location_id === location.id) ||
      ws.batches.some((b) => b.source_location_id === location.id || b.dest_location_id === location.id)
    : false

  function askDelete() {
    if (!location) return
    const held = ws.items.filter((i) => Math.abs(ws.balance(i.id, location.id)) > 1e-9)
    const onlyOne = location.active && ws.activeLocations.length < 2
    if (used || onlyOne) {
      const reasons: string[] = []
      const moves = ws.movements.filter((m) => m.location_id === location.id).length
      const audits = ws.audits.filter((a) => a.location_id === location.id).length
      if (moves) reasons.push(plural(moves, 'movimentação lançada nele', 'movimentações lançadas nele'))
      if (audits) reasons.push(plural(audits, 'auditoria', 'auditorias'))
      if (held.length) reasons.push(`${plural(held.length, 'item', 'itens')} com saldo aqui agora`)
      if (onlyOne) reasons.push('é o único estoque ativo: o sistema precisa de pelo menos um')
      if (!reasons.length) reasons.push('já teve lançamentos')
      ws.openModal(
        <CannotDeleteModal
          name={location.name}
          reasons={reasons}
          way={
            held.length
              ? 'Para tirar de uso: leve os itens para outro estoque (Estoque › Transferência) ou zere com uma auditoria, depois desligue “Estoque ativo”.'
              : onlyOne
                ? 'Cadastre outro estoque antes.'
                : 'Para tirar de uso, desligue “Estoque ativo” e salve. Inativo some das telas e o histórico continua.'
          }
          onBack={() => ws.openModal(<LocalModal location={location} />)}
        />,
      )
      return
    }
    ws.openModal(
      <ConfirmModal
        title={`Excluir ${location.name}`}
        text="Este estoque nunca teve lançamento nem auditoria, então pode ser excluído de vez. Os itens que tinham ele como padrão passam para outro estoque."
        button="Excluir estoque"
        onConfirm={async () => {
          const result = await ws.rpc('delete_stock_location', { p_location_id: location.id }, `${location.name} excluído.`)
          if (!result.ok) return result.error
          ws.closeModal()
        }}
      />,
    )
  }

  async function save() {
    if (!supabase) return
    if (!ws.can('locais')) return setError('Só quem tem acesso a Cadastros › Estoques pode mudar.')
    const clean = name.trim()
    if (!clean) return setError('Dê um nome ao estoque.')
    if (ws.locations.some((o) => o.id !== location?.id && o.name.toLowerCase() === clean.toLowerCase()))
      return setError('Já existe um estoque com esse nome.')
    if (location && location.active && !active) {
      if (ws.activeLocations.length < 2) return setError('O sistema precisa de pelo menos um estoque ativo.')
      const held = ws.items.filter((i) => Math.abs(ws.balance(i.id, location.id)) > 1e-9)
      if (held.length)
        return setError(
          `Ainda há saldo aqui: ${held
            .slice(0, 4)
            .map((i) => i.name)
            .join(', ')}${held.length > 4 ? ` e mais ${held.length - 4}` : ''}. Leve para outro estoque (Estoque › Transferência) ou zere com uma auditoria antes de inativar.`,
        )
    }
    setBusy(true)
    const db = supabase
    const result = location
      ? await ws.mutate(
          () => db.from('stock_locations').update({ name: clean, description: desc.trim() || null, active }).eq('id', location.id),
          `${clean} atualizado.`,
        )
      : await ws.mutate(
          () => db.from('stock_locations').insert({ name: clean, description: desc.trim() || null }),
          `Estoque ${clean} cadastrado.`,
        )
    setBusy(false)
    if (!result.ok) return setError(result.error ?? 'Erro ao salvar.')
    ws.closeModal()
  }

  return (
    <Modal
      title={location ? location.name : 'Novo estoque'}
      sub="Cadastros · estoque"
      footer={
        <>
          {location && ws.can('locais') && (
            <button className="btn danger" type="button" style={{ marginRight: 'auto' }} onClick={askDelete}>
              Excluir estoque
            </button>
          )}
          <button className="btn" type="button" onClick={ws.closeModal}>
            Cancelar
          </button>
          <button className="btn pri" type="button" disabled={busy} onClick={() => void save()}>
            <Save /> {location ? 'Salvar' : 'Cadastrar'}
          </button>
        </>
      }
    >
      <div className="form">
        <div className="f full">
          <label htmlFor="ln_">Nome</label>
          <input id="ln_" value={name} placeholder="Ex.: Câmara fria, Estoque seco, Depósito B" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="f full">
          <label htmlFor="lob">Descrição</label>
          <input id="lob" value={desc} placeholder="Opcional. Ex.: freezer do fundo" onChange={(e) => setDesc(e.target.value)} />
        </div>
      </div>
      {location ? (
        <div className="f">
          <Switch checked={active} onChange={setActive} label="Estoque ativo" />
          <span className="hint">Inativo some das entradas, produção, transferência e auditoria. O histórico continua.</span>
        </div>
      ) : (
        <p className="hint" style={{ margin: 0 }}>
          O estoque novo entra na auditoria de abertura: conte o que tem nele (ou zero) antes de operar. Para levar itens até ele, use
          Estoque › Transferência.
        </p>
      )}
      {error && <div className="hint err">{error}</div>}
    </Modal>
  )
}
