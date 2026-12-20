import type { ReactNode } from 'react'
import { useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'

// Magic UI: https://magicui.design/docs/components/bento-grid (MIT; see LICENSE.md)
export function BentoGrid({ children }: { children: ReactNode }) {
  return <div className="landing-bento">{children}</div>
}

export function BentoCard({
  number,
  name,
  description,
  children,
}: {
  number?: string
  name: string
  description: string
  children: ReactNode
}) {
  const reduceMotion = useReducedMotion()
  return (
    <m.article
      className="landing-bento-card"
      whileHover={reduceMotion ? undefined : { y: -3 }}
      transition={{ duration: 0.18 }}
    >
      {number && <span className="landing-bento-number" aria-hidden="true">{number}</span>}
      <div className="feature-text">
        <h2>{name}</h2>
        <p>{description}</p>
      </div>
      {children}
    </m.article>
  )
}
