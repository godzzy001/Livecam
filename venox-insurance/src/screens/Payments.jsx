import { useMemo, useState } from 'react'
import {
  Button,
  Chip,
  EmptyState,
  Icon,
  Sheet,
  Skeleton,
  Tile,
  cx,
  statusTone,
  useLoading,
} from '../components/ui.jsx'
import { useNav } from '../lib/nav.jsx'
import { useStore } from '../lib/store.jsx'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'Paid', label: 'Paid' },
  { id: 'Failed', label: 'Failed' },
  { id: 'Refunded', label: 'Refunded' },
]

/**
 * Payments & transactions — payment history with filters, totals,
 * receipt downloads and a detail sheet per transaction.
 */
export default function Payments() {
  const { transactions, toast } = useStore()
  const { push, back } = useNav()
  const loading = useLoading(650, 'payments')

  const [filter, setFilter] = useState('all')
  const [selected, setSelected] = useState(null)

  const list = useMemo(() => {
    if (filter === 'all') return transactions
    return transactions.filter((t) => t.status === filter)
  }, [transactions, filter])

  const paidTotal = transactions
    .filter((t) => t.status === 'Paid')
    .reduce((s, t) => s + t.amount, 0)
  const refundedTotal = transactions
    .filter((t) => t.status === 'Refunded')
    .reduce((s, t) => s + t.amount, 0)

  return (
    <div className="screen screen--pushed">
      <div className="appbar">
        <button
          type="button"
          className="icon-btn"
          aria-label="Go back"
          onClick={back}
        >
          <Icon name="arrow-left" size={20} strokeWidth={2.2} />
        </button>
        <h1 className="appbar__title">Payments</h1>
        <span className="appbar__side">
          <button
            type="button"
            className="icon-btn"
            aria-label="Download statement"
            onClick={() => toast('Statement downloaded', 'success')}
          >
            <Icon name="download" size={19} strokeWidth={2.1} />
          </button>
        </span>
      </div>

      <div className="screen__inner">
        {/* ---------- Balance summary ---------- */}
        <article className="pay-summary">
          <div className="pay-summary__row">
            <span className="pay-summary__label">Paid this year</span>
            <span className="pay-summary__value">${paidTotal.toLocaleString()}</span>
          </div>
          <div className="pay-summary__grid">
            <div className="pay-summary__cell">
              <span className="pay-summary__cell-k">Transactions</span>
              <span className="pay-summary__cell-v">{transactions.length}</span>
            </div>
            <div className="pay-summary__cell">
              <span className="pay-summary__cell-k">Refunded</span>
              <span className="pay-summary__cell-v">
                ${refundedTotal.toLocaleString()}
              </span>
            </div>
            <div className="pay-summary__cell">
              <span className="pay-summary__cell-k">Next payment</span>
              <span className="pay-summary__cell-v">02 Dec</span>
            </div>
          </div>
        </article>

        {/* ---------- Filters ---------- */}
        <div className="chip-row mt-20">
          {FILTERS.map((f) => (
            <Chip key={f.id} active={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label}
            </Chip>
          ))}
        </div>

        {/* ---------- List ---------- */}
        {loading ? (
          <div className="mt-16">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="row gap-12" style={{ marginBottom: 16 }}>
                <Skeleton w={44} h={44} r={14} />
                <div className="grow">
                  <Skeleton w="65%" h={14} />
                  <Skeleton w="40%" h={11} className="mt-8" />
                </div>
                <Skeleton w={64} h={15} />
              </div>
            ))}
          </div>
        ) : list.length === 0 ? (
          <EmptyState
            icon="receipt"
            title="No transactions"
            text="No payments match this filter yet."
            action={
              <Button variant="tint" onClick={() => setFilter('all')}>
                Show all
              </Button>
            }
          />
        ) : (
          <ul className="txn-list mt-16">
            {list.map((t) => (
              <li key={t.id}>
                <button type="button" className="txn-row" onClick={() => setSelected(t)}>
                  <Tile icon={t.icon} tone={t.tone} />
                  <span className="grow" style={{ textAlign: 'left' }}>
                    <span className="txn-row__title">{t.title}</span>
                    <span className="txn-row__meta">
                      {t.date} · {t.method}
                    </span>
                  </span>
                  <span className="txn-row__end">
                    <span
                      className={cx(
                        'txn-row__amount',
                        t.status === 'Refunded' && 'refunded',
                        t.status === 'Failed' && 'failed',
                      )}
                    >
                      {t.status === 'Refunded' ? '+' : t.status === 'Failed' ? '' : '−'}$
                      {t.amount.toLocaleString()}
                    </span>
                    <span className={`badge badge--${statusTone(t.status)}`}>
                      {t.status}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="reassure mt-20">
          <Tile icon="lock" tone="mint" />
          <div className="grow">
            <div className="row-item__title" style={{ fontSize: 14.5 }}>
              Secure payments
            </div>
            <div className="row-item__sub">
              Every transaction is encrypted. Receipts are emailed automatically.
            </div>
          </div>
        </div>
      </div>

      {/* ---------- Transaction detail sheet ---------- */}
      <Sheet open={!!selected} onClose={() => setSelected(null)}>
        {selected && (
          <div className="fade-in">
            <div className="sheet-grab" />
            <div className="txn-detail">
              <Tile icon={selected.icon} tone={selected.tone} size="lg" />
              <h2 className="dialog__title" style={{ marginTop: 14 }}>
                {selected.status === 'Paid' ? '−' : ''}$
                {selected.amount.toLocaleString()}.00
              </h2>
              <span className={`badge badge--${statusTone(selected.status)} mt-8`}>
                {selected.status}
              </span>
            </div>

            <div className="summary mt-20">
              <div className="row between summary__row">
                <span>Description</span>
                <b style={{ maxWidth: '62%', textAlign: 'right' }}>
                  {selected.title}
                </b>
              </div>
              <div className="row between summary__row">
                <span>Transaction ID</span>
                <b>{selected.id}</b>
              </div>
              <div className="row between summary__row">
                <span>Date</span>
                <b>{selected.date}</b>
              </div>
              <div className="row between summary__row">
                <span>Policy</span>
                <b>{selected.policyId}</b>
              </div>
              <div className="row between summary__row">
                <span>Method</span>
                <b>{selected.method}</b>
              </div>
              <div className="divider" />
              <div className="row between summary__row summary__row--total">
                <span>Amount</span>
                <b>${selected.amount.toFixed(2)}</b>
              </div>
            </div>

            <div className="stack gap-12 mt-20">
              <Button
                block
                size="lg"
                icon="download"
                onClick={() => {
                  toast('Receipt downloaded', 'success')
                  setSelected(null)
                }}
              >
                Download receipt
              </Button>
              <div className="row gap-12">
                <Button
                  variant="tint"
                  block
                  icon="file-text"
                  onClick={() => {
                    setSelected(null)
                    push('policyDetail', { id: selected.policyId })
                  }}
                >
                  View policy
                </Button>
                <Button
                  variant="outline"
                  block
                  icon="message"
                  onClick={() => {
                    setSelected(null)
                    push('support')
                  }}
                >
                  Get help
                </Button>
              </div>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  )
}
