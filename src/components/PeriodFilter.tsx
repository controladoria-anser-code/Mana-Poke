import { useEffect, useRef, useState } from 'react'
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { calendarDateFormatter, dateKey, parseDateKey, type PeriodMode } from '../lib/period'

const presetOptions: { value: Exclude<PeriodMode, 'custom'>; label: string }[] = [
  { value: 'today', label: 'Hoje' },
  { value: '7d', label: 'Semanal' },
  { value: '30d', label: 'Mensal' },
  { value: '12m', label: 'Anual' },
]

const weekdayLabels = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']
const monthFormatter = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' })
const shortFormatter = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' })

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function buildCalendarCells(viewDate: Date) {
  const firstOfMonth = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1)
  const gridStart = new Date(firstOfMonth)
  gridStart.setDate(gridStart.getDate() - firstOfMonth.getDay())
  const cells: { date: Date; inMonth: boolean }[] = []
  for (let i = 0; i < 42; i++) {
    const cellDate = new Date(gridStart)
    cellDate.setDate(gridStart.getDate() + i)
    cells.push({ date: cellDate, inMonth: cellDate.getMonth() === viewDate.getMonth() })
  }
  return cells
}

type Range = { from: string; to: string }

function quickRanges(): { label: string; range: () => Range }[] {
  const lastDays = (days: number) => () => {
    const today = new Date()
    const start = new Date(today)
    start.setDate(start.getDate() - (days - 1))
    return { from: dateKey(start), to: dateKey(today) }
  }
  return [
    { label: 'Últimos 7 dias', range: lastDays(7) },
    { label: 'Últimos 30 dias', range: lastDays(30) },
    { label: 'Últimos 90 dias', range: lastDays(90) },
    {
      label: 'Este mês',
      range: () => {
        const today = new Date()
        return { from: dateKey(new Date(today.getFullYear(), today.getMonth(), 1)), to: dateKey(today) }
      },
    },
    {
      label: 'Mês passado',
      range: () => {
        const today = new Date()
        return {
          from: dateKey(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
          to: dateKey(new Date(today.getFullYear(), today.getMonth(), 0)),
        }
      },
    },
  ]
}

function shortRange(from: string, to: string) {
  const a = parseDateKey(from)
  const b = parseDateKey(to)
  const thisYear = new Date().getFullYear()
  if (a.getFullYear() === thisYear && b.getFullYear() === thisYear) {
    return `${shortFormatter.format(a)} – ${shortFormatter.format(b)}`
  }
  return `${calendarDateFormatter.format(a)} – ${calendarDateFormatter.format(b)}`
}

function RangePopover({
  initial,
  onApply,
  onClose,
}: {
  initial: Range
  onApply: (range: Range) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Range>(initial)
  const [hoverKey, setHoverKey] = useState<string | null>(null)
  const [viewDate, setViewDate] = useState(() => {
    const base = initial.to ? parseDateKey(initial.to) : new Date()
    return new Date(base.getFullYear(), base.getMonth(), 1)
  })

  const picking = Boolean(draft.from) && !draft.to
  const todayKey = dateKey(new Date())
  const cells = buildCalendarCells(viewDate)
  const rangeStart = picking && hoverKey ? (hoverKey < draft.from ? hoverKey : draft.from) : draft.from
  const rangeEnd = picking && hoverKey ? (hoverKey < draft.from ? draft.from : hoverKey) : draft.to

  function pick(key: string) {
    if (!picking) {
      setDraft({ from: key, to: '' })
      return
    }
    setDraft(key < draft.from ? { from: key, to: draft.from } : { from: draft.from, to: key })
  }

  const summary =
    draft.from && draft.to
      ? `${calendarDateFormatter.format(parseDateKey(draft.from))} – ${calendarDateFormatter.format(parseDateKey(draft.to))}`
      : draft.from
        ? `${calendarDateFormatter.format(parseDateKey(draft.from))} – escolha o dia final`
        : 'Escolha o dia inicial'

  return (
    <div className="pf-pop" role="dialog" aria-label="Escolher período">
      <div className="pf-pop-body">
        <div className="pf-quick">
          {quickRanges().map((preset) => (
            <button key={preset.label} type="button" onClick={() => onApply(preset.range())}>
              {preset.label}
            </button>
          ))}
        </div>
        <div className="pf-cal">
          <div className="pf-cal-head">
            <button
              aria-label="Mês anterior"
              type="button"
              onClick={() => setViewDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))}
            >
              <ChevronLeft size={16} />
            </button>
            <strong>{capitalize(monthFormatter.format(viewDate))}</strong>
            <button
              aria-label="Próximo mês"
              type="button"
              onClick={() => setViewDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))}
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="pf-week">
            {weekdayLabels.map((weekday, index) => (
              <span key={`${weekday}-${index}`}>{weekday}</span>
            ))}
          </div>
          <div className="pf-grid" onMouseLeave={() => setHoverKey(null)}>
            {cells.map(({ date, inMonth }, index) => {
              const key = dateKey(date)
              const isStart = key === rangeStart
              const isEnd = key === rangeEnd
              const inRange = Boolean(rangeStart && rangeEnd) && key > rangeStart && key < rangeEnd
              const col = index % 7
              const hasBand = Boolean(rangeStart && rangeEnd) && rangeStart !== rangeEnd
              const classNames = [
                'pf-day',
                !inMonth && 'out',
                (isStart || isEnd) && 'sel',
                hasBand && isStart && 'band-start',
                hasBand && isEnd && 'band-end',
                inRange && 'band',
                inRange && col === 0 && 'row-start',
                inRange && col === 6 && 'row-end',
                key === todayKey && 'today',
              ]
                .filter(Boolean)
                .join(' ')
              return (
                <button
                  className={classNames}
                  key={key}
                  type="button"
                  onClick={() => pick(key)}
                  onMouseEnter={() => setHoverKey(key)}
                >
                  <span>{date.getDate()}</span>
                </button>
              )
            })}
          </div>
        </div>
      </div>
      <div className="pf-foot">
        <span className="pf-summary">{summary}</span>
        <div className="pf-actions">
          <button className="btn sm" type="button" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn sm pri"
            type="button"
            disabled={!draft.from || !draft.to}
            onClick={() => onApply(draft)}
          >
            Aplicar
          </button>
        </div>
      </div>
    </div>
  )
}

export function PeriodFilterBar({
  customFrom,
  customTo,
  periodMode,
  setCustomFrom,
  setCustomTo,
  setPeriodMode,
}: {
  customFrom: string
  customTo: string
  periodMode: PeriodMode
  setCustomFrom: (value: string) => void
  setCustomTo: (value: string) => void
  setPeriodMode: (mode: PeriodMode) => void
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const customActive = periodMode === 'custom' && Boolean(customFrom && customTo)
  const customLabel = customActive ? shortRange(customFrom, customTo) : 'Personalizado'

  return (
    <div className="pf" ref={rootRef}>
      <div className="pf-seg" role="group" aria-label="Período">
        {presetOptions.map((option) => (
          <button
            className={periodMode === option.value ? 'on' : ''}
            key={option.value}
            type="button"
            onClick={() => {
              setOpen(false)
              setPeriodMode(option.value)
            }}
          >
            {option.label}
          </button>
        ))}
        <button
          aria-expanded={open}
          aria-haspopup="dialog"
          className={`pf-custom${periodMode === 'custom' ? ' on' : ''}${open ? ' open' : ''}`}
          type="button"
          onClick={() => setOpen((value) => !value)}
          title={customActive ? 'Alterar período personalizado' : 'Escolher um período'}
        >
          <Calendar size={14} />
          <span>{customLabel}</span>
          <ChevronDown className="pf-chev" size={14} />
        </button>
      </div>
      {open && (
        <RangePopover
          initial={periodMode === 'custom' ? { from: customFrom, to: customTo } : { from: '', to: '' }}
          onApply={(range) => {
            setCustomFrom(range.from)
            setCustomTo(range.to)
            setPeriodMode('custom')
            setOpen(false)
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  )
}
