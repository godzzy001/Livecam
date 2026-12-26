import { useMemo, useState } from 'react'
import { AppBar } from '../components/chrome.jsx'
import { Button, Field, Icon, Sheet, Tile } from '../components/ui.jsx'
import { useNav } from '../lib/nav.jsx'
import { PLANS } from '../lib/seed.js'
import { useStore } from '../lib/store.jsx'

const fmtCard = (v) =>
  v.replace(/\D/g, '').slice(0, 16).replace(/(.{4})/g, '$1 ').trim()

/**
 * Checkout — order summary, payment method (existing card or new card
 * with validation), processing state and success hand-off.
 */
export default function Checkout({ params }) {
  const { purchasePlan, cards, addCard, paymentProvider, toast } = useStore()
  const { push, replace, back } = useNav()
  const stripeMode = paymentProvider === 'stripe'

  const plan = PLANS.find((p) => p.id === params?.planId) || PLANS[0]
  const term = params?.term || 'Annual'
  const addons = params?.addons || []

  const [method, setMethod] = useState(cards[0]?.id || null)
  const [busy, setBusy] = useState(false)
  const [showAdd, setShowAdd] = useState(false)
  const [card, setCard] = useState({ number: '', name: '', exp: '', cvv: '' })
  const [cardErrors, setCardErrors] = useState({})

  const addonList = useMemo(
    () =>
      addons
        .map((id) => plan.addons.find((a) => a.id === id))
        .filter(Boolean),
    [addons, plan],
  )

  const base = term === 'Monthly' ? plan.monthly : plan.price
  const addonTotal = addonList.reduce((s, a) => s + a.price, 0)
  const total = base + addonTotal
  const selected = cards.find((c) => c.id === method) || cards[0]

  async function pay() {
    if (stripeMode) {
      setBusy(true)
      const res = await purchasePlan({ planId: plan.id, term, addons })
      setBusy(false)
      if (!res.ok) {
        toast(res.error || 'Payment failed — please try again', 'error')
        return
      }
      if (res.checkoutUrl) {
        window.location.assign(res.checkoutUrl)
        return
      }
      toast('Could not start secure checkout', 'error')
      return
    }

    if (!selected && !showAdd) {
      setShowAdd(true)
      toast('Add a payment method to continue', 'info')
      return
    }
    setBusy(true)
    const res = await purchasePlan({
      planId: plan.id,
      term,
      addons,
      cardId: selected?.id,
    })
    setBusy(false)
    if (!res.ok) {
      toast(res.error || 'Payment failed — please try again', 'error')
      return
    }
    toast('Payment successful — you are covered!', 'success')
    replace('success', { policyId: res.policy.id })
  }

  async function saveCard() {
    const errors = {}
    const digits = card.number.replace(/\s/g, '')
    if (digits.length !== 16) errors.number = 'Enter a 16-digit card number'
    if (!card.name.trim()) errors.name = 'Name on card is required'
    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(card.exp)) errors.exp = 'Use MM/YY'
    if (!/^\d{3,4}$/.test(card.cvv)) errors.cvv = '3 or 4 digits'
    setCardErrors(errors)
    if (Object.keys(errors).length) return

    const res = await addCard({
      cardNumber: digits,
      exp: card.exp,
      primary: cards.length === 0,
    })
    if (!res.ok) {
      toast(res.error || 'Could not add this card', 'error')
      return
    }
    setMethod(res.card.id)
    setShowAdd(false)
    setCard({ number: '', name: '', exp: '', cvv: '' })
    setCardErrors({})
    toast(`${res.card.brand} •••• ${res.card.last4} added`, 'success')
  }

  return (
    <div className="screen screen--pushed">
      <AppBar title="Checkout" back onBack={back} />

      <div className="screen__inner">
        {/* ---------- Item summary ---------- */}
        <div className="card mt-8">
          <div className="row gap-12">
            <Tile icon={plan.icon} tone={plan.tone} size="lg" />
            <div className="grow">
              <div className="row-item__title">{plan.name}</div>
              <div className="row-item__sub">
                {plan.tagline} · {term} premium
              </div>
            </div>
            <span className="badge badge--review">{term}</span>
          </div>

          {addonList.length > 0 && (
            <>
              <div className="divider mt-16" />
              <div className="stack gap-8 mt-12">
                {addonList.map((a) => (
                  <div key={a.id} className="row between">
                    <span className="body-copy" style={{ margin: 0 }}>
                      {a.label}
                    </span>
                    <span style={{ fontWeight: 700, fontSize: 14 }}>+${a.price}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* ---------- Price breakdown ---------- */}
        <h2 className="block-title mt-24">Payment summary</h2>
        <div className="summary mt-12">
          <div className="row between summary__row">
            <span>{plan.short} premium ({term})</span>
            <b>${base.toFixed(2)}</b>
          </div>
          <div className="row between summary__row">
            <span>Add-ons</span>
            <b>${addonTotal.toFixed(2)}</b>
          </div>
          <div className="row between summary__row">
            <span>Administration fee</span>
            <b>$0.00</b>
          </div>
          <div className="divider" />
          <div className="row between summary__row summary__row--total">
            <span>Total due today</span>
            <b>${total.toFixed(2)}</b>
          </div>
        </div>

        {/* ---------- Payment method ---------- */}
        {stripeMode ? (
          <div className="card card--tint mt-24" style={{ padding: 20 }}>
            <div className="row gap-12">
              <Tile icon="lock" tone="blue" />
              <div className="grow">
                <div className="row-item__title" style={{ fontSize: 14.5 }}>
                  Secure card checkout
                </div>
                <div className="row-item__sub">
                  You’ll continue to Stripe’s PCI-DSS certified checkout. Venox never
                  sees or stores your card number.
                </div>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="row between mt-24">
              <h2 className="block-title" style={{ margin: 0 }}>
                Payment method
              </h2>
              <button type="button" className="linklike" onClick={() => setShowAdd(true)}>
                + Add new
              </button>
            </div>

            <div className="stack gap-10 mt-12">
              {cards.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={method === c.id ? 'pay-card on' : 'pay-card'}
                  onClick={() => setMethod(c.id)}
                >
                  <span className="pay-card__brand">
                    <Icon name="card" size={20} strokeWidth={2.1} />
                  </span>
                  <span className="grow" style={{ textAlign: 'left' }}>
                    <span className="pay-card__num">{c.brand} •••• {c.last4}</span>
                    <span className="pay-card__exp">Expires {c.exp}</span>
                  </span>
                  <span className={method === c.id ? 'radio on' : 'radio'}>
                    {method === c.id && <i />}
                  </span>
                </button>
              ))}

              {cards.length === 0 && (
                <div className="card card--tint center" style={{ padding: 24 }}>
                  <div className="empty__text" style={{ margin: '0 auto' }}>
                    No saved cards yet — add one to pay securely.
                  </div>
                  <Button size="sm" className="mt-12" onClick={() => setShowAdd(true)}>
                    Add payment method
                  </Button>
                </div>
              )}
            </div>
          </>
        )}

        {/* ---------- Security note ---------- */}
        <div className="reassure mt-20">
          <Tile icon="lock" tone="blue" />
          <div className="grow">
            <div className="row-item__title" style={{ fontSize: 14.5 }}>
              Encrypted & PCI-DSS compliant
            </div>
            <div className="row-item__sub">
              We never store your full card number, CVV or PIN.
            </div>
          </div>
        </div>
      </div>

      {/* ---------- Pay dock ---------- */}
      <div className="dock">
        <div className="grow">
          <span className="dock__label">Total due today</span>
          <span className="dock__price">${total.toFixed(2)}</span>
        </div>
        <Button size="lg" loading={busy} onClick={pay} icon="lock">
          {busy ? 'Processing…' : stripeMode ? 'Continue securely' : 'Pay now'}
        </Button>
      </div>

      {/* ---------- Add card sheet (sandbox development only) ---------- */}
      <Sheet open={showAdd && !stripeMode} onClose={() => !busy && setShowAdd(false)}>
        <div className="fade-in">
          <div className="sheet-grab" />
          <h2 className="block-title" style={{ margin: '10px 0 16px' }}>
            Add payment method
          </h2>

          <div className="stack gap-14">
            <Field label="Card number" icon="card" error={cardErrors.number}>
              <input
                inputMode="numeric"
                placeholder="4242 4242 4242 4242"
                value={card.number}
                onChange={(e) =>
                  setCard((c) => ({ ...c, number: fmtCard(e.target.value) }))
                }
              />
            </Field>

            <Field label="Name on card" icon="user" error={cardErrors.name}>
              <input
                placeholder="Peter Axelsen"
                value={card.name}
                onChange={(e) => setCard((c) => ({ ...c, name: e.target.value }))}
              />
            </Field>

            <div className="row gap-12">
              <Field label="Expiry" icon="calendar" error={cardErrors.exp}>
                <input
                  inputMode="numeric"
                  placeholder="MM/YY"
                  maxLength={5}
                  value={card.exp}
                  onChange={(e) => {
                    const v = e.target.value.replace(/\D/g, '').slice(0, 4)
                    const formatted =
                      v.length > 2 ? `${v.slice(0, 2)}/${v.slice(2)}` : v
                    setCard((c) => ({ ...c, exp: formatted }))
                  }}
                />
              </Field>
              <Field label="CVV" icon="lock" error={cardErrors.cvv}>
                <input
                  inputMode="numeric"
                  type="password"
                  placeholder="•••"
                  maxLength={4}
                  value={card.cvv}
                  onChange={(e) =>
                    setCard((c) => ({
                      ...c,
                      cvv: e.target.value.replace(/\D/g, '').slice(0, 4),
                    }))
                  }
                />
              </Field>
            </div>
          </div>

          <Button block size="lg" className="mt-20" onClick={saveCard}>
            Save card
          </Button>
          <Button variant="ghost" block className="mt-8" onClick={() => setShowAdd(false)}>
            Cancel
          </Button>
        </div>
      </Sheet>
    </div>
  )
}
