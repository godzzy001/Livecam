import { useMemo, useState } from 'react'
import {
  Avatar,
  Button,
  Icon,
  Sheet,
  Tile,
  cx,
} from '../components/ui.jsx'
import { useNav } from '../lib/nav.jsx'
import { useStore } from '../lib/store.jsx'

/**
 * Profile tab — identity header, quick stats, menu groups for
 * account management, and sign out.
 */
export default function Profile() {
  const {
    user,
    policies,
    claims,
    transactions,
    settings,
    logout,
    resetDemo,
    toast,
  } = useStore()
  const { push, goTab } = useNav()

  const [confirmOut, setConfirmOut] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)

  const activeCount = useMemo(
    () => policies.filter((p) => p.status === 'active').length,
    [policies],
  )
  const paidTotal = useMemo(
    () =>
      transactions
        .filter((t) => t.status === 'Paid')
        .reduce((s, t) => s + t.amount, 0),
    [transactions],
  )

  const groups = [
    {
      title: 'Account',
      items: [
        { icon: 'user', tone: 'blue', label: 'Edit profile', sub: 'Name, contact details', go: 'editProfile' },
        { icon: 'shield-check', tone: 'mint', label: 'Security & privacy', sub: 'Password, biometric lock', go: 'settings' },
        { icon: 'card', tone: 'violet', label: 'Payment methods', sub: 'Cards & billing', go: 'payments' },
      ],
    },
    {
      title: 'Insurance',
      items: [
        { icon: 'file-text', tone: 'blue', label: 'My policies', sub: `${activeCount} active`, action: () => goTab('policies') },
        { icon: 'clipboard', tone: 'coral', label: 'My claims', sub: `${claims.length} filed`, action: () => goTab('claims') },
        { icon: 'receipt', tone: 'mint', label: 'Payment history', sub: `$${paidTotal.toLocaleString()} paid`, go: 'payments' },
        { icon: 'bell', tone: 'amber', label: 'Notifications', sub: 'Reminders & alerts', go: 'notifications' },
      ],
    },
    {
      title: 'Support',
      items: [
        { icon: 'life-buoy', tone: 'violet', label: 'Help center', sub: 'FAQ & live chat', go: 'support' },
        { icon: 'star', tone: 'amber', label: 'Rate Venox', sub: 'Tell us what you think', action: () => toast('Thanks for the love! ⭐️', 'success') },
        { icon: 'info', tone: 'ink', label: 'About Venox', sub: 'Version 1.0.0', action: () => toast('Venox Insurance · v1.0.0', 'info') },
      ],
    },
  ]

  return (
    <div className="screen has-nav">
      <div className="screen__inner">
        {/* ---------- Identity header ---------- */}
        <header className="profile-hero">
          <div className="profile-hero__glow" />
          <div className="profile-hero__inner">
            <div className="profile-hero__avatar">
              <Avatar src={user?.avatar} name={user?.name || 'Venox'} size={78} />
              <span className="profile-hero__verified">
                <Icon name="check" size={12} strokeWidth={3.4} />
              </span>
            </div>
            <h1 className="profile-hero__name">{user?.name}</h1>
            <p className="profile-hero__email">{user?.email}</p>
            <div className="profile-hero__badges">
              <span className="badge badge--active" style={{ background: 'rgba(255,255,255,.22)', color: '#fff' }}>
                <Icon name="badge-check" size={12} strokeWidth={2.6} />
                {user?.kyc || 'Verified'}
              </span>
              <span className="badge" style={{ background: 'rgba(255,255,255,.16)', color: '#fff' }}>
                Member since {user?.memberSince}
              </span>
            </div>

            <button
              type="button"
              className="profile-hero__edit"
              onClick={() => push('editProfile')}
            >
              <Icon name="edit" size={14} strokeWidth={2.4} />
              Edit profile
            </button>
          </div>
        </header>

        {/* ---------- Stats ---------- */}
        <div className="stat-row mt-20">
          <button type="button" className="stat" onClick={() => goTab('policies')}>
            <span className="stat__v">{activeCount}</span>
            <span className="stat__k">Active policies</span>
          </button>
          <button type="button" className="stat" onClick={() => goTab('claims')}>
            <span className="stat__v">{claims.length}</span>
            <span className="stat__k">Claims filed</span>
          </button>
          <button type="button" className="stat" onClick={() => push('payments')}>
            <span className="stat__v">${paidTotal.toLocaleString()}</span>
            <span className="stat__k">Total paid</span>
          </button>
        </div>

        {/* ---------- Menu groups ---------- */}
        {groups.map((g) => (
          <section key={g.title} className="mt-24">
            <h2 className="block-title">{g.title}</h2>
            <div className="menu mt-12">
              {g.items.map((item, i) => (
                <button
                  key={item.label}
                  type="button"
                  className={cx('menu__row', i > 0 && 'menu__row--divided')}
                  onClick={() =>
                    item.action ? item.action() : push(item.go)
                  }
                >
                  <Tile icon={item.icon} tone={item.tone} />
                  <span className="grow" style={{ textAlign: 'left' }}>
                    <span className="menu__label">{item.label}</span>
                    <span className="menu__sub">{item.sub}</span>
                  </span>
                  <Icon name="chevron-right" size={17} strokeWidth={2.4} />
                </button>
              ))}
            </div>
          </section>
        ))}

        {/* ---------- Session ---------- */}
        <div className="stack gap-12 mt-24">
          {user?.isDemo && (
            <Button
              variant="outline"
              block
              size="lg"
              icon="refresh"
              onClick={() => setConfirmReset(true)}
            >
              Reset demo data
            </Button>
          )}
          <Button
            variant="danger"
            block
            size="lg"
            icon="logout"
            onClick={() => setConfirmOut(true)}
          >
            Log out
          </Button>
        </div>

        <p className="profile-foot">
          Venox Insurance · v1.0.0
          <br />
          Licensed & regulated · Made with care
        </p>
      </div>

      {/* ---------- Log out confirm ---------- */}
      <Sheet open={confirmOut} center onClose={() => setConfirmOut(false)}>
        <div className="fade-in">
          <span className="dialog__icon dialog__icon--danger">
            <Icon name="logout" size={30} strokeWidth={2.1} />
          </span>
          <h2 className="dialog__title">Log out?</h2>
          <p className="dialog__text">
            You’ll need to sign in again to access your policies and claims. Your data
            stays safe on this device.
          </p>
          <Button
            variant="danger-solid"
            block
            size="lg"
            className="mt-20"
            onClick={async () => {
              setConfirmOut(false)
              await logout()
              toast('You have been logged out')
            }}
          >
            Yes, log out
          </Button>
          <Button variant="ghost" block className="mt-8" onClick={() => setConfirmOut(false)}>
            Stay signed in
          </Button>
        </div>
      </Sheet>

      {/* ---------- Reset confirm ---------- */}
      <Sheet open={confirmReset} center onClose={() => setConfirmReset(false)}>
        <div className="fade-in">
          <span className="dialog__icon">
            <Icon name="refresh" size={30} strokeWidth={2.1} />
          </span>
          <h2 className="dialog__title">Reset demo data?</h2>
          <p className="dialog__text">
            This restores the original policies, claims, transactions and notifications.
          </p>
          <Button
            block
            size="lg"
            className="mt-20"
            onClick={async () => {
              setConfirmReset(false)
              const res = await resetDemo()
              if (!res.ok) {
                toast(res.error || 'Could not reset the demo data', 'error')
                return
              }
              toast('Demo data restored — please sign in again')
              goTab('home')
            }}
          >
            Reset everything
          </Button>
          <Button variant="ghost" block className="mt-8" onClick={() => setConfirmReset(false)}>
            Cancel
          </Button>
        </div>
      </Sheet>
    </div>
  )
}
