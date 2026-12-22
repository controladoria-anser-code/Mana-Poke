import { ArrowRight, Clock, Plus, Scissors, ArrowLeftRight } from 'lucide-react'
import { brl, num, pct, plural } from '../lib/format'
import { BUSINESS_TIME_ZONE, businessDateKey } from '../lib/metrics'
import type { PermKey, ViewKey } from '../lib/perm'
import { useNow } from '../hooks/useNow'
import { useWs } from './context'
import { controlled, stockAlerts } from './derive'
import { LotsTable, ProductionCards } from './Producao'

type Step = { title: string; desc: string; done: boolean; go: ViewKey & PermKey; optional?: boolean }

export function InicioView() {
  const ws = useWs()
  const now = useNow()
  const hour = Number(new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', hour12: false, timeZone: BUSINESS_TIME_ZONE }).format(now))
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite'
  const firstName = (ws.profile.full_name?.trim() || ws.profile.email.split('@')[0]).split(/\s+/)[0]
  const clock = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: BUSINESS_TIME_ZONE })
  const dateText = (() => {
    const t = now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: BUSINESS_TIME_ZONE })
    return t.charAt(0).toUpperCase() + t.slice(1)
  })()

  const activeUsers = ws.users.filter((u) => u.enabled).length
  const activeInsumos = ws.items.filter((i) => i.active && i.kind === 'insumo')
  const pendingLocs = ws.activeLocations.filter((l) => !l.opened)
  const steps: Step[] = [
    {
      title: 'Cadastrar usuários',
      desc: `${plural(activeUsers, 'usuário ativo', 'usuários ativos')}: quem recebe, quem produz e quem tira para o balcão.`,
      done: activeUsers >= 2,
      go: 'usuarios',
    },
    {
      title: 'Cadastrar estoques',
      desc: `${plural(ws.activeLocations.length, 'estoque', 'estoques')}: ${ws.activeLocations.map((l) => l.name).join(', ')}.`,
      done: ws.activeLocations.length > 0,
      go: 'locais',
    },
    {
      title: 'Cadastrar insumos',
      desc: `${plural(activeInsumos.length, 'insumo ativo', 'insumos ativos')}. Confira unidade de compra, estoque padrão e mínimo.`,
      done: activeInsumos.some((i) => i.stock_controlled),
      go: 'insumos',
    },
    {
      title: 'Fichas técnicas',
      desc: ws.fichas.length
        ? `${plural(ws.fichas.length, 'ficha cadastrada', 'fichas cadastradas')}.`
        : 'Opcional nesta fase. Cadastre preparos e pratos para ver custo e CMV.',
      done: ws.fichas.length > 0,
      go: 'fichas',
      optional: true,
    },
    {
      title: 'Auditoria de abertura',
      desc: ws.opened
        ? 'Todos os estoques contados.'
        : `Conte cada estoque uma vez para definir o saldo inicial. Falta: ${pendingLocs.map((l) => l.name).join(', ')}.`,
      done: ws.opened,
      go: 'auditoria',
    },
  ]
  const required = steps.filter((s) => !s.optional)
  const doneCount = required.filter((s) => s.done).length
  const allDone = doneCount === required.length
  const current = steps.find((s) => !s.done && !s.optional)

  const today = businessDateKey(new Date().toISOString())
  const todayLots = ws.doneBatches.filter((b) => !b.voided_at && businessDateKey(b.recorded_at) === today)
  const gross = todayLots.reduce((sum, b) => sum + b.gross_qty, 0)
  const net = todayLots.reduce((sum, b) => sum + b.net_qty, 0)
  const exits = ws.movements.filter((m) => !m.canceled_at && m.movement_type === 'saida' && businessDateKey(m.created_at) === today)
  const stockValue = controlled(ws).reduce((sum, i) => sum + Math.max(ws.balance(i.id), 0) * (i.cost ?? 0), 0)
  const below = stockAlerts(ws)

  const actions: Array<[string, string, PermKey, React.ReactNode, () => void]> = [
    ['entrada', 'Entrada', 'recebimento', <Plus key="i" />, () => ws.setLanc('entrada')],
    ['prod', 'Produção', 'producao', <Scissors key="i" />, () => ws.openProduction()],
    ['saida', 'Saída', 'saida', <ArrowRight key="i" />, () => ws.setLanc('saida')],
    ...(ws.multi
      ? ([['transf', 'Transferência', 'transferencia', <ArrowLeftRight key="i" />, () => ws.setLanc('transf')]] as Array<
          [string, string, PermKey, React.ReactNode, () => void]
        >)
      : []),
  ]
  const visibleActions = actions.filter((a) => ws.can(a[2]))

  return (
    <>
      <div className="head">
        <div>
          <div className="eyebrow">{ws.account?.name ?? 'Controle do Chefe'}</div>
          <h1>
            {greeting}, <em>{firstName}.</em>
          </h1>
          <div className="lead">
            {allDone ? 'Acompanhe a produção, o rendimento e o estoque de hoje.' : 'Antes de operar, termine os primeiros passos abaixo.'}
          </div>
          <div className="date">
            {dateText} <span className="live">Ao vivo</span>
          </div>
        </div>
        <div className="headr">
          <span className="clock">
            <Clock size={14} />
            {clock} <small>· horário da loja</small>
          </span>
        </div>
      </div>

      {!allDone && (
        <section className="panel stepcard">
          <div className="stephead">
            <div>
              <h2>Primeiros passos</h2>
              <p>Siga esta ordem para começar a usar o controle de estoque.</p>
            </div>
            <div className="prog">
              <span>
                {doneCount} de {required.length}
              </span>
              <span className="bar2">
                <i style={{ width: `${(doneCount / required.length) * 100}%` }} />
              </span>
            </div>
          </div>
          {steps.map((step, index) => (
            <div key={step.title} className={`step${step.done ? ' done' : step === current ? ' cur' : ''}`}>
              <span className="sn">{step.done ? '✓' : index + 1}</span>
              <div>
                <b>
                  {step.title} {step.optional && <span className="pill p-none">Opcional</span>}
                </b>
                <small>{step.desc}</small>
              </div>
              {step.done ? (
                <span />
              ) : ws.can(step.go) ? (
                <button className={`btn sm${step === current ? ' pri' : ''}`} type="button" onClick={() => ws.go(step.go)}>
                  {step === current ? 'Começar' : 'Abrir'}
                </button>
              ) : (
                <span className="hint">Com o administrador</span>
              )}
            </div>
          ))}
        </section>
      )}

      {visibleActions.length > 0 && (
        <div className="qa">
          {visibleActions.map(([key, label, , icon, run], index) => (
            <button key={key} className={`btn${index === 0 && allDone ? ' pri' : ''}`} type="button" onClick={run}>
              {icon} {label}
            </button>
          ))}
        </div>
      )}

      <div className="sech">
        <div>
          <h2>O dia em números</h2>
          <p>
            {plural(todayLots.length, 'lote', 'lotes')} de produção e {plural(exits.length, 'saída', 'saídas')} para o balcão hoje.
          </p>
        </div>
        {ws.can('r-mov') && (
          <button className="btn ghost" type="button" onClick={() => ws.go('r-mov')}>
            Ver movimentações
          </button>
        )}
      </div>
      <div className="tiles">
        <div className="tile okt">
          <span>Rendimento hoje</span>
          <b>{gross ? pct((net / gross) * 100) : '-'}</b>
          <small>
            {num(gross, 1)} kg bruto → {num(net, 1)} kg líquido
          </small>
        </div>
        <div className="tile infot">
          <span>Saídas para o balcão</span>
          <b>{exits.length}</b>
          <small>{exits.length ? [...new Set(exits.slice(0, 3).map((m) => m.item_name))].join(', ') : 'nenhuma hoje'}</small>
        </div>
        <div className="tile">
          <span>Valor em estoque</span>
          <b>{ws.showCosts ? brl(stockValue) : '-'}</b>
          <small>{ws.showCosts ? 'insumos e subprodutos' : 'sem permissão de custos'}</small>
        </div>
        <div className={`tile${below.length ? ' warn' : ''}`}>
          <span>Abaixo do mínimo</span>
          <b>{ws.opened ? below.length : '-'}</b>
          <small>
            {ws.opened ? below.slice(0, 3).map((i) => i.name).join(', ') || 'nenhum item' : 'depois da auditoria de abertura'}
          </small>
        </div>
      </div>

      {ws.can('producao') && <ProductionCards />}

      <section className="panel">
        <div className="sech">
          <div>
            <h2>Últimos lotes de produção</h2>
          </div>
          {ws.can('producao') && (
            <button className="btn ghost" type="button" onClick={() => ws.go('producao')}>
              Ver produção
            </button>
          )}
        </div>
        <LotsTable rows={ws.doneBatches.filter((b) => !b.voided_at).slice(0, 5)} />
      </section>
    </>
  )
}
