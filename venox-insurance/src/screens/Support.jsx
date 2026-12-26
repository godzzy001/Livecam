import { useEffect, useRef, useState } from 'react'
import { AppBar } from '../components/chrome.jsx'
import {
  Avatar,
  Button,
  Chip,
  EmptyState,
  Icon,
  Skeleton,
  Tile,
  cx,
  useLoading,
} from '../components/ui.jsx'
import { useNav } from '../lib/nav.jsx'
import { AGENTS, CHAT_REPLIES, CHAT_SEED, FAQS, SUPPORT_TOPICS } from '../lib/seed.js'
import { useStore } from '../lib/store.jsx'

const QUICK = [
  'How do I file a claim?',
  'When does my policy renew?',
  'Change my payment method',
]

/**
 * Customer support — live chat with a support agent (canned but
 * contextual replies), quick topics and a searchable FAQ accordion.
 */
export default function Support() {
  const { toast } = useStore()
  const { back, push } = useNav()
  const loading = useLoading(600, 'support')

  const [tab, setTab] = useState('chat')
  const [topic, setTopic] = useState('all')
  const [query, setQuery] = useState('')
  const [openFaq, setOpenFaq] = useState(null)
  const [typing, setTyping] = useState(false)
  const [messages, setMessages] = useState(CHAT_SEED)
  const [draft, setDraft] = useState('')
  const [replyIdx, setReplyIdx] = useState(0)

  const scrollRef = useRef(null)
  const timers = useRef([])

  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, typing])

  const faqs = FAQS.filter((f) => {
    const matchesTopic = topic === 'all' || f.topic === topic
    const q = query.trim().toLowerCase()
    const matchesQuery = !q || f.q.toLowerCase().includes(q) || f.a.toLowerCase().includes(q)
    return matchesTopic && matchesQuery
  })

  function send(text) {
    const value = (text ?? draft).trim()
    if (!value || typing) return
    const now = new Date().toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
    })
    setMessages((m) => [...m, { id: `u${Date.now()}`, from: 'user', text: value, time: now }])
    setDraft('')

    setTyping(true)
    const t1 = setTimeout(() => {
      const reply = CHAT_REPLIES[replyIdx % CHAT_REPLIES.length]
      setReplyIdx((i) => i + 1)
      setMessages((m) => [
        ...m,
        {
          id: `a${Date.now()}`,
          from: 'agent',
          name: 'Maria Gonzalez',
          text: reply,
          time: new Date().toLocaleTimeString('en-GB', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        },
      ])
      setTyping(false)
    }, 1400)
    timers.current.push(t1)
  }

  return (
    <div className="screen screen--pushed">
      <AppBar
        title="Help & Support"
        back
        onBack={back}
        action={
          <button
            type="button"
            className="icon-btn"
            aria-label="Call support"
            onClick={() => toast('Calling +1 (415) 555-0100…', 'info')}
          >
            <Icon name="phone" size={18} strokeWidth={2.1} />
          </button>
        }
      />

      <div className="screen__inner">
        <SegmentedTabs value={tab} onChange={setTab} />

        {tab === 'chat' ? (
          <>
            {/* ---------- Agent header ---------- */}
            <div className="agent-head mt-16">
              <Avatar name="Maria Gonzalez" size={46} ring />
              <div className="grow">
                <div className="row-item__title">Maria Gonzalez</div>
                <div className="row-item__sub row gap-6" style={{ marginTop: 3 }}>
                  <span className="online-dot" /> Support agent · Online
                </div>
              </div>
              <Tile icon="headphones" tone="mint" />
            </div>

            {/* ---------- Chat transcript ---------- */}
            <div className="chat" ref={scrollRef}>
              <div className="chat__day">Today</div>
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={cx('msg', m.from === 'user' ? 'msg--me' : 'msg--them')}
                >
                  {m.from === 'agent' && (
                    <Avatar name={m.name || 'Agent'} size={28} className="msg__av" />
                  )}
                  <span className="msg__bubble">
                    {m.text}
                    <span className="msg__time">{m.time}</span>
                  </span>
                </div>
              ))}

              {typing && (
                <div className="msg msg--them">
                  <Avatar name="Maria Gonzalez" size={28} className="msg__av" />
                  <span className="msg__bubble msg__bubble--typing">
                    <i />
                    <i />
                    <i />
                  </span>
                </div>
              )}
            </div>

            {/* ---------- Quick replies ---------- */}
            <div className="chip-row mt-12">
              {QUICK.map((q) => (
                <Chip key={q} onClick={() => send(q)} disabled={typing}>
                  {q}
                </Chip>
              ))}
            </div>

            {/* ---------- Composer ---------- */}
            <div className="composer">
              <input
                value={draft}
                placeholder="Type a message…"
                aria-label="Message"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') send()
                }}
              />
              <button
                type="button"
                className="composer__attach"
                aria-label="Attach file"
                onClick={() => toast('Attachment picker opened', 'info')}
              >
                <Icon name="image" size={18} strokeWidth={2.1} />
              </button>
              <button
                type="button"
                className="composer__send"
                aria-label="Send message"
                disabled={!draft.trim() || typing}
                onClick={() => send()}
              >
                <Icon name="send" size={17} strokeWidth={2.3} />
              </button>
            </div>
          </>
        ) : (
          <>
            {/* ---------- FAQ ---------- */}
            <div className="search mt-16">
              <Icon name="search" size={19} strokeWidth={2.2} />
              <input
                type="search"
                placeholder="Search help articles…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search FAQs"
              />
              {query && (
                <button
                  type="button"
                  className="field__eye"
                  aria-label="Clear search"
                  onClick={() => setQuery('')}
                >
                  <Icon name="x" size={17} />
                </button>
              )}
            </div>

            <div className="chip-row mt-14">
              <Chip active={topic === 'all'} onClick={() => setTopic('all')}>
                All
              </Chip>
              {SUPPORT_TOPICS.map((t) => (
                <Chip key={t.id} active={topic === t.id} onClick={() => setTopic(t.id)}>
                  {t.label}
                </Chip>
              ))}
            </div>

            {loading ? (
              <div className="mt-16">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="faq" aria-hidden="true">
                    <Skeleton w="82%" h={15} />
                    <Skeleton w="100%" h={12} className="mt-10" />
                  </div>
                ))}
              </div>
            ) : faqs.length === 0 ? (
              <EmptyState
                icon="help"
                title="No articles found"
                text={`Nothing matches “${query}”. Try different words or chat with our team.`}
                action={
                  <Button onClick={() => setTab('chat')}>Chat with support</Button>
                }
              />
            ) : (
              <ul className="faq-list mt-16">
                {faqs.map((f) => {
                  const open = openFaq === f.id
                  return (
                    <li key={f.id} className={cx('faq', open && 'open')}>
                      <button
                        type="button"
                        className="faq__q"
                        aria-expanded={open}
                        onClick={() => setOpenFaq(open ? null : f.id)}
                      >
                        <span>{f.q}</span>
                        <Icon name="chevron-down" size={18} strokeWidth={2.4} />
                      </button>
                      {open && <p className="faq__a">{f.a}</p>}
                    </li>
                  )
                })}
              </ul>
            )}

            {/* ---------- Contact channels ---------- */}
            <h2 className="block-title mt-24">Other ways to reach us</h2>
            <div className="stack gap-10 mt-12">
              {[
                { icon: 'phone', title: 'Call us', sub: '+1 (415) 555-0100 · 24/7' },
                { icon: 'mail', title: 'Email', sub: 'help@venox.app · replies in 4h' },
                { icon: 'message', title: 'Live chat', sub: 'Average wait under 2 min' },
              ].map((c) => (
                <button
                  key={c.title}
                  type="button"
                  className="select-row"
                  style={{ marginTop: 0 }}
                  onClick={() => {
                    if (c.title === 'Live chat') setTab('chat')
                    else toast(`${c.title}: ${c.sub}`, 'info')
                  }}
                >
                  <span className="select-row__ph" style={{ color: 'var(--blue)' }}>
                    <Icon name={c.icon} size={19} strokeWidth={2.1} />
                  </span>
                  <span className="grow" style={{ textAlign: 'left' }}>
                    <span className="select-row__value" style={{ marginTop: 0 }}>
                      {c.title}
                    </span>
                    <span className="select-row__label" style={{ marginTop: 3 }}>
                      {c.sub}
                    </span>
                  </span>
                  <Icon name="chevron-right" size={18} strokeWidth={2.4} />
                </button>
              ))}
            </div>

            <Button
              variant="tint"
              block
              size="lg"
              className="mt-20"
              icon="file-check"
              onClick={() => push('claimSubmit')}
            >
              File a claim instead
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

function SegmentedTabs({ value, onChange }) {
  return (
    <div className="seg mt-8" role="tablist">
      <button
        type="button"
        role="tab"
        aria-selected={value === 'chat'}
        className={value === 'chat' ? 'active' : ''}
        onClick={() => onChange('chat')}
      >
        Live chat
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={value === 'faq'}
        className={value === 'faq' ? 'active' : ''}
        onClick={() => onChange('faq')}
      >
        FAQ & articles
      </button>
    </div>
  )
}
