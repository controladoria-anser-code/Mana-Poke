import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, LogOut, RefreshCw } from 'lucide-react'
import type { Session } from '@supabase/supabase-js'
import './App.css'
import './redesign.css'
import { supabase, isSupabaseConfigured } from './lib/supabase'
import type { Account, PlanSlug, Profile, Subscription } from './types'
import { accountHasAccess } from './lib/billing'
import { type Theme, useTheme } from './hooks/useTheme'
import { AuthPanel, type AuthMode, SetupRequired, Splash } from './components/AuthViews'
import { LandingPage } from './components/LandingPage'
import { PaywallScreen } from './components/BillingViews'
import { WorkspaceProvider } from './workspace/context'
import { WorkspaceRoot } from './workspace/WorkspaceRoot'

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [booting, setBooting] = useState(isSupabaseConfigured)
  const [authMessage, setAuthMessage] = useState('')
  const [showLogin, setShowLogin] = useState(false)
  const [authMode, setAuthMode] = useState<AuthMode>('signin')
  const [pendingPlan, setPendingPlan] = useState<PlanSlug | null>(null)
  const { theme, toggleTheme } = useTheme()

  useEffect(() => {
    if (!supabase) {
      return
    }

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        setSession(data.session)
        if (error) setAuthMessage(`Não foi possível recuperar a sessão: ${error.message}`)
      })
      .catch(() => setAuthMessage('Não foi possível conectar ao serviço de autenticação.'))
      .finally(() => setBooting(false))

    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
    })

    return () => data.subscription.unsubscribe()
  }, [])

  if (!isSupabaseConfigured) return <SetupRequired />
  if (booting) return <Splash text="Carregando sessão..." />
  if (!session) {
    return showLogin ? (
      <AuthPanel initialMessage={authMessage} initialMode={authMode} onBack={() => setShowLogin(false)} />
    ) : (
      <LandingPage
        onEnter={() => {
          setAuthMode('signin')
          setShowLogin(true)
        }}
        onSelectPlan={(plan) => {
          setPendingPlan(plan)
          setAuthMode('signup')
          setShowLogin(true)
        }}
        onStartSignup={() => {
          setAuthMode('signup')
          setShowLogin(true)
        }}
      />
    )
  }

  return (
    <Workspace
      onToggleTheme={toggleTheme}
      onConsumePendingPlan={() => setPendingPlan(null)}
      pendingPlan={pendingPlan}
      session={session}
      theme={theme}
    />
  )
}

function Workspace({
  onConsumePendingPlan,
  pendingPlan,
  session,
  theme,
  onToggleTheme,
}: {
  onConsumePendingPlan: () => void
  pendingPlan: PlanSlug | null
  session: Session
  theme: Theme
  onToggleTheme: () => void
}) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [account, setAccount] = useState<Account | null>(null)
  const [subscription, setSubscription] = useState<Subscription | null>(null)
  const [loading, setLoading] = useState(true)
  const [status, setStatus] = useState('')
  const [checkingOutPlan, setCheckingOutPlan] = useState<PlanSlug | null>(null)
  const [billingError, setBillingError] = useState(() => {
    const checkout = new URLSearchParams(window.location.search).get('checkout')
    if (checkout === 'success') return 'Pagamento confirmado! Pode levar alguns segundos para liberar o acesso — atualize a página se necessário.'
    if (checkout === 'cancel') return 'Checkout cancelado. Você pode tentar novamente quando quiser.'
    return ''
  })

  // Perfil, conta e assinatura: o mínimo para decidir entre paywall e sistema.
  const loadGate = useCallback(async () => {
    if (!supabase) return
    setLoading(true)
    setStatus('')
    try {
      const { data: row, error } = await supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle()
      if (error) {
        setProfile(null)
        setStatus(`Não foi possível carregar o perfil: ${error.message}`)
        return
      }
      const next = row as Profile | null
      if (!next || !next.enabled) {
        setProfile(null)
        setStatus('Seu acesso ainda não foi habilitado. Solicite a um administrador que regularize o usuário.')
        return
      }
      const [{ data: acc }, { data: sub }] = await Promise.all([
        supabase.from('accounts').select('*').eq('id', next.account_id).maybeSingle(),
        supabase.from('subscriptions').select('*').eq('account_id', next.account_id).maybeSingle(),
      ])
      setAccount((acc ?? null) as Account | null)
      setSubscription((sub ?? null) as Subscription | null)
      setProfile(next)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Erro inesperado ao carregar o acesso.')
    } finally {
      setLoading(false)
    }
  }, [session.user.id])

  useEffect(() => {
    let cancelled = false
    queueMicrotask(() => {
      if (!cancelled) void loadGate()
    })
    return () => {
      cancelled = true
    }
  }, [loadGate])

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('checkout')) {
      window.history.replaceState(null, '', window.location.pathname)
    }
  }, [])

  const startCheckout = useCallback(async (planSlug: PlanSlug) => {
    if (!supabase) return
    setCheckingOutPlan(planSlug)
    setBillingError('')
    const { data, error } = await supabase.functions.invoke('create-checkout-session', { body: { planSlug } })
    if (error || !data?.url) {
      setBillingError('Não foi possível iniciar o checkout. Tente novamente em instantes.')
      setCheckingOutPlan(null)
      return
    }
    window.location.href = data.url as string
  }, [])

  async function openBillingPortal() {
    if (!supabase) return
    const { data, error } = await supabase.functions.invoke('create-billing-portal-session')
    if (error || !data?.url) {
      setBillingError('Não foi possível abrir o portal de cobrança.')
      return
    }
    window.location.href = data.url as string
  }

  async function signOut() {
    if (!supabase) return
    await supabase.auth.signOut()
  }

  useEffect(() => {
    if (pendingPlan === null || loading || !profile || profile.role !== 'admin' || subscription) return
    const plan = pendingPlan
    queueMicrotask(() => {
      onConsumePendingPlan()
      void startCheckout(plan)
    })
  }, [loading, onConsumePendingPlan, pendingPlan, profile, subscription, startCheckout])

  if (loading) return <Splash text="Sincronizando dados..." />
  if (!profile) {
    return (
      <main className="setup-screen">
        <section className="setup-panel">
          <AlertTriangle size={28} />
          <h1>Acesso não configurado</h1>
          <p>{status}</p>
          <div className="setup-actions">
            <button className="secondary-btn" type="button" onClick={() => void loadGate()}>
              <RefreshCw size={17} />
              Tentar novamente
            </button>
            <button className="primary-btn" type="button" onClick={() => void signOut()}>
              <LogOut size={17} />
              Sair
            </button>
          </div>
        </section>
      </main>
    )
  }

  if (!accountHasAccess(account, subscription)) {
    return (
      <PaywallScreen
        accountName={account?.name ?? 'sua conta'}
        checkingOutPlan={checkingOutPlan}
        errorMessage={billingError}
        onCheckout={startCheckout}
        onSignOut={signOut}
      />
    )
  }

  return (
    <WorkspaceProvider profile={profile}>
      <WorkspaceRoot
        theme={theme}
        onToggleTheme={onToggleTheme}
        onSignOut={() => void signOut()}
        billing={{ billingError, checkingOutPlan, onCheckout: startCheckout, onManageBilling: openBillingPortal }}
      />
    </WorkspaceProvider>
  )
}

export default App
