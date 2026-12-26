import { useState } from 'react'
import { AppBar } from '../components/chrome.jsx'
import {
  Badge,
  Button,
  Field,
  Icon,
  Sheet,
  Switch,
  Tile,
  statusTone,
} from '../components/ui.jsx'
import { useNav } from '../lib/nav.jsx'
import { PLANS } from '../lib/seed.js'
import { useStore } from '../lib/store.jsx'

/**
 * Policy detail — coverage, documents, renewal, editing and cancellation.
 */
export default function PolicyDetail({ params }) {
  const { policies, updatePolicy, renewPolicy, cancelPolicy, toast } = useStore()
  const { back, push, goTab } = useNav()

  const policy = policies.find((p) => p.id === params?.id) || policies[0]
  const plan = PLANS.find((p) => p.id === policy?.planId)

  const [editing, setEditing] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState({
    holder: policy?.holder || '',
    autoRenew: policy?.autoRenew ?? true,
  })

  if (!policy) {
    return (
      <div className="screen screen--pushed">
        <AppBar title="Policy" back onBack={back} />
        <div className="screen__inner">
          <div className="empty">
            <span className="empty__icon">
              <Icon name="file-text" size={30} />
            </span>
            <span className="empty__title">Policy not found</span>
            <span className="empty__text">This policy may have been removed.</span>
            <Button className="mt-16" onClick={() => goTab('policies')}>
              Back to policies
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const covers = plan?.covers || []
  const status = policy.status === 'cancelled' ? 'Cancelled' : 'Active'

  async function renew() {
    setBusy(true)
    const res = await renewPolicy(policy.id)
    setBusy(false)
    if (res.ok) {
      if (res.checkoutUrl) {
        window.location.assign(res.checkoutUrl)
        return
      }
      toast(`${policy.name} renewed for 12 months`)
    } else toast(res.error || 'Renewal failed', 'error')
  }

  async function saveEdits() {
    if (!draft.holder.trim()) {
      toast('Policy holder cannot be empty', 'error')
      return
    }
    const res = await updatePolicy(policy.id, {
      holder: draft.holder.trim(),
      autoRenew: draft.autoRenew,
    })
    if (!res.ok) {
      toast(res.error || 'Could not update this policy', 'error')
      return
    }
    setEditing(false)
    toast('Policy details updated')
  }

  async function doCancel() {
    setBusy(true)
    const res = await cancelPolicy(policy.id)
    setBusy(false)
    setConfirmCancel(false)
    if (!res.ok) {
      toast(res.error || 'Could not cancel this policy', 'error')
      return
    }
    toast('Policy cancelled — refund processed in 5 days', 'info')
    back()
  }

  return (
    <div className="screen screen--pushed">
      <AppBar
        title="Policy Details"
        back
        onBack={back}
        action={
          <button
            type="button"
            className="icon-btn"
            aria-label="Download policy"
            onClick={() => toast('Policy PDF downloaded', 'success')}
          >
            <Icon name="download" size={19} strokeWidth={2.1} />
          </button>
        }
      />

      <div className="screen__inner">
        {/* ---------- Header ---------- */}
        <article className="featured mt-8">
          <div className="featured__head">
            <span className="featured__icon">
              <Icon name={policy.icon} size={24} strokeWidth={2.1} />
            </span>
            <div className="grow">
              <div className="featured__title">{policy.name}</div>
              <div className="featured__sub">{policy.tier}</div>
            </div>
            <Badge tone={status === 'Active' ? 'active' : 'expired'} icon="check">
              {status}
            </Badge>
          </div>

          <div className="featured__grid">
            <div className="featured__cell">
              <span className="featured__label">Policy holder</span>
              <span className="featured__value">{policy.holder}</span>
            </div>
            <div className="featured__cell featured__cell--end">
              <span className="featured__label">Policy number</span>
              <span className="featured__value">{policy.id}</span>
            </div>
          </div>

          <div className="featured__rule" />

          <div className="featured__foot">
            <div className="featured__cell">
              <span className="featured__label">Reference</span>
              <span className="featured__value">{policy.ref}</span>
            </div>
            <div className="featured__cell featured__cell--end">
              <span className="featured__label">Third party validity</span>
              <span className="featured__value">{policy.thirdParty}</span>
            </div>
          </div>
        </article>

        {/* ---------- Key figures ---------- */}
        <div className="kv-grid mt-20">
          <div className="kv-card">
            <span className="kv-card__k">Premium</span>
            <span className="kv-card__v">${policy.premium}</span>
          </div>
          <div className="kv-card">
            <span className="kv-card__k">Cover limit</span>
            <span className="kv-card__v">${policy.coverage.toLocaleString()}</span>
          </div>
          <div className="kv-card">
            <span className="kv-card__k">Deductible</span>
            <span className="kv-card__v">
              {policy.deductible ? `$${policy.deductible}` : 'None'}
            </span>
          </div>
        </div>

        {/* ---------- Dates ---------- */}
        <div className="card mt-20">
          <div className="row between">
            <div className="kv">
              <span className="kv__k">Purchased on</span>
              <span className="kv__v">{policy.purchased}</span>
            </div>
            <div className="kv" style={{ alignItems: 'flex-end' }}>
              <span className="kv__k">Expires on</span>
              <span className="kv__v">{policy.expiresOn}</span>
            </div>
          </div>
          <div className="divider mt-16" />
          <div className="row between mt-12">
            <div className="grow">
              <div className="row-item__title" style={{ fontSize: 14.5 }}>
                Auto-renewal
              </div>
              <div className="row-item__sub">
                Charge {policy.method} automatically each term
              </div>
            </div>
            <Switch
              on={!!policy.autoRenew}
              label="Auto renewal"
              onChange={async () => {
                const res = await updatePolicy(policy.id, { autoRenew: !policy.autoRenew })
                toast(
                  res.ok
                    ? policy.autoRenew
                      ? 'Auto-renewal turned off'
                      : 'Auto-renewal turned on'
                    : res.error || 'Could not update auto-renewal',
                  res.ok ? 'info' : 'error',
                )
              }}
            />
          </div>
        </div>

        {/* ---------- Coverage ---------- */}
        <h2 className="block-title mt-24">What’s covered</h2>
        <ul className="cover-list">
          {covers.map((c) => (
            <li key={c}>
              <span className="cover-list__mark yes">
                <Icon name="check" size={13} strokeWidth={3.2} />
              </span>
              {c}
            </li>
          ))}
        </ul>

        {/* ---------- Documents ---------- */}
        <h2 className="block-title mt-24">Documents</h2>
        <div className="card mt-12">
          {[
            { icon: 'file-text', label: 'Policy schedule', sub: 'PDF · 240 KB' },
            { icon: 'shield-check', label: 'Certificate of cover', sub: 'PDF · 96 KB' },
            { icon: 'file-text', label: 'Terms & conditions', sub: 'PDF · 512 KB' },
          ].map((d, i) => (
            <button
              key={d.label}
              type="button"
              className={i === 0 ? 'doc-row' : 'doc-row doc-row--divided'}
              onClick={() => toast(`${d.label} downloaded`, 'success')}
            >
              <span className="doc-row__ico">
                <Icon name={d.icon} size={18} strokeWidth={2.1} />
              </span>
              <span className="grow" style={{ textAlign: 'left' }}>
                <span className="doc-row__label">{d.label}</span>
                <span className="doc-row__sub">{d.sub}</span>
              </span>
              <Icon name="download" size={17} strokeWidth={2.2} />
            </button>
          ))}
        </div>

        {/* ---------- Actions ---------- */}
        <div className="stack gap-12 mt-24">
          <Button block size="lg" icon="file-check" onClick={() => push('claimSubmit', { policyId: policy.id })}>
            File a Claim
          </Button>
          <div className="row gap-12">
            <Button variant="tint" block icon="refresh" loading={busy} onClick={renew}>
              Renew Now
            </Button>
            <Button variant="outline" block icon="edit" onClick={() => setEditing(true)}>
              Edit details
            </Button>
          </div>
          {policy.status !== 'cancelled' && (
            <Button variant="ghost" block onClick={() => setConfirmCancel(true)}>
              Cancel policy
            </Button>
          )}
        </div>
      </div>

      {/* ---------- Edit sheet ---------- */}
      <Sheet open={editing} onClose={() => setEditing(false)}>
        <div className="fade-in">
          <div className="sheet-grab" />
          <h2 className="block-title" style={{ margin: '10px 0 16px' }}>
            Edit policy details
          </h2>

          <div className="stack gap-16">
            <Field label="Policy holder" icon="user">
              <input
                value={draft.holder}
                onChange={(e) => setDraft((d) => ({ ...d, holder: e.target.value }))}
              />
            </Field>

            <div className="row between card card--tint" style={{ padding: '14px 16px' }}>
              <div className="grow">
                <div className="row-item__title" style={{ fontSize: 14 }}>
                  Auto-renewal
                </div>
                <div className="row-item__sub">Renew automatically each term</div>
              </div>
              <Switch
                on={draft.autoRenew}
                label="Auto renewal"
                onChange={() => setDraft((d) => ({ ...d, autoRenew: !d.autoRenew }))}
              />
            </div>
          </div>

          <Button block size="lg" className="mt-20" onClick={saveEdits}>
            Save changes
          </Button>
          <Button variant="ghost" block className="mt-8" onClick={() => setEditing(false)}>
            Discard
          </Button>
        </div>
      </Sheet>

      {/* ---------- Cancel confirmation ---------- */}
      <Sheet open={confirmCancel} center onClose={() => !busy && setConfirmCancel(false)}>
        <div className="fade-in">
          <span className="dialog__icon dialog__icon--danger">
            <Icon name="alert" size={30} strokeWidth={2.1} />
          </span>
          <h2 className="dialog__title">Cancel this policy?</h2>
          <p className="dialog__text">
            {policy.name} will stop covering you from today. Any unused premium is
            refunded within 5 working days.
          </p>
          <Button
            variant="danger-solid"
            block
            size="lg"
            className="mt-20"
            loading={busy}
            onClick={doCancel}
          >
            Yes, cancel policy
          </Button>
          <Button
            variant="ghost"
            block
            className="mt-8"
            disabled={busy}
            onClick={() => setConfirmCancel(false)}
          >
            Keep my cover
          </Button>
        </div>
      </Sheet>
    </div>
  )
}
