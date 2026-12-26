import { useRef, useState } from 'react'
import { AppBar } from '../components/chrome.jsx'
import { Button, Field, Icon, Sheet, Tile } from '../components/ui.jsx'
import { useNav } from '../lib/nav.jsx'
import { CLAIM_CATEGORIES } from '../lib/seed.js'
import { useStore } from '../lib/store.jsx'

/**
 * Claim submission — policy picker, claim type chips, incident
 * details, amount, photo attachments (real file input) and
 * inline validation before filing.
 */
export default function ClaimSubmit({ params }) {
  const { policies, submitClaim, toast } = useStore()
  const { push, back } = useNav()

  const activePolicies = policies.filter((p) => p.status !== 'cancelled')

  const [policyId, setPolicyId] = useState(
    params?.policyId || activePolicies[0]?.id || '',
  )
  const [type, setType] = useState(
    params?.type || CLAIM_CATEGORIES[0]?.label || 'Home',
  )
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [amount, setAmount] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState('Standard')
  const [files, setFiles] = useState([])
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const fileRef = useRef(null)

  const selectedPolicy = activePolicies.find((p) => p.id === policyId)

  function onFiles(e) {
    const picked = Array.from(e.target.files || [])
    if (!picked.length) return
    const next = [
      ...files,
      ...picked.slice(0, 4 - files.length).map((f) => ({
        name: f.name,
        size: f.size,
        url: URL.createObjectURL(f),
      })),
    ]
    setFiles(next)
    if (next.length >= 4) toast('Maximum 4 attachments reached', 'info')
    e.target.value = ''
  }

  function removeFile(idx) {
    setFiles((list) => list.filter((_, i) => i !== idx))
  }

  async function submit() {
    const next = {}
    if (!policyId) next.policyId = 'Select the policy this claim belongs to'
    if (!title.trim()) next.title = 'Give your claim a short title'
    if (!amount || Number(amount) <= 0) next.amount = 'Enter the estimated loss amount'
    if (description.trim().length < 10)
      next.description = 'Please describe the incident in at least 10 characters'
    if (!date) next.date = 'When did it happen?'
    setErrors(next)
    if (Object.keys(next).length) {
      toast('Please fix the highlighted fields', 'error')
      return
    }

    setBusy(true)
    const res = await submitClaim({
      policyId,
      type,
      title,
      description,
      amount: Number(amount),
      date,
      priority,
    })
    setBusy(false)

    if (!res.ok) {
      toast(res.error || 'Could not submit your claim', 'error')
      return
    }
    toast(`Claim ${res.claim.id} submitted successfully`)
    push('claimDetail', { id: res.claim.id, fresh: true })
  }

  return (
    <div className="screen screen--pushed">
      <AppBar title="File a Claim" back onBack={back} />

      <div className="screen__inner">
        <p className="screen-sub" style={{ marginTop: 0 }}>
          Answer a few questions and our team will take it from there.
        </p>

        {/* ---------- Policy selector ---------- */}
        <h2 className="block-title mt-20">Which policy?</h2>
        <button
          type="button"
          className={errors.policyId ? 'select-row error' : 'select-row'}
          onClick={() => setPickerOpen(true)}
        >
          {selectedPolicy ? (
            <>
              <Tile icon={selectedPolicy.icon} tone={selectedPolicy.tone} />
              <span className="grow" style={{ textAlign: 'left' }}>
                <span className="select-row__label">Policy</span>
                <span className="select-row__value">
                  {selectedPolicy.name} · {selectedPolicy.id}
                </span>
              </span>
            </>
          ) : (
            <>
              <span className="select-row__ph">
                <Icon name="file-text" size={20} strokeWidth={2.1} />
              </span>
              <span className="grow" style={{ textAlign: 'left' }}>
                <span className="select-row__label">Policy</span>
                <span className="select-row__value muted">Choose a policy</span>
              </span>
            </>
          )}
          <Icon name="chevron-down" size={18} strokeWidth={2.4} />
        </button>
        {errors.policyId && (
          <span className="field__error mt-8">
            <Icon name="alert" size={13} strokeWidth={2.6} />
            {errors.policyId}
          </span>
        )}

        {/* ---------- Claim type ---------- */}
        <h2 className="block-title mt-24">Select Claim Type</h2>
        <div className="type-grid mt-12">
          {CLAIM_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              className={type === c.label ? 'type-pill on' : 'type-pill'}
              onClick={() => setType(c.label)}
            >
              <Tile icon={c.icon} tone={c.tone} />
              <span className="type-pill__label">{c.label}</span>
              {type === c.label && (
                <span className="type-pill__check">
                  <Icon name="check" size={11} strokeWidth={3.4} />
                </span>
              )}
            </button>
          ))}
        </div>

        {/* ---------- Incident details ---------- */}
        <h2 className="block-title mt-24">Incident details</h2>
        <div className="stack gap-16 mt-12">
          <Field label="Claim title" icon="flag" error={errors.title}>
            <input
              placeholder="e.g. Water damage — Living room"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value)
                if (errors.title) setErrors((s) => ({ ...s, title: undefined }))
              }}
            />
          </Field>

          <div className="row gap-12">
            <Field label="Date of incident" icon="calendar" error={errors.date}>
              <input
                type="date"
                value={date}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => {
                  setDate(e.target.value)
                  if (errors.date) setErrors((s) => ({ ...s, date: undefined }))
                }}
              />
            </Field>
            <Field label="Estimated loss (USD)" icon="banknote" error={errors.amount}>
              <input
                inputMode="decimal"
                placeholder="1,850"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value.replace(/[^\d.]/g, ''))
                  if (errors.amount) setErrors((s) => ({ ...s, amount: undefined }))
                }}
              />
            </Field>
          </div>

          <Field label="What happened?" icon="file-text" area error={errors.description}>
            <textarea
              placeholder="Describe the incident, the damage caused and any emergency steps you already took…"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value)
                if (errors.description)
                  setErrors((s) => ({ ...s, description: undefined }))
              }}
            />
          </Field>
        </div>

        {/* ---------- Priority ---------- */}
        <h2 className="block-title mt-24">Processing speed</h2>
        <div className="row gap-10 mt-12">
          {[
            { id: 'Standard', label: 'Standard · 3–5 days' },
            { id: 'Express', label: 'Express · 24 hours' },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              className={priority === p.id ? 'type-pill solo on' : 'type-pill solo'}
              onClick={() => setPriority(p.id)}
            >
              <span className="type-pill__label">{p.label}</span>
              {priority === p.id && (
                <span className="type-pill__check">
                  <Icon name="check" size={11} strokeWidth={3.4} />
                </span>
              )}
            </button>
          ))}
        </div>

        {/* ---------- Attachments ---------- */}
        <div className="row between mt-24">
          <h2 className="block-title" style={{ margin: 0 }}>
            Attachments
          </h2>
          <span className="muted" style={{ fontSize: 12.5, fontWeight: 700 }}>
            {files.length}/4
          </span>
        </div>
        <p className="hint-line" style={{ color: 'var(--muted)' }}>
          <Icon name="info" size={13} strokeWidth={2.6} /> Photos, invoices or police reports
        </p>

        <input
          ref={fileRef}
          type="file"
          multiple
          accept="image/*,.pdf"
          hidden
          onChange={onFiles}
        />

        <div className="file-grid mt-12">
          {files.map((f, i) => (
            <div key={f.url} className="file-chip">
              {f.name.match(/\.(png|jpe?g|gif|webp)$/i) ? (
                <img src={f.url} alt="" className="file-chip__thumb" />
              ) : (
                <span className="file-chip__pdf">
                  <Icon name="file-text" size={20} strokeWidth={2.1} />
                </span>
              )}
              <span className="file-chip__name ellipsis">{f.name}</span>
              <span className="file-chip__size">
                {f.size > 1024 * 1024
                  ? `${(f.size / 1024 / 1024).toFixed(1)} MB`
                  : `${Math.max(1, Math.round(f.size / 1024))} KB`}
              </span>
              <button
                type="button"
                className="file-chip__x"
                aria-label={`Remove ${f.name}`}
                onClick={() => removeFile(i)}
              >
                <Icon name="x" size={13} strokeWidth={3} />
              </button>
            </div>
          ))}

          {files.length < 4 && (
            <button
              type="button"
              className="file-add"
              onClick={() => fileRef.current?.click()}
            >
              <span className="file-add__ico">
                <Icon name="image" size={22} strokeWidth={2.1} />
              </span>
              <span className="file-add__label">Add photo or file</span>
            </button>
          )}
        </div>

        <div className="reassure mt-24">
          <Tile icon="lock" tone="blue" />
          <div className="grow">
            <div className="row-item__title" style={{ fontSize: 14.5 }}>
              Your claim is protected
            </div>
            <div className="row-item__sub">
              Filing a claim never affects your no-claim bonus on standard claims.
            </div>
          </div>
        </div>
      </div>

      {/* ---------- Submit dock ---------- */}
      <div className="dock">
        <div className="grow">
          <span className="dock__label">Claiming from</span>
          <span className="dock__price">
            ${amount ? Number(amount).toLocaleString() : '0'}
          </span>
        </div>
        <Button size="lg" loading={busy} iconRight="arrow-right" onClick={submit}>
          {busy ? 'Submitting…' : 'Submit Claim'}
        </Button>
      </div>

      {/* ---------- Policy picker sheet ---------- */}
      <Sheet open={pickerOpen} onClose={() => setPickerOpen(false)}>
        <div className="fade-in">
          <div className="sheet-grab" />
          <h2 className="block-title" style={{ margin: '10px 0 8px' }}>
            Select your policy
          </h2>
          {activePolicies.length === 0 ? (
            <div className="empty" style={{ padding: '24px 12px' }}>
              <span className="empty__icon">
                <Icon name="file-text" size={28} />
              </span>
              <span className="empty__title">No active policies</span>
              <span className="empty__text">
                You need an active policy to file a claim.
              </span>
            </div>
          ) : (
            <div className="stack gap-10 mt-12">
              {activePolicies.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={policyId === p.id ? 'select-row on' : 'select-row'}
                  onClick={() => {
                    setPolicyId(p.id)
                    if (errors.policyId)
                      setErrors((s) => ({ ...s, policyId: undefined }))
                    setPickerOpen(false)
                  }}
                >
                  <Tile icon={p.icon} tone={p.tone} />
                  <span className="grow" style={{ textAlign: 'left' }}>
                    <span className="select-row__label">{p.id}</span>
                    <span className="select-row__value">{p.name}</span>
                  </span>
                  <span className={policyId === p.id ? 'radio on' : 'radio'}>
                    {policyId === p.id && <i />}
                  </span>
                </button>
              ))}
            </div>
          )}
          <Button
            variant="ghost"
            block
            className="mt-16"
            onClick={() => setPickerOpen(false)}
          >
            Close
          </Button>
        </div>
      </Sheet>
    </div>
  )
}
