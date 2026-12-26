import { useMemo, useState } from 'react'
import { AppBar } from '../components/chrome.jsx'
import {
  Button,
  Chip,
  EmptyState,
  Icon,
  Sheet,
  Skeleton,
  Tile,
  cx,
  useLoading,
} from '../components/ui.jsx'
import { useNav } from '../lib/nav.jsx'
import { useStore } from '../lib/store.jsx'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'Reminder', label: 'Reminders' },
  { id: 'Claim', label: 'Claims' },
  { id: 'Payment', label: 'Payments' },
]

/**
 * Notifications & reminders — filterable list with unread dots,
 * mark-all-read, per-item read state and a clear-all confirm.
 */
export default function Notifications() {
  const { notifications, markRead, markAllRead, clearNotifications, toast } = useStore()
  const { back } = useNav()
  const loading = useLoading(600, 'notifications')

  const [filter, setFilter] = useState('all')
  const [confirmClear, setConfirmClear] = useState(false)

  const unread = notifications.filter((n) => !n.read).length

  const list = useMemo(() => {
    if (filter === 'all') return notifications
    if (filter === 'unread') return notifications.filter((n) => !n.read)
    return notifications.filter((n) => n.type === filter)
  }, [notifications, filter])

  function open(n) {
    if (!n.read) markRead(n.id)
    if (n.type === 'Claim') toast('Opening claim…', 'info')
    else if (n.type === 'Payment') toast('Opening payment history…', 'info')
    else if (n.type === 'Reminder') toast('Renewal reminder opened', 'info')
  }

  return (
    <div className="screen screen--pushed">
      <AppBar
        title="Notifications"
        back
        onBack={back}
        action={
          unread > 0 ? (
            <button
              type="button"
              className="icon-btn"
              aria-label="Mark all as read"
              onClick={async () => {
                const res = await markAllRead()
                toast(
                  res.ok ? 'All notifications marked as read' : res.error,
                  res.ok ? 'success' : 'error',
                )
              }}
            >
              <Icon name="check" size={19} strokeWidth={2.6} />
            </button>
          ) : (
            <span className="appbar__side" />
          )
        }
      />

      <div className="screen__inner">
        <div className="row between">
          <p className="screen-sub" style={{ marginTop: 0 }}>
            {unread > 0
              ? `You have ${unread} unread notification${unread > 1 ? 's' : ''}`
              : 'You’re all caught up 🎉'}
          </p>
          {notifications.length > 0 && (
            <button
              type="button"
              className="linklike"
              onClick={() => setConfirmClear(true)}
            >
              Clear all
            </button>
          )}
        </div>

        <div className="chip-row mt-12">
          {FILTERS.map((f) => (
            <Chip key={f.id} active={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.id === 'unread' && unread > 0 && (
                <span className="chip__count">{unread}</span>
              )}
              {f.label}
            </Chip>
          ))}
        </div>

        {loading ? (
          <div className="mt-16">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="notif-row" aria-hidden="true">
                <Skeleton w={44} h={44} r={14} />
                <div className="grow">
                  <Skeleton w="70%" h={14} />
                  <Skeleton w="92%" h={12} className="mt-8" />
                </div>
              </div>
            ))}
          </div>
        ) : list.length === 0 ? (
          <EmptyState
            icon="bell"
            title={filter === 'unread' ? 'No unread notifications' : 'Nothing here'}
            text={
              filter === 'unread'
                ? 'Every update has been read — we’ll ping you when something needs attention.'
                : 'Notifications of this type will appear here.'
            }
            action={
              filter !== 'all' && (
                <Button variant="tint" onClick={() => setFilter('all')}>
                  Show all
                </Button>
              )
            }
          />
        ) : (
          <ul className="notif-list mt-8">
            {list.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  className={cx('notif-row', !n.read && 'unread')}
                  onClick={() => open(n)}
                >
                  <Tile icon={n.icon} tone={n.tone} />
                  <span className="grow" style={{ textAlign: 'left' }}>
                    <span className="notif-row__top">
                      <span className="notif-row__title">{n.title}</span>
                      <span className="notif-row__time">{n.time}</span>
                    </span>
                    <span className="notif-row__body">{n.body}</span>
                    <span className="notif-row__type">{n.type}</span>
                  </span>
                  {!n.read && <span className="notif-row__dot" />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* ---------- Clear confirmation ---------- */}
      <Sheet open={confirmClear} center onClose={() => setConfirmClear(false)}>
        <div className="fade-in">
          <span className="dialog__icon">
            <Icon name="bell" size={30} strokeWidth={2.1} />
          </span>
          <h2 className="dialog__title">Clear all notifications?</h2>
          <p className="dialog__text">
            This removes every notification from your list. Policy and claim updates
            will keep you informed going forward.
          </p>
          <Button
            variant="danger-solid"
            block
            size="lg"
            className="mt-20"
            onClick={async () => {
              const res = await clearNotifications()
              setConfirmClear(false)
              toast(
                res.ok ? 'Notifications cleared' : res.error,
                res.ok ? 'success' : 'error',
              )
            }}
          >
            Clear notifications
          </Button>
          <Button
            variant="ghost"
            block
            className="mt-8"
            onClick={() => setConfirmClear(false)}
          >
            Keep them
          </Button>
        </div>
      </Sheet>
    </div>
  )
}
