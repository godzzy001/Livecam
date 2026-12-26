import { useNav, TABS } from '../lib/nav.jsx'
import { useStore } from '../lib/store.jsx'
import { Icon, cx } from './ui.jsx'

/* ------------------------------------------------------------
   Top app bar — back / title / trailing action
   ------------------------------------------------------------ */
export function AppBar({ title, onBack, back = false, action, className }) {
  const { back: pop, stack, goTab } = useNav()
  const handleBack = onBack || (() => (stack.length ? pop() : goTab('home')))

  return (
    <header className={cx('appbar', className)}>
      {back ? (
        <button type="button" className="icon-btn" onClick={handleBack} aria-label="Go back">
          <Icon name="arrow-left" size={20} strokeWidth={2.2} />
        </button>
      ) : (
        <span className="appbar__side" />
      )}
      <h1 className="appbar__title">{title}</h1>
      <span className="appbar__side">{action}</span>
    </header>
  )
}

/* ------------------------------------------------------------
   Bottom navigation (5 sections)
   ------------------------------------------------------------ */
const NAV_ITEMS = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'plans', label: 'Plans', icon: 'clipboard' },
  { id: 'policies', label: 'Policies', icon: 'file-text' },
  { id: 'claims', label: 'Claims', img: '/img/claims-icon.png' },
  { id: 'profile', label: 'Profile', icon: 'user' },
]

export function BottomNav() {
  const { tab, goTab } = useNav()
  const { claims } = useStore()
  const openClaims = claims.filter((c) => c.status !== 'Paid').length

  return (
    <nav className="bottom-nav" aria-label="Primary">
      {NAV_ITEMS.map((item) => {
        const active = tab === item.id
        return (
          <button
            key={item.id}
            type="button"
            className={cx('nav-item', active && 'active')}
            onClick={() => goTab(item.id)}
            aria-current={active ? 'page' : undefined}
          >
            {item.img ? (
              <span
                className="nav-item__img"
                style={{ '--nav-icon': `url(${item.img})` }}
                aria-hidden="true"
              />
            ) : (
              <Icon name={item.icon} size={23} strokeWidth={active ? 2.3 : 2} />
            )}
            <span>{item.label}</span>
            {item.id === 'claims' && openClaims > 0 && (
              <span className="nav-item__badge">{openClaims}</span>
            )}
          </button>
        )
      })}
    </nav>
  )
}

/* ------------------------------------------------------------
   Toast host
   ------------------------------------------------------------ */
export function ToastHost({ nonav = false }) {
  const { toasts, dismissToast } = useStore()
  if (!toasts.length) return null
  return (
    <div className={cx('toast-host', nonav && 'toast-host--nonav')}>
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          className={cx('toast', t.type && t.type !== 'success' && `toast--${t.type}`)}
          onClick={() => dismissToast(t.id)}
        >
          <Icon
            name={t.type === 'error' ? 'alert' : t.type === 'info' ? 'info' : 'check-circle'}
            size={17}
            strokeWidth={2.3}
          />
          {t.message}
        </button>
      ))}
    </div>
  )
}

export { TABS }
