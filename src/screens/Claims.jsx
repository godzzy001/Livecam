import { useMemo, useState } from 'react'
import {
  Badge,
  Button,
  Chip,
  EmptyState,
  Icon,
  Skeleton,
  statusTone,
  useLoading,
} from '../components/ui.jsx'
import { useNav } from '../lib/nav.jsx'
import { useStore } from '../lib/store.jsx'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'In progress' },
  { id: 'Paid', label: 'Settled' },
]

/** Vertical progress rail used on the list rows */
function MiniTimeline({ timeline = [] }) {
  const done = timeline.filter((s) => s.done).length
  const pct = timeline.length ? (done / timeline.length) * 100 : 0
  return (
    <div className="mini-tl" aria-hidden="true">
      <div className="mini-tl__track">
        <div className="mini-tl__fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="mini-tl__label">
        {done}/{timeline.length} steps
      </span>
    </div>
  )
}

/**
 * Claims tab — every claim with its status, timeline progress and
 * quick actions. Includes filter chips, loading skeletons and an
 * empty state.
 */
export default function Claims() {
  const { claims } = useStore()
  const { push, goTab } = useNav()
  const loading = useLoading(700, 'claims')
  const [filter, setFilter] = useState('all')

  const list = useMemo(() => {
    if (filter === 'all') return claims
    if (filter === 'open') return claims.filter((c) => c.status !== 'Paid')
    return claims.filter((c) => c.status === filter)
  }, [claims, filter])

  const openCount = claims.filter((c) => c.status !== 'Paid').length
  const paidTotal = claims
    .filter((c) => c.status === 'Paid')
    .reduce((s, c) => s + c.amount, 0)

  return (
    <div className="screen has-nav">
      <div className="screen__inner">
        <div className="page-head">
          <div className="page-head__row">
            <div>
              <h1 className="screen-title">My Claims</h1>
              <p className="screen-sub">Track every claim from filing to payout.</p>
            </div>
            <span className="tile tile--blue">
              <Icon name="clipboard" size={22} strokeWidth={2.1} />
            </span>
          </div>
        </div>

        {/* ---------- Summary strip ---------- */}
        <div className="stat-row mt-16">
          <div className="stat">
            <span className="stat__v">{openCount}</span>
            <span className="stat__k">In progress</span>
          </div>
          <div className="stat">
            <span className="stat__v">{claims.length}</span>
            <span className="stat__k">Total filed</span>
          </div>
          <div className="stat">
            <span className="stat__v">${paidTotal.toLocaleString()}</span>
            <span className="stat__k">Settled</span>
          </div>
        </div>

        {/* ---------- Filters ---------- */}
        <div className="chip-row mt-16">
          {FILTERS.map((f) => (
            <Chip key={f.id} active={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label}
            </Chip>
          ))}
        </div>

        {/* ---------- File a claim CTA ---------- */}
        <button type="button" className="file-cta mt-16" onClick={() => push('claimSubmit')}>
          <span className="file-cta__ico">
            <Icon name="plus" size={20} strokeWidth={2.6} />
          </span>
          <span className="grow" style={{ textAlign: 'left' }}>
            <span className="file-cta__title">File a new claim</span>
            <span className="file-cta__sub">Takes about 3 minutes</span>
          </span>
          <Icon name="chevron-right" size={18} strokeWidth={2.4} />
        </button>

        {/* ---------- List ---------- */}
        {loading ? (
          <div className="mt-20">
            {[0, 1].map((i) => (
              <div key={i} className="claim-card" aria-hidden="true">
                <div className="row gap-12">
                  <Skeleton w={44} h={44} r={14} />
                  <div className="grow">
                    <Skeleton w="55%" h={14} />
                    <Skeleton w="35%" h={11} className="mt-8" />
                  </div>
                  <Skeleton w={74} h={24} r={999} />
                </div>
                <Skeleton w="88%" h={13} className="mt-16" />
                <Skeleton w="100%" h={7} r={999} className="mt-16" />
              </div>
            ))}
          </div>
        ) : list.length === 0 ? (
          <EmptyState
            icon="clipboard"
            title={filter === 'all' ? 'No claims yet' : 'Nothing here'}
            text={
              filter === 'all'
                ? 'When something goes wrong, file a claim and follow every step in real time.'
                : 'No claims match this filter right now.'
            }
            action={
              filter === 'all' ? (
                <Button onClick={() => push('claimSubmit')}>File a claim</Button>
              ) : (
                <Button variant="tint" onClick={() => setFilter('all')}>
                  Show all claims
                </Button>
              )
            }
          />
        ) : (
          <div className="mt-16">
            {list.map((c) => (
              <button
                key={c.id}
                type="button"
                className="claim-card"
                onClick={() => push('claimDetail', { id: c.id })}
              >
                <div className="row gap-12">
                  <span className={`claim-card__ico tone-${c.status === 'Paid' ? 'mint' : 'blue'}`}>
                    <Icon name="file-check" size={20} strokeWidth={2.1} />
                  </span>
                  <span className="grow" style={{ textAlign: 'left' }}>
                    <span className="claim-card__title">{c.title}</span>
                    <span className="claim-card__id">
                      {c.id} · {c.date}
                    </span>
                  </span>
                  <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                </div>

                <div className="claim-card__row">
                  <span className="claim-card__type">{c.type} claim</span>
                  <span className="claim-card__amount">${c.amount.toLocaleString()}</span>
                </div>

                <MiniTimeline timeline={c.timeline} />

                <span className="claim-card__more">
                  View progress
                  <Icon name="chevron-right" size={14} strokeWidth={2.6} />
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
