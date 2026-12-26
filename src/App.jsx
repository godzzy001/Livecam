import { useEffect, useState } from 'react'
import { BottomNav, ToastHost } from './components/chrome.jsx'
import { Button, EmptyState, Icon } from './components/ui.jsx'
import { NavProvider, useNav } from './lib/nav.jsx'
import { StoreProvider, useStore } from './lib/store.jsx'
import Home from './screens/Home.jsx'
import Login from './screens/Login.jsx'
import Onboarding from './screens/Onboarding.jsx'
import Plans from './screens/Plans.jsx'
import PlanDetail from './screens/PlanDetail.jsx'
import Checkout from './screens/Checkout.jsx'
import Claims from './screens/Claims.jsx'
import ClaimSubmit from './screens/ClaimSubmit.jsx'
import ClaimDetail from './screens/ClaimDetail.jsx'
import Policies from './screens/Policies.jsx'
import PolicyDetail from './screens/PolicyDetail.jsx'
import Profile from './screens/Profile.jsx'
import EditProfile from './screens/EditProfile.jsx'
import Settings from './screens/Settings.jsx'
import Notifications from './screens/Notifications.jsx'
import Payments from './screens/Payments.jsx'
import Support from './screens/Support.jsx'
import Register from './screens/Register.jsx'
import Success from './screens/Success.jsx'

/* ------------------------------------------------------------
   Screen registries — screens are added progressively, unknown
   names fall back to a friendly placeholder so navigation never
   breaks while the app is being built.
   ------------------------------------------------------------ */
const TAB_SCREENS = {
  home: Home,
  plans: Plans,
  policies: Policies,
  claims: Claims,
  profile: Profile,
}

const STACK_SCREENS = {
  planDetail: PlanDetail,
  checkout: Checkout,
  success: Success,
  policyDetail: PolicyDetail,
  claimSubmit: ClaimSubmit,
  claimDetail: ClaimDetail,
  editProfile: EditProfile,
  settings: Settings,
  notifications: Notifications,
  payments: Payments,
  support: Support,
}

function Placeholder({ title = 'Screen' }) {
  const { back } = useNav()
  return (
    <div className="screen screen--pushed">
      <div className="placeholder">
        <div className="appbar">
          <button type="button" className="icon-btn" onClick={back} aria-label="Go back">
            <Icon name="arrow-left" size={20} strokeWidth={2.2} />
          </button>
          <h1 className="appbar__title">{title}</h1>
          <span className="appbar__side" />
        </div>
        <div className="placeholder__body">
          <span className="placeholder__badge">
            <Icon name="sparkles" size={34} strokeWidth={1.8} />
          </span>
          <div className="empty__title">{title}</div>
          <div className="empty__text">
            This part of Venox is being assembled. Every other screen keeps working —
            head back home to continue.
          </div>
          <Button variant="primary" className="mt-16" onClick={back}>
            Go back
          </Button>
        </div>
      </div>
      <ToastHost nonav />
    </div>
  )
}

/** Onboarding → sign in → sign up, shown whenever there is no session. */
function AuthFlow() {
  const [step, setStep] = useState('onboarding')

  return (
    <div className="app">
      <div className="app-body">
        {step === 'onboarding' && <Onboarding onStart={() => setStep('login')} />}
        {step === 'login' && (
          <Login
            onSwitch={() => setStep('register')}
            onBack={() => setStep('onboarding')}
          />
        )}
        {step === 'register' && (
          <Register onSwitch={() => setStep('login')} onBack={() => setStep('login')} />
        )}
      </div>
      <ToastHost nonav />
    </div>
  )
}

function Shell() {
  const { user, ready, confirmCheckout, toast } = useStore()
  const { tab, stack, replace } = useNav()

  useEffect(() => {
    if (!ready || !user) return
    const params = new URLSearchParams(window.location.search)
    const outcome = params.get('checkout')
    if (!outcome) return

    const clean = window.location.pathname + window.location.hash
    window.history.replaceState({}, '', clean)

    if (outcome === 'cancel') {
      toast('Secure checkout was cancelled', 'info')
      return
    }
    if (outcome !== 'success') return

    const sessionId = params.get('session_id')
    if (!sessionId) {
      toast('Missing checkout reference — contact support if you were charged', 'error')
      return
    }
    ;(async () => {
      const res = await confirmCheckout(sessionId)
      if (!res.ok) {
        toast(res.error || 'Could not confirm your payment', 'error')
        return
      }
      toast('Payment confirmed — you are covered!', 'success')
      replace('success', { policyId: res.policy?.id })
    })()
  }, [ready, user, confirmCheckout, replace, toast])

  if (!ready) {
    return (
      <div className="app">
        <div className="app-body">
          <div className="screen center" style={{ minHeight: '70vh' }}>
            <span className="auth__logo">
              <Icon name="shield-check" size={30} strokeWidth={2.2} />
            </span>
            <h1 className="auth__title" style={{ fontSize: 22 }}>
              Securing your session
            </h1>
            <p className="auth__sub">Loading your policies, claims and payments…</p>
          </div>
        </div>
        <ToastHost nonav />
      </div>
    )
  }

  if (!user) return <AuthFlow />

  const top = stack[stack.length - 1]
  const TabScreen = TAB_SCREENS[tab] || Home
  const TopScreen = top ? STACK_SCREENS[top.name] : null

  return (
    <div className="app">
      <div className="app-body">
        {/* Tab layer stays mounted so scroll position is preserved */}
        <TabScreen key={tab} />

        {/* Pushed (full-screen) layer */}
        {top &&
          (TopScreen ? (
            <TopScreen key={top.key} params={top.params} />
          ) : (
            <Placeholder key={top.key} title={humanize(top.name)} />
          ))}
      </div>
      {!top && <BottomNav />}
      <ToastHost nonav={!!top} />
    </div>
  )
}

function humanize(name = '') {
  return name
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (c) => c.toUpperCase())
    .trim()
}

export default function App() {
  return (
    <StoreProvider>
      <NavProvider>
        <Shell />
      </NavProvider>
    </StoreProvider>
  )
}
