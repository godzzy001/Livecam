import { useState } from 'react'
import { Button, Field, Icon, IconButton, PasswordField } from '../components/ui.jsx'
import { useStore } from '../lib/store.jsx'

const DEMO = { email: 'demo@venox.app', password: 'demo1234' }

/**
 * Sign in — validation, loading and error states included.
 */
export default function Login({ onSwitch, onBack }) {
  const { login, verifyMfa, requestPasswordReset, toast } = useStore()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [challenge, setChallenge] = useState(null)
  const [code, setCode] = useState('')

  async function submit(e) {
    e.preventDefault()
    const next = {}
    if (!email.trim()) next.email = 'Email is required'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      next.email = 'Enter a valid email address'
    if (!password) next.password = 'Password is required'
    setErrors(next)
    if (Object.keys(next).length) return

    setBusy(true)
    const res = await login(email, password)
    setBusy(false)
    if (!res.ok) {
      setErrors({ password: res.error })
      toast(res.error, 'error')
      return
    }
    if (res.mfaRequired) {
      setChallenge(res.challengeToken)
      toast('Enter the 6-digit code from your authenticator app', 'info')
    }
  }

  async function submitMfa(e) {
    e.preventDefault()
    if (!/^\d{6}$/.test(code.trim())) {
      setErrors({ code: 'Enter the 6-digit authenticator code' })
      return
    }
    setBusy(true)
    const res = await verifyMfa(challenge, code)
    setBusy(false)
    if (!res.ok) {
      setErrors({ code: res.error })
      toast(res.error, 'error')
    }
  }

  async function forgotPassword() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrors((s) => ({ ...s, email: 'Enter your email address first' }))
      return
    }
    const res = await requestPasswordReset(email.trim())
    toast(
      res.ok
        ? 'If that email is registered, a reset link is on its way'
        : res.error,
      res.ok ? 'success' : 'error',
    )
  }

  function useDemo() {
    setEmail(DEMO.email)
    setPassword(DEMO.password)
    setErrors({})
    toast('Demo credentials filled in', 'info')
  }

  if (challenge) {
    return (
      <div className="screen auth">
        <div className="auth__wrap">
          <div className="row between">
            <IconButton
              icon="arrow-left"
              label="Back"
              onClick={() => {
                setChallenge(null)
                setCode('')
              }}
            />
            <IconButton
              icon="help"
              label="Help"
              onClick={() => toast('Use the code from your authenticator app', 'info')}
            />
          </div>

          <span className="auth__logo mt-24">
            <Icon name="shield-check" size={26} strokeWidth={2.2} />
          </span>
          <h1 className="auth__title">Two-step verification</h1>
          <p className="auth__sub">
            Open your authenticator app and enter the current 6-digit code for Venox.
          </p>

          <form className="stack gap-16 mt-24" onSubmit={submitMfa} noValidate>
            <Field label="Authentication code" icon="key" error={errors.code}>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="123456"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                  if (errors.code) setErrors((s) => ({ ...s, code: undefined }))
                }}
              />
            </Field>
            <Button type="submit" block size="lg" loading={busy}>
              Verify &amp; sign in
            </Button>
          </form>

          <p className="auth__foot">
            Lost your device?{' '}
            <button type="button" onClick={() => setChallenge(null)}>
              Use your password again
            </button>
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="screen auth">
      <div className="auth__wrap">
        <div className="row between">
          <IconButton icon="arrow-left" label="Back" onClick={onBack} />
          <IconButton icon="help" label="Help" onClick={() => toast('Support is one tap away in the app', 'info')} />
        </div>

        <span className="auth__logo mt-24">
          <Icon name="shield-check" size={26} strokeWidth={2.2} />
        </span>
        <h1 className="auth__title">Welcome back</h1>
        <p className="auth__sub">Sign in to manage your policies, claims and payments.</p>

        <form className="stack gap-16 mt-24" onSubmit={submit} noValidate>
          <Field label="Email address" icon="at" error={errors.email}>
            <input
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                if (errors.email) setErrors((s) => ({ ...s, email: undefined }))
              }}
            />
          </Field>

          <PasswordField
            label="Password"
            placeholder="••••••••"
            autoComplete="current-password"
            value={password}
            error={errors.password}
            onChange={(e) => {
              setPassword(e.target.value)
              if (errors.password) setErrors((s) => ({ ...s, password: undefined }))
            }}
          />

          <div className="row between">
            <span />
            <button
              type="button"
              className="linklike"
              onClick={forgotPassword}
            >
              Forgot password?
            </button>
          </div>

          <Button type="submit" block size="lg" loading={busy}>
            Sign In
          </Button>
        </form>

        <div className="auth__demo">
          <span className="tile tile--violet">
            <Icon name="sparkles" size={20} strokeWidth={2.1} />
          </span>
          <div className="grow">
            <div className="row-item__title" style={{ fontSize: 14 }}>
              Try the demo account
            </div>
            <div className="row-item__sub">demo@venox.app · demo1234</div>
          </div>
          <Button variant="tint" size="sm" onClick={useDemo}>
            Use
          </Button>
        </div>

        <p className="auth__foot">
          Don’t have an account?{' '}
          <button type="button" onClick={onSwitch}>
            Sign up
          </button>
        </p>
      </div>
    </div>
  )
}
