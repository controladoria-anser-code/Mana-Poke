/* eslint-disable react-refresh/only-export-components */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useWs } from './context'
import { BUSINESS_TIME_ZONE } from '../lib/metrics'

// ---------- cabeçalho de página ----------

const DATE_LABEL = () => {
  const text = new Date().toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: BUSINESS_TIME_ZONE,
  })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function PageHead({
  eyebrow,
  title,
  lead,
  right,
}: {
  eyebrow: string
  title: ReactNode
  lead?: ReactNode
  right?: ReactNode
}) {
  return (
    <div className="head">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        {lead && <div className="lead">{lead}</div>}
        <div className="date">
          {DATE_LABEL()} <span className="live">Ao vivo</span>
        </div>
      </div>
      {right && <div className="headr">{right}</div>}
    </div>
  )
}

// ---------- modal ----------

export function Modal({
  title,
  sub,
  wide,
  children,
  footer,
  onClose,
}: {
  title: ReactNode
  sub?: ReactNode
  wide?: boolean
  children: ReactNode
  footer?: ReactNode
  onClose?: () => void
}) {
  const { closeModal } = useWs()
  const close = onClose ?? closeModal
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])
  return (
    <div
      className="ovl"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div className={`mdl${wide ? ' wide' : ''}`} role="dialog" aria-modal="true">
        <div className="mhead">
          <div>
            <h2>{title}</h2>
            {sub && <small>{sub}</small>}
          </div>
          <button className="x" type="button" aria-label="Fechar" onClick={close}>
            <X />
          </button>
        </div>
        <div className="mbody">{children}</div>
        {footer && <div className="mfoot">{footer}</div>}
      </div>
    </div>
  )
}

export function ConfirmModal({
  title,
  text,
  button,
  onConfirm,
}: {
  title: string
  text: ReactNode
  button: string
  onConfirm: () => Promise<string | undefined | void>
}) {
  const { closeModal } = useWs()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <Modal
      title={title}
      footer={
        <>
          <button className="btn" type="button" onClick={closeModal}>
            Voltar
          </button>
          <button
            className="btn dangerfill"
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              const err = await onConfirm()
              setBusy(false)
              if (err) setError(err)
            }}
          >
            {button}
          </button>
        </>
      }
    >
      <div className="hint" style={{ fontSize: 13.5 }}>
        {text}
      </div>
      {error && <div className="hint err">{error}</div>}
    </Modal>
  )
}

export function CannotDeleteModal({
  name,
  reasons,
  way,
  onBack,
}: {
  name: string
  reasons: string[]
  way: string
  onBack?: () => void
}) {
  const { closeModal } = useWs()
  return (
    <Modal
      title={`Não dá para excluir ${name}`}
      footer={
        <>
          <button className="btn" type="button" onClick={closeModal}>
            Fechar
          </button>
          {onBack && (
            <button className="btn pri" type="button" onClick={onBack}>
              Voltar ao cadastro
            </button>
          )}
        </>
      }
    >
      <p className="hint" style={{ fontSize: 13.5, margin: 0 }}>
        O que impede:
      </p>
      <ul className="rules">
        {reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      <p className="hint" style={{ fontSize: 13.5, margin: 0 }}>
        {way}
      </p>
    </Modal>
  )
}

// Pede um motivo (cancelar/corrigir) e executa
export function ReasonModal({
  title,
  sub,
  effect,
  placeholder,
  button,
  danger = true,
  note = 'O lançamento não é apagado: fica riscado no histórico, com o motivo, quem cancelou e quando.',
  onSubmit,
}: {
  title: string
  sub?: string
  effect?: ReactNode
  placeholder: string
  button: string
  danger?: boolean
  note?: string
  onSubmit: (reason: string) => Promise<string | undefined>
}) {
  const { closeModal } = useWs()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Modal
      title={title}
      sub={sub}
      footer={
        <>
          <button className="btn" type="button" onClick={closeModal}>
            Voltar
          </button>
          <button
            className={`btn ${danger ? 'dangerfill' : 'pri'}`}
            type="button"
            disabled={busy}
            onClick={async () => {
              if (reason.trim().length < 3) return setError('Informe o motivo (pelo menos 3 letras).')
              setBusy(true)
              const err = await onSubmit(reason.trim())
              setBusy(false)
              if (err) setError(err)
            }}
          >
            {button}
          </button>
        </>
      }
    >
      {effect && (
        <div className="stockline">
          <span>Efeito no estoque</span>
          <b>{effect}</b>
        </div>
      )}
      <div className="f">
        <label htmlFor="reason">Motivo</label>
        <input id="reason" autoFocus value={reason} placeholder={placeholder} onChange={(e) => setReason(e.target.value)} />
      </div>
      <p className="hint" style={{ margin: 0 }}>
        {note}
      </p>
      {error && <div className="hint err">{error}</div>}
    </Modal>
  )
}

// ---------- pequenos componentes ----------

export function Switch({
  checked,
  onChange,
  label,
  disabled,
  title,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label?: ReactNode
  disabled?: boolean
  title?: string
}) {
  return (
    <label className="switch" title={title}>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        aria-label={typeof label === 'string' ? label : title}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="track">
        <span className="knob" />
      </span>
      {label && <span>{label}</span>}
    </label>
  )
}

export function Seg<T extends string>({
  value,
  options,
  onChange,
  disabled,
  label,
}: {
  value: T
  options: Array<[T, ReactNode]>
  onChange: (value: T) => void
  disabled?: boolean
  label?: string
}) {
  return (
    <div className="seg" aria-label={label}>
      {options.map(([key, text]) => (
        <button key={key} type="button" className={value === key ? 'on' : ''} disabled={disabled} onClick={() => onChange(key)}>
          {text}
        </button>
      ))}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}

// ---------- ordenação de tabelas ----------

export type SortValue = string | number | null | undefined

export function useSort<T>(rows: T[], accessors: Record<string, (row: T) => SortValue>, initial?: { key: string; dir: 1 | -1 }) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(initial ?? null)
  const sorted = useMemo(() => {
    if (!sort || !accessors[sort.key]) return rows
    const get = accessors[sort.key]
    return [...rows].sort((a, b) => {
      const va = get(a)
      const vb = get(b)
      if (va == null && vb == null) return 0
      if (va == null) return 1
      if (vb == null) return -1
      const result =
        typeof va === 'number' && typeof vb === 'number'
          ? va - vb
          : String(va).localeCompare(String(vb), 'pt-BR', { sensitivity: 'base', numeric: true })
      return sort.dir * result
    })
    // accessors é recriado a cada render; a ordenação depende só das linhas e da chave
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort])

  function th(key: string, label: ReactNode, opts: { num?: boolean; numericDefault?: boolean } = {}) {
    const active = sort?.key === key
    return (
      <th
        key={key}
        className={`sortable${opts.num ? ' num' : ''}${active ? (sort.dir === 1 ? ' s-asc' : ' s-desc') : ''}`}
        tabIndex={0}
        aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}
        onClick={() => setSort(active ? { key, dir: sort.dir === 1 ? -1 : 1 } : { key, dir: opts.numericDefault ? -1 : 1 })}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            setSort(active ? { key, dir: sort.dir === 1 ? -1 : 1 } : { key, dir: opts.numericDefault ? -1 : 1 })
          }
        }}
      >
        {label}
      </th>
    )
  }

  return { sorted, th }
}
