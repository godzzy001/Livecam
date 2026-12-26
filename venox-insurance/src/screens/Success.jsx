import { AppBar } from '../components/chrome.jsx'
import { Button, Icon, Tile } from '../components/ui.jsx'
import { useNav } from '../lib/nav.jsx'
import { useStore } from '../lib/store.jsx'

/**
 * Purchase success — confirmation with the freshly issued policy.
 */
export default function Success({ params }) {
  const { policies, toast } = useStore()
  const { push, goTab, reset } = useNav()

  const policy = policies.find((p) => p.id === params?.policyId) || policies[0]

  function viewPolicy() {
    reset()
    push('policyDetail', { id: policy.id })
  }

  return (
    <div className="screen screen--pushed screen--plain">
      <AppBar title="Payment successful" onBack={() => goTab('home')} />

      <div className="screen__inner success">
        <span className="success__halo">
          <span className="success__check">
            <Icon name="check" size={40} strokeWidth={3.4} />
          </span>
        </span>

        <h1 className="success__title">You’re covered!</h1>
        <p className="success__sub">
          Your {policy.name} policy is active. Digital proof of cover is already in
          your wallet.
        </p>

        <div className="success__policy">
          <div className="row gap-12">
            <Tile icon={policy.icon} tone={policy.tone} />
            <div className="grow">
              <div className="row-item__title">{policy.name}</div>
              <div className="row-item__sub">{policy.tier}</div>
            </div>
            <span className="badge badge--active">Active</span>
          </div>

          <div className="divider mt-16" />

          <div className="row between mt-12">
            <div className="kv">
              <span className="kv__k">Policy number</span>
              <span className="kv__v">{policy.id}</span>
            </div>
            <div className="kv" style={{ alignItems: 'flex-end' }}>
              <span className="kv__k">Cover limit</span>
              <span className="kv__v">${policy.coverage.toLocaleString()}</span>
            </div>
          </div>
          <div className="row between mt-16">
            <div className="kv">
              <span className="kv__k">Premium paid</span>
              <span className="kv__v">${policy.premium.toFixed(2)}</span>
            </div>
            <div className="kv" style={{ alignItems: 'flex-end' }}>
              <span className="kv__k">Renews on</span>
              <span className="kv__v">{policy.expiresOn}</span>
            </div>
          </div>
        </div>

        <div className="success__receipt">
          <Icon name="mail" size={16} strokeWidth={2.2} />
          Receipt sent to your registered email address
        </div>

        <div className="stack gap-12 mt-24" style={{ width: '100%' }}>
          <Button block size="lg" iconRight="arrow-right" onClick={viewPolicy}>
            View Policy
          </Button>
          <Button variant="tint" block size="lg" onClick={() => goTab('home')}>
            Back to Home
          </Button>
          <button
            type="button"
            className="linklike center"
            style={{ marginTop: 6 }}
            onClick={() => {
              toast('Receipt downloaded to your device', 'success')
            }}
          >
            Download receipt
          </button>
        </div>
      </div>
    </div>
  )
}
