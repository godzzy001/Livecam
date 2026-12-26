import { useRef, useState } from 'react'
import { AppBar } from '../components/chrome.jsx'
import { Avatar, Button, Field, Icon, Tile } from '../components/ui.jsx'
import { useNav } from '../lib/nav.jsx'
import { useStore } from '../lib/store.jsx'

/**
 * Edit profile — update identity and contact details with
 * validation, avatar upload preview and a save state.
 */
export default function EditProfile() {
  const { user, updateProfile, uploadAvatar, toast } = useStore()
  const { back } = useNav()

  const [form, setForm] = useState({
    name: user?.name || '',
    email: user?.email || '',
    phone: user?.phone || '',
    dob: user?.dob || '',
    address: user?.address || '',
  })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(user?.avatar || null)
  const [avatarFile, setAvatarFile] = useState(null)
  const fileRef = useRef(null)

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }))
    if (errors[key]) setErrors((s) => ({ ...s, [key]: undefined }))
  }

  function pickAvatar(e) {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      toast('Please choose an image file', 'error')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      toast('Image must be under 5 MB', 'error')
      return
    }
    setPreview(URL.createObjectURL(file))
    setAvatarFile(file)
    toast('Photo updated — save to apply', 'info')
    e.target.value = ''
  }

  async function save() {
    const next = {}
    if (!form.name.trim()) next.name = 'Name cannot be empty'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))
      next.email = 'Enter a valid email address'
    if (form.phone && form.phone.replace(/\D/g, '').length < 7)
      next.phone = 'Enter a valid phone number'
    setErrors(next)
    if (Object.keys(next).length) {
      toast('Please fix the highlighted fields', 'error')
      return
    }

    setBusy(true)
    let avatarUrl = user?.avatar || null
    if (avatarFile) {
      const uploaded = await uploadAvatar(avatarFile)
      if (!uploaded.ok) {
        setBusy(false)
        toast(uploaded.error || 'Could not upload your photo', 'error')
        return
      }
      avatarUrl = uploaded.url
      setAvatarFile(null)
    }
    const res = await updateProfile({
      ...form,
      name: form.name.trim(),
      email: form.email.trim().toLowerCase(),
      ...(avatarUrl ? { avatar: avatarUrl } : {}),
    })
    setBusy(false)
    if (!res.ok) {
      toast(res.error || 'Could not save your profile', 'error')
      return
    }
    toast('Profile updated successfully')
    back()
  }

  return (
    <div className="screen screen--pushed">
      <AppBar
        title="Edit Profile"
        back
        onBack={back}
        action={
          <span className="appbar__side">
            <button
              type="button"
              className="icon-btn"
              aria-label="Discard changes"
              onClick={() => {
                setForm({
                  name: user?.name || '',
                  email: user?.email || '',
                  phone: user?.phone || '',
                  dob: user?.dob || '',
                  address: user?.address || '',
                })
                setErrors({})
                setPreview(user?.avatar || null)
                setAvatarFile(null)
                toast('Changes discarded', 'info')
              }}
            >
              <Icon name="refresh" size={18} strokeWidth={2.2} />
            </button>
          </span>
        }
      />

      <div className="screen__inner">
        {/* ---------- Avatar ---------- */}
        <div className="avatar-edit">
          <div className="avatar-edit__frame">
            <Avatar src={preview} name={form.name} size={92} />
            <button
              type="button"
              className="avatar-edit__cam"
              aria-label="Change photo"
              onClick={() => fileRef.current?.click()}
            >
              <Icon name="edit" size={15} strokeWidth={2.4} />
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={pickAvatar}
          />
          <button
            type="button"
            className="linklike mt-12"
            onClick={() => fileRef.current?.click()}
          >
            Change photo
          </button>
          <span className="field__hint" style={{ textAlign: 'center' }}>
            JPG or PNG · max 5 MB
          </span>
        </div>

        {/* ---------- Form ---------- */}
        <h2 className="block-title mt-24">Personal details</h2>
        <div className="stack gap-16 mt-12">
          <Field label="Full name" icon="user" error={errors.name}>
            <input
              autoComplete="name"
              placeholder="Peter Axelsen"
              value={form.name}
              onChange={set('name')}
            />
          </Field>

          <Field label="Email address" icon="at" error={errors.email}>
            <input
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={form.email}
              onChange={set('email')}
            />
          </Field>

          <Field label="Phone number" icon="phone" error={errors.phone}>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="+1 (415) 555-0134"
              value={form.phone}
              onChange={set('phone')}
            />
          </Field>

          <Field label="Date of birth" icon="calendar">
            <input
              type="date"
              value={form.dob}
              max={new Date().toISOString().slice(0, 10)}
              onChange={set('dob')}
            />
          </Field>

          <Field label="Home address" icon="map" area>
            <textarea
              placeholder="Street, city, postcode"
              value={form.address}
              onChange={set('address')}
            />
          </Field>
        </div>

        {/* ---------- Verification note ---------- */}
        <div className="reassure mt-24">
          <Tile icon="badge-check" tone="mint" />
          <div className="grow">
            <div className="row-item__title" style={{ fontSize: 14.5 }}>
              Identity verified
            </div>
            <div className="row-item__sub">
              Changing your name may require re-verification before filing claims.
            </div>
          </div>
        </div>

        <div className="stack gap-12 mt-24" style={{ paddingBottom: 30 }}>
          <Button block size="lg" loading={busy} onClick={save}>
            {busy ? 'Saving…' : 'Save changes'}
          </Button>
          <Button variant="ghost" block disabled={busy} onClick={back}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  )
}
