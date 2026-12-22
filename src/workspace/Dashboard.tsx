import { useMemo } from 'react'
import type { LucideIcon } from 'lucide-react'
import { AlertTriangle, Box, ChevronRight, FileText, Layers, Plus, TrendingDown, TrendingUp, Weight } from 'lucide-react'
import { DashboardTab, HeroStatCard } from '../components/DashboardTab'
import { PeriodFilterBar } from '../components/PeriodFilter'
import { averageYield, fmtKg, startOfMetricWindow, weightedYield } from '../lib/metrics'
import { isWithinRange, periodPhrase, usePeriodFilter } from '../lib/period'
import { cmvStatus, fichaCost } from '../lib/costs'
import { useWs } from './context'
import { controlled, metricBatches, productionAlerts, stockStatus } from './derive'
import { PageHead } from './ui'

// Indicador do dashboard da versão anterior (mesmas classes de estilo).
function Metric({
  icon: Icon,
  label,
  sub,
  tone = '',
  value,
}: {
  icon: LucideIcon
  label: string
  sub?: string
  tone?: string
  value: string
}) {
  return (
    <div className={`strip-item${tone ? ` tone-${tone}` : ''}`}>
      <div className="strip-item-top">
        <span className="strip-item-label">{label}</span>
        <span className={`strip-icon ${tone}`}>
          <Icon size={20} strokeWidth={2.25} />
        </span>
      </div>
      <strong className={tone}>{value}</strong>
      {sub && <small className="strip-item-sub">{sub}</small>}
    </div>
  )
}

export function DashboardView() {
  const ws = useWs()
  const period = usePeriodFilter('today')
  const showCosts = ws.showCosts
  const insumos = useMemo(() => ws.items.filter((i) => i.kind === 'insumo'), [ws.items])
  const activeInsumos = insumos.filter((i) => i.active)

  const trendBatches = useMemo(() => {
    const start = startOfMetricWindow(400).getTime()
    return ws.doneBatches.filter((b) => !b.voided_at && new Date(b.recorded_at).getTime() >= start)
  }, [ws.doneBatches])
  const periodBatches = useMemo(
    () => (period.range ? trendBatches.filter((b) => isWithinRange(b.recorded_at, period.range!.fromMs, period.range!.toMs)) : []),
    [period.range, trendBatches],
  )
  const windowBatches = metricBatches(ws)

  const summary = useMemo(() => {
    const averages = activeInsumos
      .map((p) => ({ target: p.target_yield, avg: averageYield(periodBatches, p.id) }))
      .filter((x): x is { target: number; avg: number } => x.avg !== null && x.target !== null)
    const totalNet = periodBatches.reduce((sum, b) => sum + b.net_qty, 0)
    const cost = periodBatches.reduce((sum, b) => sum + (b.protein_cost_snapshot ?? 0) * b.gross_qty, 0)
    return {
      count: periodBatches.length,
      average: weightedYield(periodBatches),
      above: showCosts ? averages.filter((x) => x.avg >= x.target).length : 0,
      below: showCosts ? averages.filter((x) => x.avg < x.target).length : 0,
      monitored: averages.length,
      totalNet,
      cost,
      costPerKg: totalNet > 0 ? cost / totalNet : null,
      perDay: windowBatches.length / ws.yieldWindowDays,
      kgPerDay: windowBatches.reduce((sum, b) => sum + b.net_qty, 0) / ws.yieldWindowDays,
    }
  }, [activeInsumos, periodBatches, showCosts, windowBatches, ws.yieldWindowDays])

  const stockValue = controlled(ws).reduce((sum, i) => sum + Math.max(ws.balance(i.id), 0) * (i.cost ?? 0), 0)
  const low = controlled(ws).filter((i) => {
    const tone = stockStatus(ws.balance(i.id), i.min_stock_kg).tone
    return i.min_stock_kg != null && (tone === 'low' || tone === 'zero')
  })
  const lowText = !low.length
    ? 'Estoque em dia'
    : low.length <= 2
      ? low.map((i) => i.name).join(', ')
      : `${low
          .slice(0, 2)
          .map((i) => i.name)
          .join(', ')} +${low.length - 2}`

  const alerts = productionAlerts(ws)
  const stalled = alerts.filter((a) => !a.title.includes('abaixo da meta')).length
  const belowTarget = alerts.length - stalled
  const alertsText =
    [stalled ? `${stalled} parada${stalled === 1 ? '' : 's'}` : '', belowTarget ? `${belowTarget} abaixo da meta` : ''].filter(Boolean).join(' · ') ||
    'Tudo em dia'

  const pratos = ws.fichas.filter((f) => f.kind === 'prato')
  const aboveCmv = pratos.filter((f) =>
    f.sizes.some((_, si) => {
      const price = Number(f.prices[si]) || 0
      return price > 0 && cmvStatus(fichaCost(ws.costCtx, f, si).ingredients, price, ws.cmvTarget).tone === 'zero'
    }),
  ).length
  const fichasText = ws.fichas.length
    ? `${pratos.length} pratos · ${aboveCmv ? `${aboveCmv} acima da meta de CMV` : 'CMV dentro da meta'}`
    : 'Cadastre a primeira ficha'

  return (
    <>
      <PageHead
        eyebrow="Início"
        title="Dashboard"
        lead="Rendimento, produção, custos e estoque no período escolhido."
        right={
          <>
            <PeriodFilterBar
              customFrom={period.customFrom}
              customTo={period.customTo}
              periodMode={period.periodMode}
              setCustomFrom={period.setCustomFrom}
              setCustomTo={period.setCustomTo}
              setPeriodMode={period.setPeriodMode}
            />
            {ws.can('producao') && (
              <button className="btn pri" type="button" onClick={() => ws.openProduction()}>
                <Plus /> Nova produção
              </button>
            )}
          </>
        }
      />
      <div className="legacy">
        <section className="hero-stats">
          <HeroStatCard
            periodMode={period.periodMode}
            proteins={insumos}
            range={period.range}
            showCosts={showCosts}
            showTargets={showCosts}
            stockValue={stockValue}
            todayCost={summary.cost}
            todayCostPerKg={summary.costPerKg}
            todayCount={summary.count}
            totalNet={summary.totalNet}
            trendBatches={trendBatches}
            weightedAverage={summary.average}
          />
          <div className="hero-stats-secondary">
            <Metric
              icon={Layers}
              label={`Lotes ${periodPhrase(period.periodMode)}`}
              sub={`Média de ${summary.perDay.toFixed(1)}/dia`}
              tone="accent"
              value={String(summary.count)}
            />
            {showCosts && (
              <Metric
                icon={TrendingUp}
                label="Acima da meta"
                sub={summary.monitored ? `${Math.round((summary.above / summary.monitored) * 100)}% das proteínas` : undefined}
                tone="ok"
                value={String(summary.above)}
              />
            )}
            {showCosts && (
              <Metric
                icon={TrendingDown}
                label="Abaixo da meta"
                sub={summary.monitored ? `${Math.round((summary.below / summary.monitored) * 100)}% das proteínas` : undefined}
                tone="warn"
                value={String(summary.below)}
              />
            )}
            <Metric
              icon={Weight}
              label={`Kg produzidos ${periodPhrase(period.periodMode)}`}
              sub={`Média de ${fmtKg(summary.kgPerDay)}/dia`}
              tone="accent"
              value={fmtKg(summary.totalNet)}
            />
          </div>
        </section>

        <div className="dashboard-teasers">
          {ws.can('r-alertas') && (
            <button className={`teaser-card ${alerts.length ? 'danger' : 'ok'}`} type="button" onClick={() => ws.go('r-alertas')}>
              <div className="teaser-card-main">
                <span className="teaser-label">Alertas ativos</span>
                <strong className={alerts.length ? 'warn' : 'ok'}>{alerts.length}</strong>
                <small className="teaser-sub">{alertsText}</small>
              </div>
              <div className="teaser-card-visual">
                <span className="teaser-icon warn">
                  <AlertTriangle size={26} />
                  {alerts.length > 0 && <span className="teaser-icon-dot" />}
                </span>
                <ChevronRight className="teaser-arrow" size={14} />
              </div>
            </button>
          )}
          {ws.can('estoque') && (
            <button className={`teaser-card ${low.length ? 'danger' : 'ok'}`} type="button" onClick={() => ws.go('estoque')}>
              <div className="teaser-card-main">
                <span className="teaser-label">Abaixo do mínimo</span>
                <strong className={low.length ? 'warn' : 'ok'}>{low.length}</strong>
                <small className="teaser-sub">{lowText}</small>
              </div>
              <div className="teaser-card-visual">
                <span className={`teaser-icon ${low.length ? 'warn' : 'ok'}`}>
                  <Box size={26} />
                  {low.length > 0 && <span className="teaser-icon-dot" />}
                </span>
                <ChevronRight className="teaser-arrow" size={14} />
              </div>
            </button>
          )}
          {ws.can('fichas') && (
            <button className="teaser-card" type="button" onClick={() => ws.go('fichas')}>
              <div className="teaser-card-main">
                <span className="teaser-label">Fichas técnicas</span>
                <strong>{ws.fichas.length}</strong>
                <small className="teaser-sub">{fichasText}</small>
              </div>
              <div className="teaser-card-visual">
                <span className="teaser-icon accent">
                  <FileText size={26} />
                </span>
                <ChevronRight className="teaser-arrow" size={14} />
              </div>
            </button>
          )}
        </div>

        <DashboardTab periodBatches={periodBatches} proteins={insumos} range={period.range} showTargets={showCosts} trendBatches={trendBatches} />
      </div>
    </>
  )
}
