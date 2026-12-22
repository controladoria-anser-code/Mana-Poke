import { useEffect } from 'react'
import { ProfileTab } from '../components/ProfileTab'
import type { Theme } from '../hooks/useTheme'
import type { PlanSlug } from '../types'
import { useWs } from './context'
import { Shell } from './Shell'
import { InicioView } from './Inicio'
import { DashboardView } from './Dashboard'
import { InsumosView, SubprodutosView } from './Cadastros'
import { LocaisView } from './Locais'
import { FichaEditorDrawer, FichasView } from './Fichas'
import { UsuariosView } from './Usuarios'
import { EstoqueView } from './Estoque'
import { ProducaoView, StartProductionModal } from './Producao'
import { AuditoriaView } from './Auditoria'
import { AlertasView, CustosView, MovimentacoesView, RendimentoView } from './Relatorios'
import { LancamentosDrawer } from './Lancamentos'
import { PageHead } from './ui'
import './workspace.css'

export type BillingProps = {
  billingError: string
  checkingOutPlan: PlanSlug | null
  onCheckout: (plan: PlanSlug) => void
  onManageBilling: () => void
}

export function WorkspaceRoot({
  theme,
  onToggleTheme,
  onSignOut,
  billing,
}: {
  theme: Theme
  onToggleTheme: () => void
  onSignOut: () => void
  billing: BillingProps
}) {
  const ws = useWs()
  const { setOpenProduction, openModal, can, toast } = ws

  useEffect(() => {
    setOpenProduction((insumoId?: string) => {
      if (!can('producao')) return toast('Seu perfil não pode lançar produção.', 'err')
      openModal(<StartProductionModal preInsumo={insumoId} />)
    })
  }, [setOpenProduction, openModal, can, toast])

  const views = {
    inicio: <InicioView />,
    dashboard: <DashboardView />,
    insumos: <InsumosView />,
    subprodutos: <SubprodutosView />,
    locais: <LocaisView />,
    fichas: <FichasView />,
    usuarios: <UsuariosView />,
    estoque: <EstoqueView />,
    producao: <ProducaoView />,
    auditoria: <AuditoriaView />,
    'r-rend': <RendimentoView />,
    'r-mov': <MovimentacoesView />,
    'r-custos': <CustosView />,
    'r-alertas': <AlertasView />,
    perfil: (
      <>
        <PageHead eyebrow="Conta" title="Minha conta" lead="Seus dados, plano e assinatura." />
        <div className="legacy">
          <ProfileTab
            account={ws.account}
            billingError={billing.billingError}
            checkingOutPlan={billing.checkingOutPlan}
            onCheckout={billing.onCheckout}
            onManageBilling={billing.onManageBilling}
            profile={ws.profile}
            subscription={ws.subscription}
          />
        </div>
      </>
    ),
  }

  return (
    <>
      <Shell theme={theme} onToggleTheme={onToggleTheme} onSignOut={onSignOut}>
        {views[ws.view]}
      </Shell>
      <LancamentosDrawer />
      <FichaEditorDrawer />
    </>
  )
}
