import { useMemo, useState } from 'react'
import { AppBar } from '../components/chrome.jsx'
import { Button, Icon, Segmented, Stars, Tile } from '../components/ui.jsx'
import { useNav } from '../lib/nav.jsx'
import { PLANS } from '../lib/seed.js'
import { useStore } from '../lib/store.jsx'

/**
 * Plan detail — coverage, exclusions, add-ons and the purchase dock.
 */
export default function PlanDetail({ params }) {
  const { push, goTab } = useNav()
  const { policies, toast } = useStore()
  const plan = PLANS.find((p) => p.id === params?.id) || PLANS[0]

  const [term, setTerm] = useState('Annual')
  const [addons, setAddons] = useState([])

  const owned = policies.some((p) => p.planId === plan.id && p.status === 'active')

  const addonTotal = useMemo(
    () =>
      addons.reduce((sum, id) => {
        const a = plan.addons.find((x) => x.id === id)
        return sum + (a ? a.price : 0)
      }, 0),
    [addons, plan],
  )

  const base = term === 'Monthly' ? plan.monthly : plan.price
  const total = base + addonTotal

  function toggleAddon(id) {
    setAddons((list) =>
      list.includes(id) ? list.filter((x) => x !== id) : [...list, id],
    )
  }

  function startPurchase() {
    if (owned) {
      toast('You already own this plan — see it in Policies', 'info')
      goTab('policies')
      return
    }
    push('checkout', { planId: plan.id, term, addons })
  }

  return (
    <div className="screen screen--pushed">
      <AppBar
        title="Plan Details"
        back
        action={
          <button
            type="button"
            className="icon-btn"
            aria-label="Share plan"
            onClick={() => toast('Plan link copied to clipboard', 'success')}
          >
            <Icon name="external" size={18} strokeWidth={2.2} />
          </button>
        }
      />

      <div className="screen__inner">
        {/* ---------- Hero ---------- */}
        <article className="plan-hero">
          <div className="plan-hero__top">
            <span className="featured__icon">
              <Icon name={plan.icon} size={26} strokeWidth={2.1} />
            </span>
            <span className="badge badge--review" style={{ background: 'rgba(255,255,255,.2)', color: '#fff' }}>
              {plan.popular ? 'Most popular' : plan.tagline}
            </span>
          </div>
          <h1 className="plan-hero__name">{plan.name}</h1>
          <p className="plan-hero__tag">{plan.tagline}</p>

          <div className="plan-hero__meta">
            <span className="row gap-6">
              <Icon name="star" size={15} fill="currentColor" strokeWidth={0} />
              <b>{plan.rating.toFixed(1)}</b>
              <span style={{ opacity: 0.7, fontWeight: 600, fontSize: 12.5 }}>
                ({plan.reviews.toLocaleString()} reviews)
              </span>
            </span>
            <span style={{ opacity: 0.75, fontWeight: 700, fontSize: 12.5 }}>
              Instant digital cover
            </span>
          </div>
        </article>

        {/* ---------- Term picker ---------- */}
        <div className="mt-20">
          <Segmented
            value={term}
            onChange={setTerm}
            options={[
              { value: 'Monthly', label: `Monthly · $${plan.monthly}` },
              { value: 'Annual', label: `Annual · $${plan.price}` },
            ]}
          />
          {term === 'Annual' && (
            <p className="hint-line">
              <Icon name="zap" size={13} strokeWidth={2.6} /> Two months free versus
              paying monthly
            </p>
          )}
        </div>

        {/* ---------- Key figures ---------- */}
        <div className="kv-grid mt-16">
          <div className="kv-card">
            <span className="kv-card__k">Cover limit</span>
            <span className="kv-card__v">${plan.coverage.toLocaleString()}</span>
          </div>
          <div className="kv-card">
            <span className="kv-card__k">Deductible</span>
            <span className="kv-card__v">
              {plan.deductible ? `$${plan.deductible}` : 'None'}
            </span>
          </div>
          <div className="kv-card">
            <span className="kv-card__k">Claim payout</span>
            <span className="kv-card__v">3–5 days</span>
          </div>
        </div>

        {/* ---------- About ---------- */}
        <h2 className="block-title mt-24">About this plan</h2>
        <p className="body-copy">{plan.about}</p>

        {/* ---------- What's covered ---------- */}
        <h2 className="block-title mt-24">What’s covered</h2>
        <ul className="cover-list">
          {plan.covers.map((c) => (
            <li key={c}>
              <span className="cover-list__mark yes">
                <Icon name="check" size={13} strokeWidth={3.2} />
              </span>
              {c}
            </li>
          ))}
        </ul>

        {/* ---------- Exclusions ---------- */}
        <h2 className="block-title mt-24">What’s not covered</h2>
        <ul className="cover-list">
          {plan.excludes.map((c) => (
            <li key={c} className="muted">
              <span className="cover-list__mark no">
                <Icon name="x" size={13} strokeWidth={3.2} />
              </span>
              {c}
            </li>
          ))}
        </ul>

        {/* ---------- Add-ons ---------- */}
        <h2 className="block-title mt-24">Customise your cover</h2>
        <div className="stack gap-10 mt-12">
          {plan.addons.map((a) => {
            const on = addons.includes(a.id)
            return (
              <button
                key={a.id}
                type="button"
                className={on ? 'addon on' : 'addon'}
                onClick={() => toggleAddon(a.id)}
              >
                <span className={on ? 'agree__box on' : 'agree__box'}>
                  {on && <Icon name="check" size={13} strokeWidth={3.2} />}
                </span>
                <span className="grow" style={{ textAlign: 'left' }}>
                  <span className="addon__label">{a.label}</span>
                </span>
                <span className="addon__price">+${a.price}/yr</span>
              </button>
            )
          })}
        </div>

        {/* ---------- Reassurance ---------- */}
        <div className="reassure mt-24">
          <Tile icon="shield-check" tone="mint" />
          <div className="grow">
            <div className="row-item__title" style={{ fontSize: 14.5 }}>
              Cancel within 14 days
            </div>
            <div className="row-item__sub">
              Full refund, no questions asked — regulated cover you can trust.
            </div>
          </div>
        </div>
      </div>

      {/* ---------- Purchase dock ---------- */}
      <div className="dock">
        <div className="grow">
          <span className="dock__label">
            {term === 'Monthly' ? 'Per month' : 'Per year'}
            {addonTotal > 0 ? ' · with add-ons' : ''}
          </span>
          <span className="dock__price">${total}</span>
        </div>
        <Button size="lg" iconRight="arrow-right" onClick={startPurchase}>
          {owned ? 'View policy' : 'Get This Plan'}
        </Button>
      </div>
    </div>
  )
}
