import { useState } from 'react'
import { Button, Icon } from '../components/ui.jsx'

/**
 * Onboarding — recreation of the reference design's first screen:
 * full-bleed portrait, floating brand badge, headline, CTA.
 */
export default function Onboarding({ onStart }) {
  const [imgFailed, setImgFailed] = useState(false)

  return (
    <div className="screen screen--flush onboard">
      <div className="onboard__media">
        {!imgFailed && (
          <img
            className="onboard__img"
            src="/img/d1.jpg"
            alt="A Venox customer"
            onError={() => setImgFailed(true)}
          />
        )}
      </div>
      <div className="onboard__fade" />

      <div className="onboard__panel">
        <span className="onboard__badge">
          <Icon name="home" size={30} strokeWidth={2.2} />
        </span>

        <h1 className="onboard__title">
          Do Insure And
          <br />
          Secure Your Future
        </h1>
        <p className="onboard__sub">
          Offers range of life plans and policies to help you protect your family
        </p>

        <Button block size="lg" className="onboard__cta" onClick={onStart}>
          Get Started
        </Button>
      </div>
    </div>
  )
}
