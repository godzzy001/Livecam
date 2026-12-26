import { useState } from 'react'
import { Button, Field, Icon, IconButton, PasswordField } from '../components/ui.jsx'
import { useStore } from '../lib/store.jsx'

/**
 * Registration — validates every field, shows inline errors,
 * then creates the account and lands on Home.
 */
export default function Register({ onSwitch, onBack }) {
  const { register, toast } = useStore()
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' })
  const [agree, setAgree] = useState(false)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }))
    if (errors[key]) setErrors((s) => ({ ...s, [key]: undefined }))
  }

  async function submit(e) {
    e.preventDefault()
    const next = {}
    if (!form.name.trim()) next.name = 'Please enter your full name'
    if (!form.email.trim()) next.email = 'Email is required'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))
      next.email = 'Enter a valid email address'
    if (form.password.length < 8) next.password = 'At least 8 characters'
    if (form.confirm !== form.password) next.confirm = 'Passwords do not match'
    if (!agree) next.agree = 'Please accept the terms to continue'
    setErrors(next)
    if (Object.keys(next).length) return

    setBusy(true)
    const res = await register(form)
    setBusy(false)
    if (!res.ok) {
      setErrors({ email: res.error })
      toast(res.error, 'error')
      return
    }
    toast(`Welcome to Venox, ${form.name.split(' ')[0]}!`)
  }

  return (
    <div className="screen auth">
      <div className="auth__wrap">
        <div className="row between">
          <IconButton icon="arrow-left" label="Back" onClick={onBack} />
          <IconButton icon="lock" label="Secure" onClick={() => toast('Your data is encrypted end-to-end', 'info')} />
        </div>

        <span className="auth__logo mt-24">
          <Icon name="user" size={26} strokeWidth={2.2} />
        </span>
        <h1 className="auth__title">Create your account</h1>
        <p className="auth__sub">
          One account for every policy, claim and payment — in under a minute.
        </p>

        <form className="stack gap-16 mt-24" onSubmit={submit} noValidate>
          <Field label="Full name" icon="user" error={errors.name}>
            <input
              type="text"
              autoComplete="name"
              placeholder="Peter Axelsen"
              value={form.name}
              onChange={set('name')}
            />
          </Field>

          <Field label="Email address" icon="at" error={errors.email}>
            <input
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={form.email}
              onChange={set('email')}
            />
          </Field>

          <PasswordField
            label="Password"
            placeholder="At least 8 characters"
            autoComplete="new-password"
            value={form.password}
            error={errors.password}
            onChange={set('password')}
          />

          <PasswordField
            label="Confirm password"
            placeholder="Repeat your password"
            autoComplete="new-password"
            value={form.confirm}
            error={errors.confirm}
            onChange={set('confirm')}
          />

          <div>
            <button
              type="button"
              className="agree"
              onClick={() => {
                setAgree((v) => !v)
                if (errors.agree) setErrors((s) => ({ ...s, agree: undefined }))
              }}
            >
              <span className={agree ? 'agree__box on' : 'agree__box'}>
                {agree && <Icon name="check" size={13} strokeWidth={3.2} />}
              </span>
              <span className="agree__text">
                I agree to the <b>Terms of Service</b> and <b>Privacy Policy</b>.
              </span>
            </button>
            {errors.agree && (
              <span className="field__error mt-4">
                <Icon name="alert" size={13} strokeWidth={2.6} />
                {errors.agree}
              </span>
            )}
          </div>

          <Button type="submit" block size="lg" loading={busy}>
            Create Account
          </Button>
        </form>

        <p className="auth__foot">
          Already registered?{' '}
          <button type="button" onClick={onSwitch}>
            Sign in
          </button>
        </p>
      </div>
    </div>
  )
}
