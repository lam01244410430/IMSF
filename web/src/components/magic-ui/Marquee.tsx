import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useInView } from 'motion/react'
import { useMotionPreference } from '../../lib/motion-preference'

// Magic UI: https://magicui.design/docs/components/marquee (MIT; see LICENSE.md)
export function Marquee({ children, clone, pause, play }: {
  children: ReactNode
  clone: ReactNode
  pause: string
  play: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref)
  const reduce = useMotionPreference()
  const [stopped, setStopped] = useState(false)
  const [visible, setVisible] = useState(!document.hidden)
  useEffect(() => {
    function sync() { setVisible(!document.hidden) }
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])
  return (
    <div ref={ref} className="showcase-marquee" data-static={stopped || !!reduce} data-running={inView && visible}>
      {!reduce && <button type="button" className="showcase-button showcase-marquee-control" onClick={() => setStopped(!stopped)}>{stopped ? play : pause}</button>}
      <div className="showcase-marquee-window">
        <div className="showcase-marquee-track">
          {reduce || stopped
            ? <div className="showcase-recipe-grid">{children}</div>
            : <div className="showcase-recipe-grid" role="list">{clone}</div>}
          {!reduce && !stopped && <div className="showcase-recipe-grid" aria-hidden="true">{clone}</div>}
        </div>
      </div>
    </div>
  )
}
