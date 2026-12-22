import type { Protein } from '../types'
import { useWs } from './context'
import { CATEGORY_LABEL, CATEGORY_ORDER } from './derive'

export function AberturaBanner() {
  const ws = useWs()
  if (ws.opened || !ws.activeLocations.length) return null
  const pending = ws.activeLocations.filter((l) => !l.opened)
  return (
    <div className="banner">
      <div>
        <b>Auditoria de abertura pendente</b>
        <p>
          {pending.length < ws.activeLocations.length ? `Falta contar: ${pending.map((l) => l.name).join(', ')}. ` : ''}
          Até a primeira auditoria de cada estoque os saldos não são confiáveis e o sistema ainda não bloqueia lançamento sem saldo
          naquele estoque.
        </p>
      </div>
      {ws.can('auditoria') && (
        <button className="btn pri" type="button" onClick={() => ws.go('auditoria')}>
          Ir para auditoria
        </button>
      )}
    </div>
  )
}

export function LocationOptions({ includeInactive, current }: { includeInactive?: boolean; current?: string | null }) {
  const ws = useWs()
  const list = includeInactive ? ws.locations : ws.locations.filter((l) => l.active || l.id === current)
  return (
    <>
      {list.map((l) => (
        <option key={l.id} value={l.id}>
          {l.name}
          {l.active ? '' : ' (inativo)'}
        </option>
      ))}
    </>
  )
}

// opções de item agrupadas: subprodutos primeiro, depois insumos por categoria
export function ItemOptions({ items, value }: { items: Protein[]; value?: string }) {
  const subs = items.filter((i) => i.kind === 'subproduto')
  return (
    <>
      <option value="">Selecione</option>
      {subs.length > 0 && (
        <optgroup label="Subprodutos">
          {subs.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
              {i.active || i.id !== value ? '' : ' (inativo)'}
            </option>
          ))}
        </optgroup>
      )}
      {CATEGORY_ORDER.map((cat) => {
        const list = items.filter((i) => i.kind === 'insumo' && i.category === cat)
        if (!list.length) return null
        return (
          <optgroup key={cat} label={`${subs.length ? 'Insumos · ' : ''}${CATEGORY_LABEL[cat]}`}>
            {list.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
                {i.active || i.id !== value ? '' : ' (inativo)'}
              </option>
            ))}
          </optgroup>
        )
      })}
    </>
  )
}
