import { useState } from 'react'
import { AppBar } from '../components/chrome.jsx'
import {
  Button,
  Field,
  Icon,
  PasswordField,
  Sheet,
  Switch,
  Tile,
} from '../components/ui.jsx'
import { useNav } from '../lib/nav.jsx'
import { useStore } from '../lib/store.jsx'

/**
 * Settings & account management — security, notification and app
 * preferences, password change, payment methods and account
 * deletion.
 */
export default function Settings() {
  const {
    user,
    settings,
    toggleSetting,
    changePassword,
    startMfaSetup,
    enableMfa,
    disableMfa,
    exportData,
    deleteAccount,
    cards,
    removeCard,
    makePrimaryCard,
    toast,
  } = useStore()
  const { back, push } = useNav()

  const [pwOpen, setPwOpen] = useState(false)
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' })
  const [pwErrors, setPwErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [mfaOpen, setMfaOpen] = useState(false)
  const [mfaSetup, setMfaSetup] = useState(null)
  const [mfaCode, setMfaCode] = useState('')
  const [mfaPassword, setMfaPassword] = useState('')
  const [mfaError, setMfaError] = useState('')
  const [mfaBusy, setMfaBusy] = useState(false)

  const toggles = [
    {
      title: 'Notifications',
      rows: [
        { key: 'push', label: 'Push notifications', sub: 'Policy, claim and payment alerts' },
        { key: 'email', label: 'Email updates', sub: 'Receipts and monthly statements' },
        { key: 'sms', label: 'SMS reminders', sub: 'Renewal and due-date reminders' },
        { key: 'marketing', label: 'Marketing offers', sub: 'New plans and promotions' },
      ],
    },
    {
      title: 'Security',
      rows: [
        { key: 'biometric', label: 'Biometric unlock', sub: 'Face ID / fingerprint to open' },
        { key: 'autoRenew', label: 'Auto-renewal', sub: 'Renew policies automatically' },
      ],
    },
  ]

  async function savePassword() {
    const next = {}
    if (!pw.current) next.current = 'Enter your current password'
    if (pw.next.length < 8) next.next = 'At least 8 characters'
    if (pw.confirm !== pw.next) next.confirm = 'Passwords do not match'
    setPwErrors(next)
    if (Object.keys(next).length) return

    setBusy(true)
    const res = await changePassword(pw.current, pw.next)
    setBusy(false)
    if (!res.ok) {
      setPwErrors({ current: res.error })
      toast(res.error, 'error')
      return
    }
    setPw({ current: '', next: '', confirm: '' })
    setPwOpen(false)
    toast('Password changed successfully')
  }

  async function openMfa() {
    setMfaError('')
    setMfaCode('')
    setMfaPassword('')
    if (user?.mfaEnabled) {
      setMfaSetup(null)
      setMfaOpen(true)
      return
    }
    setMfaBusy(true)
    const res = await startMfaSetup()
    setMfaBusy(false)
    if (!res.ok) {
      toast(res.error || 'Could not start MFA setup', 'error')
      return
    }
    setMfaSetup(res)
    setMfaOpen(true)
  }

  async function confirmMfa() {
    setMfaError('')
    if (!/^\d{6}$/.test(mfaCode.trim())) {
      setMfaError('Enter the 6-digit code from your authenticator app')
      return
    }
    setMfaBusy(true)
    if (user?.mfaEnabled) {
      if (!mfaPassword) {
        setMfaBusy(false)
        setMfaError('Enter your password to disable MFA')
        return
      }
      const res = await disableMfa(mfaPassword, mfaCode)
      setMfaBusy(false)
      if (!res.ok) {
        setMfaError(res.error)
        return
      }
      setMfaOpen(false)
      toast('Two-factor authentication disabled', 'info')
      return
    }
    const res = await enableMfa(mfaCode)
    setMfaBusy(false)
    if (!res.ok) {
      setMfaError(res.error)
      return
    }
    setMfaOpen(false)
    toast('Two-factor authentication enabled')
  }

  return (
    <div className="screen screen--pushed">
      <AppBar title="Settings" back onBack={back} />

      <div className="screen__inner">
        {/* ---------- Quick links ---------- */}
        <div className="stack gap-10 mt-8">
          <button
            type="button"
            className="select-row"
            style={{ marginTop: 0 }}
            onClick={() => push('editProfile')}
          >
            <Tile icon="user" tone="blue" />
            <span className="grow" style={{ textAlign: 'left' }}>
              <span className="select-row__value" style={{ marginTop: 0 }}>
                Edit profile
              </span>
              <span className="select-row__label" style={{ marginTop: 3 }}>
                Name, contact details, address
              </span>
            </span>
            <Icon name="chevron-right" size={18} strokeWidth={2.4} />
          </button>

          <button
            type="button"
            className="select-row"
            style={{ marginTop: 0 }}
            onClick={() => setPwOpen(true)}
          >
            <Tile icon="key" tone="violet" />
            <span className="grow" style={{ textAlign: 'left' }}>
              <span className="select-row__value" style={{ marginTop: 0 }}>
                Change password
              </span>
              <span className="select-row__label" style={{ marginTop: 3 }}>
                Last changed 3 months ago
              </span>
            </span>
            <Icon name="chevron-right" size={18} strokeWidth={2.4} />
          </button>

          <button
            type="button"
            className="select-row"
            style={{ marginTop: 0 }}
            onClick={openMfa}
            disabled={mfaBusy}
          >
            <Tile icon="shield-check" tone="blue" />
            <span className="grow" style={{ textAlign: 'left' }}>
              <span className="select-row__value" style={{ marginTop: 0 }}>
                Two-factor authentication
              </span>
              <span className="select-row__label" style={{ marginTop: 3 }}>
                {user?.mfaEnabled ? 'Enabled · authenticator app' : 'Off · add a second step'}
              </span>
            </span>
            <Icon name="chevron-right" size={18} strokeWidth={2.4} />
          </button>

          <button
            type="button"
            className="select-row"
            style={{ marginTop: 0 }}
            onClick={() => push('payments')}
          >
            <Tile icon="card" tone="mint" />
            <span className="grow" style={{ textAlign: 'left' }}>
              <span className="select-row__value" style={{ marginTop: 0 }}>
                Payment methods
              </span>
              <span className="select-row__label" style={{ marginTop: 3 }}>
                {cards.length} card{cards.length === 1 ? '' : 's'} saved
              </span>
            </span>
            <Icon name="chevron-right" size={18} strokeWidth={2.4} />
          </button>
        </div>

        {/* ---------- Toggle groups ---------- */}
        {toggles.map((group) => (
          <section key={group.title} className="mt-24">
            <h2 className="block-title">{group.title}</h2>
            <div className="menu mt-12">
              {group.rows.map((row, i) => (
                <div
                  key={row.key}
                  className={`menu__row${i > 0 ? ' menu__row--divided' : ''}`}
                >
                  <span className="grow" style={{ textAlign: 'left' }}>
                    <span className="menu__label">{row.label}</span>
                    <span className="menu__sub">{row.sub}</span>
                  </span>
                  <Switch
                    on={!!settings[row.key]}
                    label={row.label}
                    onChange={async () => {
                      const res = await toggleSetting(row.key)
                      toast(
                        res.ok
                          ? `${row.label} ${settings[row.key] ? 'disabled' : 'enabled'}`
                          : res.error || 'Could not save that setting',
                        res.ok ? 'info' : 'error',
                      )
                    }}
                  />
                </div>
              ))}
            </div>
          </section>
        ))}

        {/* ---------- Saved cards ---------- */}
        <section className="mt-24">
          <div className="row between">
            <h2 className="block-title" style={{ margin: 0 }}>
              Saved cards
            </h2>
            <button type="button" className="linklike" onClick={() => push('payments')}>
              Manage
            </button>
          </div>
          <div className="stack gap-10 mt-12">
            {cards.map((c) => (
              <div key={c.id} className="select-row" style={{ marginTop: 0 }}>
                <span className="select-row__ph" style={{ color: 'var(--blue)' }}>
                  <Icon name="card" size={19} strokeWidth={2.1} />
                </span>
                <span className="grow" style={{ textAlign: 'left' }}>
                  <span className="select-row__value" style={{ marginTop: 0 }}>
                    {c.brand} •••• {c.last4}
                  </span>
                  <span className="select-row__label" style={{ marginTop: 3 }}>
                    Expires {c.exp}
                    {c.primary ? ' · Primary' : ''}
                  </span>
                </span>
                {!c.primary && (
                  <button
                    type="button"
                    className="linklike"
                    onClick={async () => {
                      const res = await makePrimaryCard(c.id)
                      toast(
                        res.ok ? `${c.brand} set as primary` : res.error,
                        res.ok ? 'success' : 'error',
                      )
                    }}
                  >
                    Set primary
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn icon-btn--tint icon-btn--sm"
                  aria-label={`Remove ${c.brand} ${c.last4}`}
                  onClick={async () => {
                    const res = await removeCard(c.id)
                    toast(res.ok ? 'Card removed' : res.error, res.ok ? 'info' : 'error')
                  }}
                >
                  <Icon name="trash" size={15} strokeWidth={2.2} />
                </button>
              </div>
            ))}
            {cards.length === 0 && (
              <div className="card card--tint center" style={{ padding: 22 }}>
                <div className="empty__text" style={{ margin: '0 auto' }}>
                  No saved cards — add one at checkout.
                </div>
              </div>
            )}
          </div>
        </section>

        {/* ---------- Danger zone ---------- */}
        <section className="mt-24">
          <h2 className="block-title">Account</h2>
          <div className="menu mt-12">
            <button
              type="button"
              className="menu__row"
              onClick={async () => {
                const res = await exportData()
                toast(
                  res.ok ? 'Your data export has downloaded' : res.error,
                  res.ok ? 'success' : 'error',
                )
              }}
            >
              <Tile icon="download" tone="blue" />
              <span className="grow" style={{ textAlign: 'left' }}>
                <span className="menu__label">Export my data</span>
                <span className="menu__sub">Download a copy of everything</span>
              </span>
              <Icon name="chevron-right" size={17} strokeWidth={2.4} />
            </button>
            <button
              type="button"
              className="menu__row menu__row--divided"
              onClick={() => setDeleteOpen(true)}
            >
              <Tile icon="trash" tone="red" />
              <span className="grow" style={{ textAlign: 'left' }}>
                <span className="menu__label" style={{ color: 'var(--red)' }}>
                  Delete account
                </span>
                <span className="menu__sub">Permanently remove your data</span>
              </span>
              <Icon name="chevron-right" size={17} strokeWidth={2.4} />
            </button>
          </div>
        </section>

        <p className="profile-foot">Venox Insurance · v1.0.0</p>
      </div>

      {/* ---------- Change password sheet ---------- */}
      <Sheet open={pwOpen} onClose={() => !busy && setPwOpen(false)}>
        <div className="fade-in">
          <div className="sheet-grab" />
          <h2 className="block-title" style={{ margin: '10px 0 16px' }}>
            Change password
          </h2>

          <div className="stack gap-16">
            <PasswordField
              label="Current password"
              placeholder="••••••••"
              value={pw.current}
              error={pwErrors.current}
              onChange={(e) => {
                setPw((p) => ({ ...p, current: e.target.value }))
                if (pwErrors.current)
                  setPwErrors((s) => ({ ...s, current: undefined }))
              }}
            />
            <PasswordField
              label="New password"
              placeholder="At least 8 characters"
              value={pw.next}
              error={pwErrors.next}
              onChange={(e) => {
                setPw((p) => ({ ...p, next: e.target.value }))
                if (pwErrors.next) setPwErrors((s) => ({ ...s, next: undefined }))
              }}
            />
            <PasswordField
              label="Confirm new password"
              placeholder="Repeat your new password"
              value={pw.confirm}
              error={pwErrors.confirm}
              onChange={(e) => {
                setPw((p) => ({ ...p, confirm: e.target.value }))
                if (pwErrors.confirm)
                  setPwErrors((s) => ({ ...s, confirm: undefined }))
              }}
            />
          </div>

          <Button block size="lg" className="mt-20" loading={busy} onClick={savePassword}>
            Update password
          </Button>
          <Button
            variant="ghost"
            block
            className="mt-8"
            disabled={busy}
            onClick={() => setPwOpen(false)}
          >
            Cancel
          </Button>
        </div>
      </Sheet>

      {/* ---------- Two-factor authentication sheet ---------- */}
      <Sheet open={mfaOpen} onClose={() => !mfaBusy && setMfaOpen(false)}>
        <div className="fade-in">
          <div className="sheet-grab" />
          <h2 className="block-title" style={{ margin: '10px 0 8px' }}>
            {user?.mfaEnabled ? 'Disable two-factor authentication' : 'Set up two-factor authentication'}
          </h2>

          {!user?.mfaEnabled && (
            <>
              <p className="dialog__text" style={{ marginTop: 0 }}>
                Scan this code with Google Authenticator, 1Password, Authy or any TOTP app,
                then enter the 6-digit code it shows.
              </p>
              {mfaSetup?.qrDataUrl && (
                <div style={{ display: 'flex', justifyContent: 'center', margin: '14px 0' }}>
                  <img
                    src={mfaSetup.qrDataUrl}
                    alt="MFA QR code"
                    width={220}
                    height={220}
                    style={{ borderRadius: 16, background: '#fff', padding: 8 }}
                  />
                </div>
              )}
              {mfaSetup?.secret && (
                <div className="card card--tint" style={{ padding: 14, marginBottom: 14 }}>
                  <span className="select-row__label">Manual setup key</span>
                  <div
                    style={{
                      fontFamily: 'monospace',
                      fontSize: 15,
                      fontWeight: 700,
                      wordBreak: 'break-all',
                      marginTop: 4,
                    }}
                  >
                    {mfaSetup.secret}
                  </div>
                </div>
              )}
            </>
          )}

          {user?.mfaEnabled && (
            <p className="dialog__text" style={{ marginTop: 0 }}>
              Confirm your password and a current authenticator code to turn off the
              second step.
            </p>
          )}

          <div className="stack gap-14">
            {user?.mfaEnabled && (
              <PasswordField
                label="Password"
                placeholder="••••••••"
                autoComplete="current-password"
                value={mfaPassword}
                onChange={(e) => setMfaPassword(e.target.value)}
              />
            )}
            <Field label="Authentication code" icon="key" error={mfaError}>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="123456"
                value={mfaCode}
                onChange={(e) => {
                  setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                  if (mfaError) setMfaError('')
                }}
              />
            </Field>
          </div>

          <Button block size="lg" className="mt-20" loading={mfaBusy} onClick={confirmMfa}>
            {user?.mfaEnabled ? 'Disable MFA' : 'Enable MFA'}
          </Button>
          <Button
            variant="ghost"
            block
            className="mt-8"
            disabled={mfaBusy}
            onClick={() => setMfaOpen(false)}
          >
            Cancel
          </Button>
        </div>
      </Sheet>

      {/* ---------- Delete account confirm ---------- */}
      <Sheet open={deleteOpen} center onClose={() => setDeleteOpen(false)}>
        <div className="fade-in">
          <span className="dialog__icon dialog__icon--danger">
            <Icon name="trash" size={30} strokeWidth={2.1} />
          </span>
          <h2 className="dialog__title">Delete your account?</h2>
          <p className="dialog__text">
            This permanently erases your profile, policies and claim history. Active
            policies must be cancelled first.
          </p>
          <Button
            variant="danger-solid"
            block
            size="lg"
            className="mt-20"
            onClick={async () => {
              setDeleteOpen(false)
              const res = await deleteAccount()
              if (res.ok) return
              toast(res.error || 'Could not delete your account', 'error')
            }}
          >
            Delete account
          </Button>
          <Button
            variant="ghost"
            block
            className="mt-8"
            onClick={() => setDeleteOpen(false)}
          >
            Keep my account
          </Button>
        </div>
      </Sheet>
    </div>
  )
}
