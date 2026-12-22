import type { ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowLeftRight,
  ClipboardCheck,
  DollarSign,
  FileText,
  Home,
  LogOut,
  Moon,
  Package,
  Scissors,
  Sun,
  TrendingUp,
  Users,
  Warehouse,
  Boxes,
  ListTree,
  LayoutDashboard,
} from 'lucide-react'
import type { PermKey, ViewKey } from '../lib/perm'
import type { Theme } from '../hooks/useTheme'
import { useWs } from './context'
import { productionAlerts, stockAlerts } from './derive'

type NavItem = { view: ViewKey; label: string; icon: ReactNode; badge?: ReactNode }

export function Shell({
  theme,
  onToggleTheme,
  onSignOut,
  children,
}: {
  theme: Theme
  onToggleTheme: () => void
  onSignOut: () => void
  children: ReactNode
}) {
  const ws = useWs()
  const alertCount = productionAlerts(ws).length + stockAlerts(ws).length
  const openCount = ws.openBatches.length

  const groups: Array<[string | null, NavItem[]]> = [
    [
      null,
      [
        { view: 'inicio', label: 'Início', icon: <Home /> },
        { view: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard /> },
      ],
    ],
    [
      'Cadastros',
      [
        { view: 'insumos', label: 'Insumos', icon: <Package /> },
        { view: 'subprodutos', label: 'Subprodutos', icon: <ListTree /> },
        { view: 'locais', label: 'Estoques', icon: <Warehouse /> },
        { view: 'fichas', label: 'Fichas técnicas', icon: <FileText /> },
        { view: 'usuarios', label: 'Usuários', icon: <Users /> },
      ],
    ],
    [
      'Operação',
      [
        { view: 'estoque', label: 'Estoque', icon: <Boxes /> },
        {
          view: 'producao',
          label: 'Produção',
          icon: <Scissors />,
          badge: openCount ? (
            <span className="badge" title="Produções em andamento">
              {openCount}
            </span>
          ) : null,
        },
        { view: 'auditoria', label: 'Auditoria', icon: <ClipboardCheck /> },
      ],
    ],
    [
      'Relatórios',
      [
        { view: 'r-rend', label: 'Rendimento', icon: <TrendingUp /> },
        { view: 'r-mov', label: 'Movimentações', icon: <ArrowLeftRight /> },
        { view: 'r-custos', label: 'Custos', icon: <DollarSign /> },
        {
          view: 'r-alertas',
          label: 'Alertas',
          icon: <AlertTriangle />,
          badge: <span className={`badge${alertCount ? '' : ' muted'}`}>{alertCount}</span>,
        },
      ],
    ],
  ]

  const allowed = (view: ViewKey) => view === 'perfil' || view === 'dashboard' || ws.can(view as PermKey)

  return (
    <>
      <aside className="side">
        <div className="brand">
          <div className="logo">cc</div>
          <div>
            <b>controle do chefe</b>
            <small>{ws.account?.name ?? 'Controle de estoque'}</small>
          </div>
        </div>
        {groups.map(([label, items]) => {
          const visible = items.filter((item) => allowed(item.view))
          if (!visible.length) return null
          return (
            <div key={label ?? 'top'} style={{ display: 'contents' }}>
              {label && <div className="navlabel">{label}</div>}
              {visible.map((item) => (
                <button
                  key={item.view}
                  className={`nav${ws.view === item.view ? ' on' : ''}`}
                  type="button"
                  onClick={() => {
                    ws.setMovItemFilter('')
                    ws.go(item.view)
                  }}
                >
                  {item.icon}
                  {item.label}
                  {item.badge}
                </button>
              ))}
            </div>
          )
        })}
        <div className="sidefoot">
          <button className={`userbtn${ws.view === 'perfil' ? ' on' : ''}`} type="button" onClick={() => ws.go('perfil')} title="Minha conta">
            <b>{ws.profile.full_name?.trim() || ws.profile.email}</b>
            <small>{ws.myAccess?.name ?? 'Sem perfil'}</small>
          </button>
          <button className="footbtn" type="button" onClick={onToggleTheme}>
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            <span>{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
          </button>
          <button className="footbtn" type="button" onClick={onSignOut}>
            <LogOut size={17} />
            <span>Sair</span>
          </button>
        </div>
      </aside>
      <main className="mainarea">
        <div className="wrap">
          {ws.error && (
            <div className="alert">
              <div>
                <b>Não foi possível carregar tudo.</b> {ws.error}
              </div>
              <div className="row">
                <button className="btn sm" type="button" onClick={() => void ws.reload()}>
                  Tentar de novo
                </button>
              </div>
            </div>
          )}
          {allowed(ws.view) ? children : null}
        </div>
      </main>
    </>
  )
}
