import { useMemo, useState } from 'react'
import {
  Button,
  Chip,
  EmptyState,
  Icon,
  Skeleton,
  Stars,
  Tile,
  useLoading,
} from '../components/ui.jsx'
import { useNav } from '../lib/nav.jsx'
import { PLANS } from '../lib/seed.js'
import { useStore } from '../lib/store.jsx'

/**
 * Plans tab — browse and search every insurance plan Venox offers.
 */
export default function Plans() {
  const { push } = useNav()
  const { policies } = useStore()
  const loading = useLoading(600, 'plans')

  const [query, setQuery] = useState('')
  const [cat, setCat] = useState('all')

  const owned = useMemo(
    () => new Set(policies.filter((p) => p.status === 'active').map((p) => p.planId)),
    [policies],
  )

  const chips = useMemo(
    () => [
      { id: 'all', label: 'All plans' },
      ...PLANS.map((p) => ({ id: p.id, label: p.short })),
    ],
    [],
  )

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return PLANS.filter((p) => {
      const matchesCat = cat === 'all' || p.id === cat
      const matchesQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.tagline.toLowerCase().includes(q) ||
        p.about.toLowerCase().includes(q)
      return matchesCat && matchesQuery
    })
  }, [query, cat])

  return (
    <div className="screen has-nav">
      <div className="screen__inner">
        <div className="page-head">
          <div className="page-head__row">
            <div>
              <h1 className="screen-title">Insurance Plans</h1>
              <p className="screen-sub">Cover built around the way you live.</p>
            </div>
            <span className="tile tile--violet">
              <Icon name="umbrella" size={22} strokeWidth={2.1} />
            </span>
          </div>
        </div>

        <div className="search mt-16">
          <Icon name="search" size={19} strokeWidth={2.2} />
          <input
            type="search"
            placeholder="Search plans, cover types…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search plans"
          />
          {query && (
            <button
              type="button"
              className="field__eye"
              onClick={() => setQuery('')}
              aria-label="Clear search"
            >
              <Icon name="x" size={17} />
            </button>
          )}
        </div>

        <div className="chip-row mt-16">
          {chips.map((c) => (
            <Chip key={c.id} active={cat === c.id} onClick={() => setCat(c.id)}>
              {c.label}
            </Chip>
          ))}
        </div>

        {loading ? (
          <div className="plan-grid mt-16">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="plan-card" aria-hidden="true">
                <div className="row between">
                  <Skeleton w={46} h={46} r={15} />
                  <Skeleton w={44} h={16} r={8} />
                </div>
                <Skeleton w="80%" h={16} className="mt-16" />
                <Skeleton w="55%" h={12} className="mt-8" />
                <Skeleton w="100%" h={1} className="mt-16" />
                <Skeleton w="70%" h={15} className="mt-14" />
              </div>
            ))}
          </div>
        ) : list.length === 0 ? (
          <EmptyState
            icon="search"
            title="No plans found"
            text={`Nothing matches “${query}”. Try another keyword or reset the filters.`}
            action={
              <Button
                variant="tint"
                onClick={() => {
                  setQuery('')
                  setCat('all')
                }}
              >
                Reset filters
              </Button>
            }
          />
        ) : (
          <div className="plan-grid mt-16">
            {list.map((p) => (
              <button
                key={p.id}
                type="button"
                className="plan-card"
                onClick={() => push('planDetail', { id: p.id })}
              >
                <div className="row between">
                  <Tile icon={p.icon} tone={p.tone} />
                  <Stars value={p.rating} />
                </div>
                <div className="plan-card__name">{p.name}</div>
                <div className="plan-card__tag">{p.tagline}</div>
                <div className="plan-card__cover">
                  Cover to ${p.coverage.toLocaleString()}
                </div>
                <div className="plan-card__foot">
                  <span className="plan-card__price">
                    ${p.price}
                    <small>/yr</small>
                  </span>
                  {owned.has(p.id) ? (
                    <span className="badge badge--active">Owned</span>
                  ) : (
                    <span className="plan-card__go">
                      <Icon name="arrow-right" size={16} strokeWidth={2.6} />
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
