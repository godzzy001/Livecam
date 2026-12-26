import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { CLAIM_STATUSES } from './seed.js'
import {
  api,
  ApiRequestError,
  newIdempotencyKey,
  refreshSession,
  setAccessToken,
  setSessionLostHandler,
} from './api.js'

const StoreContext = createContext(null)

const EMPTY = {
  user: null,
  policies: [],
  claims: [],
  transactions: [],
  notifications: [],
  settings: {
    push: true,
    email: true,
    sms: false,
    marketing: false,
    biometric: true,
    autoRenew: true,
  },
  cards: [],
  paymentProvider: 'sandbox',
}

function errorMessage(err, fallback = 'Something went wrong. Please try again.') {
  if (err instanceof ApiRequestError) return err.message || fallback
  return fallback
}

let seq = 1000
const nextId = (prefix) => `${prefix}-${Date.now().toString(36).toUpperCase()}${seq++}`

export function StoreProvider({ children }) {
  const [state, setState] = useState(EMPTY)
  const [toasts, setToasts] = useState([])
  const [ready, setReady] = useState(false)
  const timers = useRef([])
  const stateRef = useRef(state)
  stateRef.current = state

  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  /* ---------------- Toasts ---------------- */
  const toast = useCallback((message, type = 'success') => {
    const id = nextId('t')
    setToasts((list) => [...list, { id, message, type }])
    const timer = setTimeout(() => {
      setToasts((list) => list.filter((t) => t.id !== id))
    }, 2800)
    timers.current.push(timer)
  }, [])

  const dismissToast = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id))
  }, [])

  const clearSession = useCallback(() => {
    setAccessToken(null)
    setState((s) => ({ ...EMPTY, paymentProvider: s.paymentProvider }))
  }, [])

  /* ---------------- Data loading ---------------- */
  const loadData = useCallback(async () => {
    const [me, policies, claims, transactions, notifications, methods] = await Promise.all([
      api.get('/account/me'),
      api.get('/policies'),
      api.get('/claims'),
      api.get('/payments/transactions'),
      api.get('/notifications'),
      api.get('/payments/methods'),
    ])
    setState((s) => ({
      ...s,
      user: me.user,
      settings: me.settings,
      policies: policies.policies,
      claims: claims.claims,
      transactions: transactions.transactions,
      notifications: notifications.notifications,
      cards: methods.methods,
    }))
    return me.user
  }, [])

  const applySession = useCallback(
    async (session) => {
      setAccessToken(session.accessToken)
      await loadData()
      return session.user
    },
    [loadData],
  )

  /* ---------------- Session bootstrap ---------------- */
  useEffect(() => {
    let cancelled = false
    setSessionLostHandler(() => {
      clearSession()
      toast('Your session expired. Please sign in again.', 'error')
    })

    ;(async () => {
      try {
        const cfg = await api.get('/payments/config', { auth: false }).catch(() => null)
        if (!cancelled && cfg?.provider) {
          setState((s) => ({ ...s, paymentProvider: cfg.provider }))
        }
        const session = await refreshSession()
        if (cancelled) return
        if (session?.accessToken) {
          setAccessToken(session.accessToken)
          try {
            await loadData()
          } catch {
            clearSession()
          }
        }
      } catch {
        /* offline or no session — the auth screens remain usable */
      } finally {
        if (!cancelled) setReady(true)
      }
    })()

    return () => {
      cancelled = true
      setSessionLostHandler(null)
    }
  }, [clearSession, loadData, toast])

  /* ---------------- Auth ---------------- */
  const login = useCallback(
    async (email, password) => {
      try {
        const res = await api.post(
          '/auth/login',
          { email: email.trim().toLowerCase(), password },
          { auth: false },
        )
        if (res.mfaRequired) {
          return { ok: true, mfaRequired: true, challengeToken: res.challengeToken }
        }
        await applySession(res)
        return { ok: true }
      } catch (err) {
        return { ok: false, error: errorMessage(err, 'Incorrect email or password.') }
      }
    },
    [applySession],
  )

  const verifyMfa = useCallback(
    async (challengeToken, code) => {
      try {
        const res = await api.post(
          '/auth/mfa/verify',
          { challengeToken, code: String(code).trim() },
          { auth: false },
        )
        await applySession(res)
        return { ok: true }
      } catch (err) {
        return { ok: false, error: errorMessage(err, 'That code is not valid.') }
      }
    },
    [applySession],
  )

  const register = useCallback(
    async ({ name, email, password }) => {
      try {
        const res = await api.post(
          '/auth/register',
          { name: name.trim(), email: email.trim().toLowerCase(), password },
          { auth: false },
        )
        await applySession(res)
        return { ok: true }
      } catch (err) {
        return { ok: false, error: errorMessage(err, 'Could not create your account.') }
      }
    },
    [applySession],
  )

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout', undefined, { noRefresh: true })
    } catch {
      /* cookie may already be gone; clear locally regardless */
    }
    clearSession()
  }, [clearSession])

  const updateProfile = useCallback(async (patch) => {
    try {
      const res = await api.patch('/account/me', patch)
      setState((s) => ({ ...s, user: { ...s.user, ...res.user } }))
      return { ok: true, user: res.user }
    } catch (err) {
      return { ok: false, error: errorMessage(err, 'Could not save your profile.') }
    }
  }, [])

  const uploadAvatar = useCallback(async (file) => {
    try {
      const res = await api.upload('/account/avatar', file)
      setState((s) => ({ ...s, user: { ...s.user, ...res.user } }))
      return { ok: true, url: res.url, user: res.user }
    } catch (err) {
      return { ok: false, error: errorMessage(err, 'Could not upload your photo.') }
    }
  }, [])

  const changePassword = useCallback(async (current, next) => {
    try {
      await api.post('/auth/password', { currentPassword: current, newPassword: next })
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err, 'Could not change your password.') }
    }
  }, [])

  const requestPasswordReset = useCallback(async (email) => {
    try {
      await api.post('/auth/forgot-password', { email }, { auth: false })
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err) }
    }
  }, [])

  const exportData = useCallback(async () => {
    try {
      const data = await api.get('/account/me/export')
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'venox-data-export.json'
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err, 'Could not export your data.') }
    }
  }, [])

  const deleteAccount = useCallback(async () => {
    try {
      await api.del('/account/me')
      clearSession()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err, 'Could not delete your account.') }
    }
  }, [clearSession])

  /* ---------------- MFA ---------------- */
  const startMfaSetup = useCallback(async () => {
    try {
      const res = await api.post('/auth/mfa/setup')
      return { ok: true, ...res }
    } catch (err) {
      return { ok: false, error: errorMessage(err, 'Could not start MFA setup.') }
    }
  }, [])

  const enableMfa = useCallback(async (code) => {
    try {
      await api.post('/auth/mfa/enable', { code: String(code).trim() })
      setState((s) => ({ ...s, user: { ...s.user, mfaEnabled: true } }))
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err, 'That code is not valid.') }
    }
  }, [])

  const disableMfa = useCallback(async (password, code) => {
    try {
      await api.post('/auth/mfa/disable', { password, code: String(code).trim() })
      setState((s) => ({ ...s, user: { ...s.user, mfaEnabled: false } }))
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err, 'Could not disable MFA.') }
    }
  }, [])

  /* ---------------- Settings ---------------- */
  const toggleSetting = useCallback(
    async (key) => {
      const previous = stateRef.current.settings
      const nextValue = !previous[key]
      setState((s) => ({ ...s, settings: { ...s.settings, [key]: nextValue } }))
      try {
        const res = await api.patch('/account/me/settings', { [key]: nextValue })
        setState((s) => ({ ...s, settings: res.settings }))
        return { ok: true }
      } catch (err) {
        setState((s) => ({ ...s, settings: previous }))
        return { ok: false, error: errorMessage(err, 'Could not save that setting.') }
      }
    },
    [],
  )

  /* ---------------- Purchases ---------------- */
  const purchasePlan = useCallback(
    async ({ planId, term = 'Annual', addons = [], cardId }) => {
      try {
        const idempotencyKey = newIdempotencyKey()
        if (stateRef.current.paymentProvider === 'stripe') {
          const res = await api.post(
            '/payments/checkout',
            { kind: 'purchase', planId, term, addons },
            { headers: { 'Idempotency-Key': idempotencyKey } },
          )
          return { ok: true, checkoutUrl: res.checkout.url, checkout: res.checkout }
        }

        const intent = await api.post(
          '/payments/intents',
          { planId, term, addons },
          { headers: { 'Idempotency-Key': idempotencyKey } },
        )
        const res = await api.post(
          `/payments/intents/${intent.intent.id}/confirm`,
          { paymentMethodId: cardId || undefined },
          { headers: { 'Idempotency-Key': idempotencyKey } },
        )
        await loadData()
        return { ok: true, policy: res.policy, txn: res.transaction }
      } catch (err) {
        return { ok: false, error: errorMessage(err, 'Payment failed — please try again.') }
      }
    },
    [loadData],
  )

  const renewPolicy = useCallback(
    async (policyId) => {
      try {
        if (stateRef.current.paymentProvider === 'stripe') {
          const res = await api.post(
            '/payments/checkout',
            { kind: 'renewal', policyId },
            { headers: { 'Idempotency-Key': newIdempotencyKey() } },
          )
          return { ok: true, checkoutUrl: res.checkout.url, checkout: res.checkout }
        }
        const res = await api.post(
          `/policies/${encodeURIComponent(policyId)}/renew`,
          undefined,
          { headers: { 'Idempotency-Key': newIdempotencyKey() } },
        )
        await loadData()
        return { ok: true, policy: res.policy, txn: res.transaction }
      } catch (err) {
        return { ok: false, error: errorMessage(err, 'Could not renew this policy.') }
      }
    },
    [loadData],
  )

  const updatePolicy = useCallback(async (policyId, patch) => {
    try {
      const res = await api.patch(`/policies/${encodeURIComponent(policyId)}`, patch)
      setState((s) => ({
        ...s,
        policies: s.policies.map((p) => (p.id === policyId ? res.policy : p)),
      }))
      return { ok: true, policy: res.policy }
    } catch (err) {
      return { ok: false, error: errorMessage(err, 'Could not update this policy.') }
    }
  }, [])

  const cancelPolicy = useCallback(async (policyId) => {
    try {
      const res = await api.post(`/policies/${encodeURIComponent(policyId)}/cancel`)
      setState((s) => ({
        ...s,
        policies: s.policies.map((p) => (p.id === policyId ? res.policy : p)),
      }))
      return { ok: true, policy: res.policy }
    } catch (err) {
      return { ok: false, error: errorMessage(err, 'Could not cancel this policy.') }
    }
  }, [])

  const confirmCheckout = useCallback(
    async (sessionId) => {
      try {
        const res = await api.post('/payments/checkout/confirm', { sessionId })
        await loadData()
        return { ok: true, policy: res.policy, txn: res.transaction }
      } catch (err) {
        return { ok: false, error: errorMessage(err, 'Could not confirm your payment.') }
      }
    },
    [loadData],
  )

  /* ---------------- Claims ---------------- */
  const submitClaim = useCallback(
    async ({ policyId, type, title, description, amount, date, priority }) => {
      try {
        const res = await api.post('/claims', {
          policyId,
          type: type || 'Other',
          title,
          description,
          amount: Number(amount),
          date,
          priority: priority || 'Standard',
        })
        await loadData()
        return { ok: true, claim: res.claim }
      } catch (err) {
        return { ok: false, error: errorMessage(err, 'Could not submit your claim.') }
      }
    },
    [loadData],
  )

  const withdrawClaim = useCallback(
    async (claimId) => {
      try {
        const res = await api.post(`/claims/${encodeURIComponent(claimId)}/withdraw`)
        setState((s) => ({
          ...s,
          claims: s.claims.map((c) => (c.id === claimId ? res.claim : c)),
        }))
        return { ok: true, claim: res.claim }
      } catch (err) {
        return { ok: false, error: errorMessage(err, 'Could not withdraw this claim.') }
      }
    },
    [],
  )

  /* ---------------- Notifications ---------------- */
  const markAllRead = useCallback(async () => {
    setState((s) => ({
      ...s,
      notifications: s.notifications.map((n) => ({ ...n, read: true })),
    }))
    try {
      await api.post('/notifications/read-all')
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err, 'Could not update notifications.') }
    }
  }, [])

  const markRead = useCallback(async (id) => {
    setState((s) => ({
      ...s,
      notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }))
    try {
      await api.post(`/notifications/${encodeURIComponent(id)}/read`)
      return { ok: true }
    } catch {
      return { ok: false }
    }
  }, [])

  const clearNotifications = useCallback(async () => {
    setState((s) => ({ ...s, notifications: [] }))
    try {
      await api.del('/notifications')
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err, 'Could not clear notifications.') }
    }
  }, [])

  /* ---------------- Payment methods ---------------- */
  const addCard = useCallback(async (card) => {
    try {
      const res = await api.post('/payments/methods', {
        cardNumber: card.cardNumber || card.number,
        exp: card.exp,
        primary: !!card.primary,
      })
      setState((s) => ({ ...s, cards: [...s.cards, res.method] }))
      return { ok: true, card: res.method }
    } catch (err) {
      return { ok: false, error: errorMessage(err, 'Could not add this card.') }
    }
  }, [])

  const removeCard = useCallback(async (id) => {
    const previous = stateRef.current.cards
    setState((s) => ({ ...s, cards: s.cards.filter((c) => c.id !== id) }))
    try {
      await api.del(`/payments/methods/${encodeURIComponent(id)}`)
      const res = await api.get('/payments/methods')
      setState((s) => ({ ...s, cards: res.methods }))
      return { ok: true }
    } catch (err) {
      setState((s) => ({ ...s, cards: previous }))
      return { ok: false, error: errorMessage(err, 'Could not remove this card.') }
    }
  }, [])

  const makePrimaryCard = useCallback(async (id) => {
    try {
      await api.post(`/payments/methods/${encodeURIComponent(id)}/primary`)
      const res = await api.get('/payments/methods')
      setState((s) => ({ ...s, cards: res.methods }))
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err, 'Could not update your card.') }
    }
  }, [])

  /* ---------------- Misc ---------------- */
  const resetDemo = useCallback(async () => {
    try {
      await api.post('/dev/reset-demo')
      clearSession()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err, 'Could not reset the demo data.') }
    }
  }, [clearSession])

  const unreadCount = useMemo(
    () => state.notifications.filter((n) => !n.read).length,
    [state.notifications],
  )

  const activePolicies = useMemo(
    () => state.policies.filter((p) => p.status === 'active'),
    [state.policies],
  )

  const value = useMemo(
    () => ({
      ...state,
      ready,
      toasts,
      toast,
      dismissToast,
      unreadCount,
      activePolicies,
      claimStatuses: CLAIM_STATUSES,
      login,
      verifyMfa,
      register,
      logout,
      updateProfile,
      uploadAvatar,
      changePassword,
      requestPasswordReset,
      exportData,
      deleteAccount,
      startMfaSetup,
      enableMfa,
      disableMfa,
      toggleSetting,
      purchasePlan,
      renewPolicy,
      updatePolicy,
      cancelPolicy,
      submitClaim,
      withdrawClaim,
      markRead,
      markAllRead,
      clearNotifications,
      addCard,
      removeCard,
      makePrimaryCard,
      confirmCheckout,
      resetDemo,
    }),
    [
      state,
      ready,
      toasts,
      toast,
      dismissToast,
      unreadCount,
      activePolicies,
      login,
      verifyMfa,
      register,
      logout,
      updateProfile,
      uploadAvatar,
      changePassword,
      requestPasswordReset,
      exportData,
      deleteAccount,
      startMfaSetup,
      enableMfa,
      disableMfa,
      toggleSetting,
      purchasePlan,
      renewPolicy,
      updatePolicy,
      cancelPolicy,
      submitClaim,
      withdrawClaim,
      markRead,
      markAllRead,
      clearNotifications,
      addCard,
      removeCard,
      makePrimaryCard,
      confirmCheckout,
      resetDemo,
    ],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore() {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used inside <StoreProvider>')
  return ctx
}
