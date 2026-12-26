import { useMemo, useState } from 'react'
import {
  Avatar,
  Button,
  Chip,
  Icon,
  IconButton,
  SectionHead,
  Sheet,
  Skeleton,
  Tile,
  cx,
  useLoading,
} from '../components/ui.jsx'
import { useNav } from '../lib/nav.jsx'
import { CLAIM_CATEGORIES, PLANS } from '../lib/seed.js'
import { useStore } from '../lib/store.jsx'

/**
 * Home screen — mirrors the reference design:
 * profile header · search · gradient featured policy ·
 * claim-type tiles · plan list.
 */
export default function Home() {
  const { user, policies, notifications, renewPolicy, toast } = useStore()
  const { push, goTab } = useNav()
  const loading = useLoading(750, 'home')

  const [query, setQuery] = useState('')
  const [renewTarget, setRenewTarget] = useState(null)
  const [renewing, setRenewing] = useState(false)

  const activePolicies = useMemo(
    () => policies.filter((p) => p.status === 'active'),
    [policies],
  )

  const featured =
    activePolicies.find((p) => p.planId === 'home') || activePolicies[0] || null

  const q = query.trim().toLowerCase()
  const categories = useMemo(
    () =>
      q
        ? CLAIM_CATEGORIES.filter((c) => c.label.toLowerCase().includes(q))
        : CLAIM_CATEGORIES,
    [q],
  )
  const rows = useMemo(() => {
    const base = PLANS.filter((p) => ['travel', 'medical', 'mmp'].includes(p.id))
    return q ? PLANS.filter((p) => p.name.toLowerCase().includes(q)) : base
  }, [q])

  const unread = notifications.filter((n) => !n.read).length

  async function confirmRenew() {
    if (!renewTarget) return
    setRenewing(true)
    const res = await renewPolicy(renewTarget.id)
    setRenewing(false)
    setRenewTarget(null)
    if (res.ok) {
      if (res.checkoutUrl) {
        window.location.assign(res.checkoutUrl)
        return
      }
      toast(`${renewTarget.name} renewed for 12 months`)
    } else toast(res.error || 'Could not renew policy', 'error')
  }

  return (
    <div className="screen has-nav">
      <div className="screen__inner">
        {/* ---------- Profile header ---------- */}
        <header className="home-top">
          <Avatar src={user?.avatar} name={user?.name || 'Venox'} size={46} ring />
          <div className="grow">
            <div className="home-top__name ellipsis">{user?.name}</div>
            <div className="home-top__sub">
              {user?.kyc === 'Verified'
                ? 'Complete your profile easily'
                : 'Finish verification to claim faster'}
            </div>
          </div>
          <IconButton
            icon="bell"
            label="Notifications"
            dot={unread > 0}
            onClick={() => push('notifications')}
          />
        </header>

        {/* ---------- Search ---------- */}
        <div className="search mt-16">
          <Icon name="search" size={19} strokeWidth={2.2} />
          <input
            type="search"
            placeholder="Search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search plans and claim types"
          />
          <span className="search__sep" />
          <button
            type="button"
            className="search__filter"
            aria-label="Filters"
            onClick={() => goTab('plans')}
          >
            <Icon name="sliders" size={17} strokeWidth={2.2} />
          </button>
        </div>

        {loading ? (
          <HomeSkeleton />
        ) : q && !categories.length && !rows.length ? (
          <div className="empty fade-in" style={{ paddingTop: 60 }}>
            <span className="empty__icon">
              <Icon name="search" size={30} strokeWidth={1.9} />
            </span>
            <span className="empty__title">No results for “{query}”</span>
            <span className="empty__text">
              Try a plan name like “Home”, “Travel” or a claim type such as “Gadget”.
            </span>
            <Button variant="tint" size="md" className="mt-16" onClick={() => setQuery('')}>
              Clear search
            </Button>
          </div>
        ) : (
          <>
            {/* ---------- Featured policy card ---------- */}
            {featured ? (
              <article className="featured mt-20">
                <div className="featured__head">
                  <span className="featured__icon">
                    <Icon name={featured.icon || 'home'} size={24} strokeWidth={2.1} />
                  </span>
                  <div className="grow">
                    <div className="featured__title">{featured.name}</div>
                    <div className="featured__sub">{featured.tier}</div>
                  </div>
                </div>

                <div className="featured__grid">
                  <div className="featured__cell">
                    <span className="featured__label">Policy holder</span>
                    <span className="featured__value">{featured.holder}</span>
                  </div>
                  <div className="featured__cell featured__cell--end">
                    <span className="featured__label">Real Estate</span>
                    <span className="featured__value">{featured.ref}</span>
                  </div>
                </div>

                <div className="featured__rule" />

                <div className="featured__foot">
                  <div className="featured__cell">
                    <span className="featured__label">Third party validity</span>
                    <span className="featured__value">{featured.thirdParty}</span>
                  </div>
                  <Button
                    variant="white"
                    size="md"
                    onClick={() => setRenewTarget(featured)}
                  >
                    Renew Now
                  </Button>
                </div>
              </article>
            ) : (
              <article className="featured featured--promo mt-20">
                <div className="featured__head">
                  <span className="featured__icon">
                    <Icon name="shield-check" size={24} strokeWidth={2.1} />
                  </span>
                  <div className="grow">
                    <div className="featured__title">Protect what matters</div>
                    <div className="featured__sub">No active policy yet</div>
                  </div>
                </div>
                <p className="featured__text">
                  Pick a plan in under two minutes and get instant digital proof of cover.
                </p>
                <Button variant="white" size="md" onClick={() => goTab('plans')}>
                  Explore Plans
                </Button>
              </article>
            )}

            {/* ---------- Claim type tiles ---------- */}
            <SectionHead
              title="Select Claim Type"
              action="See All"
              onAction={() => goTab('claims')}
            />
            <div className="hscroll">
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="claim-tile"
                  onClick={() => push('claimSubmit', { type: c.label })}
                >
                  <Tile icon={c.icon} tone={c.tone} />
                  <span className="claim-tile__label ellipsis">{c.label}</span>
                </button>
              ))}
              {!categories.length && (
                <span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>
                  Nothing matches “{query}”
                </span>
              )}
            </div>

            {/* ---------- Plan list ---------- */}
            <div className="sheet-handle" />
            <SectionHead
              title="Select Claim Type"
              action="See All"
              onAction={() => goTab('plans')}
            />
            <div className="plan-list">
              {rows.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="plan-row"
                  onClick={() => push('planDetail', { id: p.id })}
                >
                  <Tile icon={p.icon} tone={p.tone} />
                  <span className="grow" style={{ textAlign: 'left' }}>
                    <span className="plan-row__title" style={{ display: 'block' }}>
                      {p.name}
                    </span>
                    <span className="plan-row__sub" style={{ display: 'block' }}>
                      {p.tagline} · cover to ${p.coverage.toLocaleString()}
                    </span>
                  </span>
                  <span className="plan-row__price">+${p.price.toFixed(2)}</span>
                  <Icon name="chevron-right" size={17} strokeWidth={2.4} />
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* ---------- Renew confirmation ---------- */}
      <Sheet open={!!renewTarget} onClose={() => !renewing && setRenewTarget(null)}>
        {renewTarget && (
          <div className="fade-in">
            <div className="sheet-grab" />
            <div className="row gap-12 mt-12">
              <Tile icon={renewTarget.icon} tone={renewTarget.tone} size="lg" />
              <div className="grow">
                <div className="row-item__title">{renewTarget.name}</div>
                <div className="row-item__sub">{renewTarget.id}</div>
              </div>
              <BadgeLike>12 months</BadgeLike>
            </div>

            <div className="renew-summary mt-16">
              <div className="row between">
                <span className="muted" style={{ fontSize: 13.5, fontWeight: 600 }}>
                  Premium
                </span>
                <span style={{ fontWeight: 800 }}>
                  ${renewTarget.premium.toFixed(2)}
                </span>
              </div>
              <div className="row between mt-8">
                <span className="muted" style={{ fontSize: 13.5, fontWeight: 600 }}>
                  Payment method
                </span>
                <span style={{ fontWeight: 800 }}>{renewTarget.method}</span>
              </div>
              <div className="divider mt-12" />
              <div className="row between mt-8">
                <span style={{ fontWeight: 800 }}>Total due today</span>
                <span className="renew-total">${renewTarget.premium.toFixed(2)}</span>
              </div>
            </div>

            <Button
              block
              size="lg"
              className="mt-20"
              loading={renewing}
              onClick={confirmRenew}
            >
              Confirm renewal
            </Button>
            <Button
              variant="ghost"
              block
              className="mt-8"
              disabled={renewing}
              onClick={() => setRenewTarget(null)}
            >
              Cancel
            </Button>
          </div>
        )}
      </Sheet>
    </div>
  )
}

function BadgeLike({ children }) {
  return <span className="badge badge--review">{children}</span>
}

/* ---------------- Loading skeleton ---------------- */
function HomeSkeleton() {
  return (
    <div className="fade-in" aria-busy="true" aria-label="Loading home">
      <div className="featured mt-20" style={{ background: 'rgba(62,109,240,.14)' }}>
        <div className="row gap-12">
          <Skeleton w={46} h={46} r={15} />
          <div className="grow">
            <Skeleton w="62%" h={17} />
            <Skeleton w="40%" h={12} className="mt-8" />
          </div>
        </div>
        <Skeleton w="100%" h={1} className="mt-20" />
        <div className="row between mt-16">
          <Skeleton w="38%" h={30} />
          <Skeleton w="34%" h={30} />
        </div>
        <div className="row between mt-16">
          <Skeleton w="44%" h={30} />
          <Skeleton w={110} h={42} r={999} />
        </div>
      </div>

      <Skeleton w="55%" h={19} className="mt-26" />
      <div className="row gap-12 mt-14">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} w={112} h={116} r={18} />
        ))}
      </div>

      <Skeleton w="55%" h={19} className="mt-26" />
      <div className="mt-14">
        {[0, 1, 2].map((i) => (
          <div key={i} className="row gap-12" style={{ marginBottom: 18 }}>
            <Skeleton w={46} h={46} r={15} />
            <div className="grow">
              <Skeleton w="58%" h={15} />
              <Skeleton w="76%" h={12} className="mt-8" />
            </div>
            <Skeleton w={74} h={15} />
          </div>
        ))}
      </div>
    </div>
  )
}
