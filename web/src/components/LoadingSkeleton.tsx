import { useRef, type ReactNode } from 'react'
import { useInView } from 'motion/react'

export function SkeletonRegion({ label, className, children }: {
  label: string; className: string; children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref)
  return (
    <div ref={typeof IntersectionObserver === 'undefined' ? undefined : ref} className={className} role="status" aria-label={label} data-active={inView}>
      {children}
    </div>
  )
}

export function LoadingSkeleton({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <SkeletonRegion label={label} className="app-skeleton">
      {Array.from({ length: rows }, (_, index) => <span key={index} aria-hidden="true" />)}
    </SkeletonRegion>
  )
}
