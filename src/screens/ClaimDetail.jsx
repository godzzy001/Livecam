import { useState } from 'react'
import { AppBar } from '../components/chrome.jsx'
import { Badge, Button, Icon, Sheet, statusTone, Tile } from '../components/ui.jsx'
import { useNav } from '../lib/nav.jsx'
import { useStore } from '../lib/store.jsx'

/**
 * Claim detail — full timeline, meta grid, attached documents and
 * support actions (contact adjuster, upload more, cancel claim).
 */
export default function ClaimDetail({ params }) {
  const { claims, policies, withdrawClaim, toast } = useStore()
  const { back, push, goTab } = useNav()

  const claim = claims.find((c) => c.id === params?.id) || claims[0]
  const policy = policies.find((p) => p.id === claim?.policyId)

  const [cancelOpen, setCancelOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  if (!claim) {
    return (
      <div className="screen screen--pushed">
        <AppBar title="Claim" back onBack={back} />
        <div className="screen__inner">
          <div className="empty">
            <span className="empty__icon">
              <Icon name="clipboard" size={30} />
            </span>
            <span className="empty__title">Claim not found</span>
            <span className="empty__text">This claim may have been removed.</span>
            <Button className="mt-16" onClick={() => goTab('claims')}>
              Back to claims
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const doneSteps = claim.timeline.filter((s) => s.done).length
  const pct = Math.round((doneSteps / claim.timeline.length) * 100)
  const settled = claim.status === 'Paid'

  async function contactAdjuster() {
    setBusy(true)
    await new Promise((r) => setTimeout(r, 700))
    setBusy(false)
    toast(`Calling ${claim.adjuster}…`, 'info')
  }

  async function doCancel() {
    setBusy(true)
    const res = await withdrawClaim(claim.id)
    setBusy(false)
    setCancelOpen(false)
    if (!res.ok) {
      toast(res.error || 'Could not withdraw this claim', 'error')
      return
    }
    toast('Claim withdrawn — you can refile anytime', 'info')
    back()
  }

  return (
    <div className="screen screen--pushed">
      <AppBar
        title="Claim Details"
        back
        onBack={back}
        action={
          <button
            type="button"
            className="icon-btn"
            aria-label="Download claim summary"
            onClick={() => toast('Claim summary downloaded', 'success')}
          >
            <Icon name="download" size={19} strokeWidth={2.1} />
          </button>
        }
      />

      <div className="screen__inner">
        {/* ---------- Header card ---------- */}
        <article className="featured mt-8">
          <div className="featured__head">
            <span className="featured__icon">
              <Icon name="file-check" size={24} strokeWidth={2.1} />
            </span>
            <div className="grow">
              <div className="featured__title">{claim.type} claim</div>
              <div className="featured__sub">{claim.id}</div>
            </div>
            <span
              className="badge"
              style={{
                background: 'rgba(255,255,255,.22)',
                color: '#fff',
              }}
            >
              {claim.status}
            </span>
          </div>

          <div className="featured__grid">
            <div className="featured__cell">
              <span className="featured__label">Claim amount</span>
              <span className="featured__value">${claim.amount.toLocaleString()}</span>
            </div>
            <div className="featured__cell featured__cell--end">
              <span className="featured__label">Filed on</span>
              <span className="featured__value">{claim.date}</span>
            </div>
          </div>

          <div className="featured__rule" />

          <div className="featured__foot">
            <div className="featured__cell">
              <span className="featured__label">Priority</span>
              <span className="featured__value">{claim.priority}</span>
            </div>
            <div className="featured__cell featured__cell--end">
              <span className="featured__label">Adjuster</span>
              <span className="featured__value">{claim.adjuster}</span>
            </div>
          </div>
        </article>

        {/* ---------- Progress ---------- */}
        <div className="progress-card mt-20">
          <div className="row between">
            <span className="row-item__title" style={{ fontSize: 14.5 }}>
              Overall progress
            </span>
            <span className="progress-card__pct">{pct}%</span>
          </div>
          <div className="progress mt-12">
            <i style={{ width: `${pct}%` }} />
          </div>
          <div className="row between mt-8">
            <span className="row-item__sub" style={{ marginTop: 0 }}>
              {doneSteps} of {claim.timeline.length} stages complete
            </span>
            <Badge tone={statusTone(claim.status)}>{claim.status}</Badge>
          </div>
        </div>

        {/* ---------- Meta grid ---------- */}
        <div className="kv-grid mt-20">
          <div className="kv-card">
            <span className="kv-card__k">Policy</span>
            <span className="kv-card__v" style={{ fontSize: 13 }}>
              {claim.policyId}
            </span>
          </div>
          <div className="kv-card">
            <span className="kv-card__k">Documents</span>
            <span className="kv-card__v">{claim.docs}</span>
          </div>
          <div className="kv-card">
            <span className="kv-card__k">Type</span>
            <span className="kv-card__v" style={{ fontSize: 13 }}>
              {claim.type}
            </span>
          </div>
        </div>

        {/* ---------- Description ---------- */}
        <h2 className="block-title mt-24">What happened</h2>
        <p className="body-copy">{claim.description}</p>

        {/* ---------- Timeline ---------- */}
        <h2 className="block-title mt-24">Claim timeline</h2>
        <ol className="tl mt-14">
          {claim.timeline.map((step, i) => {
            const last = i === claim.timeline.length - 1
            return (
              <li key={step.label} className={step.done ? 'tl__item done' : 'tl__item'}>
                <span className="tl__rail">
                  <span className="tl__dot">
                    {step.done && <Icon name="check" size={12} strokeWidth={3.4} />}
                  </span>
                  {!last && <span className="tl__line" />}
                  {!last && step.done && <span className="tl__line fill" />}
                </span>
                <span className="tl__body">
                  <span className="tl__row">
                    <span className="tl__label">{step.label}</span>
                    <span className="tl__date">{step.date}</span>
                  </span>
                  {step.note && <span className="tl__note">{step.note}</span>}
                </span>
              </li>
            )
          })}
        </ol>

        {/* ---------- Documents ---------- */}
        <h2 className="block-title mt-24">Supporting documents</h2>
        <div className="card mt-12">
          {claim.docs > 0 ? (
            Array.from({ length: claim.docs }).map((_, i) => {
              const names = [
                ['Incident photos', 'JPG · 2.4 MB'],
                ['Plumber invoice', 'PDF · 180 KB'],
                ['Repair estimate', 'PDF · 96 KB'],
                ['Police report', 'PDF · 210 KB'],
              ]
              const [label, sub] = names[i] || [`Document ${i + 1}`, 'PDF']
              return (
                <button
                  key={label}
                  type="button"
                  className={i === 0 ? 'doc-row' : 'doc-row doc-row--divided'}
                  onClick={() => toast(`${label} downloaded`, 'success')}
                >
                  <span className="doc-row__ico">
                    <Icon name="file-text" size={18} strokeWidth={2.1} />
                  </span>
                  <span className="grow" style={{ textAlign: 'left' }}>
                    <span className="doc-row__label">{label}</span>
                    <span className="doc-row__sub">{sub}</span>
                  </span>
                  <Icon name="download" size={17} strokeWidth={2.2} />
                </button>
              )
            })
          ) : (
            <div className="empty" style={{ padding: '22px 12px' }}>
              <span className="empty__icon" style={{ width: 60, height: 60, borderRadius: 20 }}>
                <Icon name="upload" size={26} />
              </span>
              <span className="empty__title" style={{ fontSize: 15 }}>
                No documents yet
              </span>
              <span className="empty__text">
                Upload photos or invoices to speed up assessment.
              </span>
              <Button
                size="sm"
                className="mt-12"
                onClick={() => toast('Document uploaded — thank you', 'success')}
              >
                Upload document
              </Button>
            </div>
          )}
        </div>

        {/* ---------- Linked policy ---------- */}
        {policy && (
          <>
            <h2 className="block-title mt-24">Related policy</h2>
            <button
              type="button"
              className="select-row mt-12"
              onClick={() => push('policyDetail', { id: policy.id })}
            >
              <Tile icon={policy.icon} tone={policy.tone} />
              <span className="grow" style={{ textAlign: 'left' }}>
                <span className="select-row__label">{policy.id}</span>
                <span className="select-row__value">{policy.name}</span>
              </span>
              <Icon name="chevron-right" size={18} strokeWidth={2.4} />
            </button>
          </>
        )}

        {/* ---------- Actions ---------- */}
        <div className="stack gap-12 mt-24">
          <Button
            block
            size="lg"
            icon="phone"
            loading={busy}
            onClick={contactAdjuster}
          >
            {settled ? 'Get support' : 'Contact adjuster'}
          </Button>
          <div className="row gap-12">
            <Button
              variant="tint"
              block
              icon="message"
              onClick={() => push('support')}
            >
              Chat with us
            </Button>
            <Button
              variant="outline"
              block
              icon="upload"
              onClick={() => toast('Document uploaded — thank you', 'success')}
            >
              Add document
            </Button>
          </div>
          {!settled && (
            <Button variant="ghost" block onClick={() => setCancelOpen(true)}>
              Withdraw claim
            </Button>
          )}
        </div>
      </div>

      {/* ---------- Withdraw confirmation ---------- */}
      <Sheet open={cancelOpen} center onClose={() => !busy && setCancelOpen(false)}>
        <div className="fade-in">
          <span className="dialog__icon dialog__icon--danger">
            <Icon name="alert" size={30} strokeWidth={2.1} />
          </span>
          <h2 className="dialog__title">Withdraw this claim?</h2>
          <p className="dialog__text">
            {claim.id} will be closed. You can always file a new claim later — nothing
            is lost.
          </p>
          <Button
            variant="danger-solid"
            block
            size="lg"
            className="mt-20"
            loading={busy}
            onClick={doCancel}
          >
            Yes, withdraw claim
          </Button>
          <Button
            variant="ghost"
            block
            className="mt-8"
            disabled={busy}
            onClick={() => setCancelOpen(false)}
          >
            Keep my claim
          </Button>
        </div>
      </Sheet>
    </div>
  )
}
