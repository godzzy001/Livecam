import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  AtSign,
  BadgeCheck,
  Banknote,
  Baby,
  Bell,
  Bike,
  Bookmark,
  Briefcase,
  Building2,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  ClipboardList,
  Clock,
  Coffee,
  CreditCard,
  Dog,
  Download,
  Dumbbell,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  Flag,
  FolderInput,
  Fingerprint,
  Gift,
  Globe,
  Handshake,
  Headphones,
  Heart,
  HelpCircle,
  Home,
  ImagePlus,
  Inbox,
  Info,
  KeyRound,
  Landmark,
  Laptop,
  LifeBuoy,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  Monitor,
  MoreHorizontal,
  Package,
  Pencil,
  Percent,
  Phone,
  Plane,
  Play,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Send,
  Settings,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Star,
  Stethoscope,
  ThumbsUp,
  Timer,
  Trash2,
  TrendingUp,
  Umbrella,
  Upload,
  User,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react'

export const cx = (...parts) => parts.filter(Boolean).join(' ')

/* ------------------------------------------------------------
   Central icon registry — screens reference icons by name so
   data files stay plain JSON-ish objects.
   ------------------------------------------------------------ */
export const ICONS = {
  home: Home,
  monitor: Monitor,
  plane: Plane,
  stethoscope: Stethoscope,
  'shield-check': ShieldCheck,
  heart: Heart,
  car: Car,
  shield: Shield,
  move: FolderInput,
  'file-check': FileCheck2,
  'file-text': FileText,
  card: CreditCard,
  clock: Clock,
  gift: Gift,
  'badge-check': BadgeCheck,
  refresh: RefreshCw,
  users: Users,
  user: User,
  bell: Bell,
  search: Search,
  sliders: SlidersHorizontal,
  filter: SlidersHorizontal,
  'arrow-right': ArrowRight,
  'arrow-left': ArrowLeft,
  'chevron-right': ChevronRight,
  'chevron-left': ChevronLeft,
  'chevron-down': ChevronDown,
  plus: Plus,
  x: X,
  check: Check,
  'check-circle': CheckCircle2,
  'circle-check': CircleCheck,
  alert: AlertTriangle,
  'circle-alert': CircleAlert,
  info: Info,
  phone: Phone,
  mail: Mail,
  message: MessageCircle,
  chat: MessageCircle,
  send: Send,
  receipt: Receipt,
  trash: Trash2,
  edit: Pencil,
  eye: Eye,
  'eye-off': EyeOff,
  logout: LogOut,
  settings: Settings,
  star: Star,
  sparkles: Sparkles,
  snowflake: Snowflake,
  external: ExternalLink,
  calendar: Calendar,
  download: Download,
  lock: Lock,
  map: MapPin,
  help: HelpCircle,
  'life-buoy': LifeBuoy,
  headphones: Headphones,
  trending: TrendingUp,
  laptop: Laptop,
  package: Package,
  briefcase: Briefcase,
  wallet: Wallet,
  loader: Loader2,
  building: Building2,
  key: KeyRound,
  fingerprint: Fingerprint,
  zap: Zap,
  clipboard: ClipboardList,
  landmark: Landmark,
  handshake: Handshake,
  thumbs: ThumbsUp,
  globe: Globe,
  umbrella: Umbrella,
  dumbbell: Dumbbell,
  bike: Bike,
  play: Play,
  more: MoreHorizontal,
  bookmark: Bookmark,
  flag: Flag,
  timer: Timer,
  percent: Percent,
  banknote: Banknote,
  at: AtSign,
  link: Link2,
  upload: Upload,
  image: ImagePlus,
  inbox: Inbox,
  baby: Baby,
  dog: Dog,
  coffee: Coffee,
}

export function Icon({ name, size = 22, strokeWidth = 2, className, ...rest }) {
  const C = ICONS[name] || HelpCircle
  return (
    <C
      size={size}
      strokeWidth={strokeWidth}
      className={className}
      aria-hidden="true"
      {...rest}
    />
  )
}

/* ------------------------------------------------------------
   Button
   ------------------------------------------------------------ */
export function Button({
  variant = 'primary',
  size,
  block,
  loading,
  icon,
  iconRight,
  className,
  children,
  disabled,
  ...rest
}) {
  return (
    <button
      type="button"
      className={cx(
        'btn',
        `btn--${variant}`,
        size && `btn--${size}`,
        block && 'btn--block',
        className,
      )}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? (
        <span className={cx('spinner', variant !== 'primary' && 'spinner--blue')} />
      ) : (
        icon && <Icon name={icon} size={size === 'sm' ? 15 : 18} strokeWidth={2.2} />
      )}
      {children}
      {!loading && iconRight && (
        <Icon name={iconRight} size={size === 'sm' ? 15 : 18} strokeWidth={2.2} />
      )}
    </button>
  )
}

/* ------------------------------------------------------------
   Icon button
   ------------------------------------------------------------ */
export function IconButton({
  icon,
  tone = 'plain',
  size,
  dot,
  className,
  label,
  ...rest
}) {
  return (
    <button
      type="button"
      aria-label={label || icon}
      className={cx(
        'icon-btn',
        tone !== 'plain' && `icon-btn--${tone}`,
        size && `icon-btn--${size}`,
        className,
      )}
      {...rest}
    >
      <Icon name={icon} size={size === 'sm' ? 16 : 20} strokeWidth={2.1} />
      {dot && <span className="icon-btn__dot" />}
    </button>
  )
}

/* ------------------------------------------------------------
   Rounded icon tile
   ------------------------------------------------------------ */
export function Tile({ icon, tone = 'blue', size = 'md', className }) {
  return (
    <span className={cx('tile', `tile--${tone}`, size === 'lg' && 'tile--lg', className)}>
      <Icon name={icon} size={size === 'lg' ? 24 : 21} strokeWidth={2.1} />
    </span>
  )
}

/* ------------------------------------------------------------
   Section heading with trailing action
   ------------------------------------------------------------ */
export function SectionHead({ title, action, onAction, className }) {
  return (
    <div className={cx('section-head', className)}>
      <h2>{title}</h2>
      {action && (
        <button type="button" className="section-head__link" onClick={onAction}>
          {action}
          <Icon name="chevron-right" size={14} strokeWidth={2.6} />
        </button>
      )}
    </div>
  )
}

/* ------------------------------------------------------------
   Status badge
   ------------------------------------------------------------ */
export function Badge({ tone = 'neutral', icon, children }) {
  return (
    <span className={cx('badge', `badge--${tone}`)}>
      {icon && <Icon name={icon} size={12} strokeWidth={2.6} />}
      {children}
    </span>
  )
}

export const statusTone = (status) => {
  const s = String(status || '').toLowerCase()
  if (['active', 'paid', 'approved', 'completed'].includes(s)) return 'active'
  if (['expiring', 'in review', 'assessment', 'verification', 'settlement', 'submitted', 'review'].includes(s))
    return s === 'expiring' ? 'expiring' : 'review'
  if (['expired', 'failed', 'rejected', 'cancelled'].includes(s)) return 'expired'
  if (s === 'refunded') return 'refunded'
  return 'neutral'
}

/* ------------------------------------------------------------
   Avatar with initials fallback
   ------------------------------------------------------------ */
export function Avatar({ src, name = '', size = 44, ring, className }) {
  const [failed, setFailed] = useState(false)
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        width={size}
        height={size}
        className={cx('avatar', ring && 'avatar--ring', className)}
        style={{ width: size, height: size }}
        onError={() => setFailed(true)}
      />
    )
  }
  return (
    <span
      className={cx('avatar-fb', ring && 'avatar--ring', className)}
      style={{ width: size, height: size, fontSize: size * 0.36 }}
    >
      {initials || 'V'}
    </span>
  )
}

/* ------------------------------------------------------------
   Form field wrapper
   ------------------------------------------------------------ */
export function Field({ label, error, hint, icon, area, id, children, className }) {
  return (
    <div className={cx('field', className)}>
      {label && (
        <label htmlFor={id} style={{ display: 'block' }}>
          {label}
        </label>
      )}
      <div className={cx('field__box', area && 'field__box--area', error && 'is-error')}>
        {icon && <Icon name={icon} size={18} strokeWidth={2.1} />}
        {children}
      </div>
      {error ? (
        <span className="field__error">
          <Icon name="alert" size={13} strokeWidth={2.6} />
          {error}
        </span>
      ) : hint ? (
        <span className="field__hint">{hint}</span>
      ) : null}
    </div>
  )
}

export function PasswordField({ label, hint, error, ...rest }) {
  const [show, setShow] = useState(false)
  return (
    <Field label={label} hint={hint} error={error} icon="lock">
      <input type={show ? 'text' : 'password'} {...rest} />
      <button
        type="button"
        className="field__eye"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? 'Hide password' : 'Show password'}
      >
        <Icon name={show ? 'eye-off' : 'eye'} size={18} />
      </button>
    </Field>
  )
}

/* ------------------------------------------------------------
   Switch / segmented control / chips
   ------------------------------------------------------------ */
export function Switch({ on, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={cx('switch', on && 'on')}
      onClick={onChange}
    >
      <i />
    </button>
  )
}

export function Segmented({ options, value, onChange }) {
  return (
    <div className="seg" role="tablist">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="tab"
          aria-selected={value === opt.value}
          className={cx(value === opt.value && 'active')}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}

export function Chip({ active, children, ...rest }) {
  return (
    <button type="button" className={cx('chip', active && 'active')} {...rest}>
      {children}
    </button>
  )
}

/* ------------------------------------------------------------
   Skeletons + loading hook
   ------------------------------------------------------------ */
export function Skeleton({ w = '100%', h = 16, r = 12, className, style }) {
  return (
    <span
      className={cx('skel', className)}
      style={{ width: w, height: h, borderRadius: r, display: 'block', ...style }}
    />
  )
}

const loadedKeys = new Set()

export function useLoading(delay = 650, key = 'default') {
  /* Loading states only show the first time a screen is visited in
     this session — switching tabs back and forth stays instant. */
  const [loading, setLoading] = useState(() => !loadedKeys.has(key))
  useEffect(() => {
    if (!loading) return
    const t = setTimeout(() => {
      loadedKeys.add(key)
      setLoading(false)
    }, delay)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return loading
}

/* ------------------------------------------------------------
   Empty state
   ------------------------------------------------------------ */
export function EmptyState({ icon = 'inbox', title, text, action }) {
  return (
    <div className="empty fade-in">
      <span className="empty__icon">
        <Icon name={icon} size={32} strokeWidth={1.9} />
      </span>
      <span className="empty__title">{title}</span>
      {text && <span className="empty__text">{text}</span>}
      {action && <div className="mt-16">{action}</div>}
    </div>
  )
}

/* ------------------------------------------------------------
   Bottom sheet / dialog
   ------------------------------------------------------------ */
export function Sheet({ open, onClose, center, children, className }) {
  if (!open) return null
  return (
    <div
      className={cx('modal-veil', center && 'modal-veil--center')}
      onClick={onClose}
      role="presentation"
    >
      <div
        className={cx(!center && 'sheet', center && 'dialog', className)}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        {children}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------
   Small helpers
   ------------------------------------------------------------ */
export function Stars({ value, size = 14 }) {
  return (
    <span className="row gap-6" style={{ color: '#f5a623' }}>
      <Icon name="star" size={size} strokeWidth={2} fill="currentColor" />
      <span style={{ fontWeight: 800, fontSize: 13, color: 'var(--ink)' }}>
        {Number(value).toFixed(1)}
      </span>
    </span>
  )
}

export function Money({ value, className, prefix = '$' }) {
  return (
    <span className={className}>
      {prefix}
      {Number(value).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}
    </span>
  )
}
