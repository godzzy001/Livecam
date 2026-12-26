import { useMemo, useState } from 'react'
import { AppBar } from '../components/chrome.jsx'
import {
  Avatar,
  Button,
  EmptyState,
  Icon,
  SectionHead,
  Sheet,
  Skeleton,
  Tile,
  cx,
  useLoading,
} from '../components/ui.jsx'
import { useNav } from '../lib/nav.jsx'
import { AGENTS } from '../lib/seed.js'
import { useStore } from '../lib/store.jsx'

/**
 * Policies tab — recreation of the reference design's third screen:
 * rewards header, "Our Agents" + "Chat With Expert" cards, then the
 * editable policy cards with the Renew Now pill.
 */
export default function Policies() {
  const { policies, renewPolicy, toast } = useStore()
  const { push, goTab } = useNav()
  const loading = useLoading(700, 'policies')

  const [renewTarget, setRenewTarget] = useState(null)
  const [renewing, setRenewing] = useState(false)

  const active = useMemo(
    () => policies.filter((p) => p.status !== 'cancelled'),
    [policies],
  )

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
    } else toast(res.error || 'Could not renew this policy', 'error')
  }

  return (
    <div className="screen has-nav">
      <AppBar
        title="Policies"
        back
        action={
          <button
            type="button"
            className="icon-btn"
            aria-label="Notifications"
            onClick={() => push('notifications')}
          >
            <Icon name="bell" size={19} strokeWidth={2.1} />
          </button>
        }
      />

      <div className="screen__inner">
        <h2 className="rewards-title">Live Well &amp; Yield Rewards</h2>

        {/* ---------- Agents + expert ---------- */}
        <div className="agents-row">
          <button
            type="button"
            className="agents-card"
            onClick={() => push('support')}
          >
            <span className="agents-card__icon">
              <Icon name="snowflake" size={20} strokeWidth={2.1} />
            </span>
            <span className="agents-card__arrow">
              <Icon name="arrow-right" size={15} strokeWidth={2.6} />
            </span>
            <span className="agents-card__title">Our Agents</span>
            <span className="agents-card__text">
              Connect with your dedicated insurance advisor
            </span>
            <span className="agents-card__people">
              {AGENTS.map((a, i) => (
                <Avatar
                  key={a.id}
                  name={a.name}
                  size={30}
                  className="agents-card__avatar"
                  style={{ zIndex: AGENTS.length - i }}
                />
              ))}
              <span className="agents-card__more">+45</span>
            </span>
          </button>

          <div className="expert-card">
            <span className="expert-card__tile">
              <Icon name="message" size={21} strokeWidth={2.1} />
            </span>
            <span className="expert-card__title">
              Chat With
              <br />
              Expert
            </span>
            <Button
              size="sm"
              className="expert-card__btn"
              onClick={() => push('support')}
            >
              Message Now
            </Button>
          </div>
        </div>

        {/* ---------- Policy cards ---------- */}
        {loading ? (
          <div className="mt-20">
            {[0, 1].map((i) => (
              <div key={i} className="policy-card" aria-hidden="true">
                <div className="row gap-13">
                  <Skeleton w={46} h={46} r={15} />
                  <div className="grow">
                    <Skeleton w="34%" h={12} />
                    <Skeleton w="72%" h={17} className="mt-8" />
                  </div>
                </div>
                <Skeleton w="92%" h={13} className="mt-16" />
                <Skeleton w="100%" h={52} r={999} className="mt-18" />
              </div>
            ))}
          </div>
        ) : active.length === 0 ? (
          <EmptyState
            icon="file-text"
            title="No policies yet"
            text="Pick a plan and your policy documents will live here, ready to renew or claim."
            action={<Button onClick={() => goTab('plans')}>Browse plans</Button>}
          />
        ) : (
          <div className="mt-20">
            {active.map((p) => (
              <article key={p.id} className="policy-card">
                <button
                  type="button"
                  className="policy-card__head"
                  onClick={() => push('policyDetail', { id: p.id })}
                >
                  <Tile icon={p.icon} tone={p.tone} />
                  <span className="grow" style={{ textAlign: 'left' }}>
                    <span className="policy-card__label">{p.label}</span>
                    <span className="policy-card__title">Edit Your Policy Details</span>
                  </span>
                  <Icon name="chevron-right" size={19} strokeWidth={2.4} />
                </button>

                <p className="policy-card__meta">
                  Your policy purchased on {p.purchased} will
                  <br />
                  <b className={cx('policy-card__exp')}>
                    {p.status === 'active'
                      ? `Expires in ${p.expiresInDays} Days`
                      : p.status === 'cancelled'
                        ? 'Cancelled'
                        : 'Expired'}
                  </b>
                </p>

                <button
                  type="button"
                  className="renew"
                  onClick={() => setRenewTarget(p)}
                >
                  <span className="renew__badge">
                    <Icon name="refresh" size={17} strokeWidth={2.4} />
                  </span>
                  <span className="renew__text">Renew Now</span>
                  <span className="renew__arrow">
                    <Icon name="arrow-right" size={16} strokeWidth={2.6} />
                  </span>
                </button>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* ---------- Renew sheet ---------- */}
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
              <span className="badge badge--review">12 months</span>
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

            <Button block size="lg" className="mt-20" loading={renewing} onClick={confirmRenew}>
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
