import type { RefObject } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import { AnimatedBeam } from '../components/magic-ui/AnimatedBeam'

gsap.registerPlugin(useGSAP, ScrollTrigger)

export default function DesktopMotion({ root }: { root: RefObject<HTMLDivElement> }) {
  useGSAP(() => {
    const select = gsap.utils.selector(root)
    const [track] = select('[data-story-track]')
    const [stage] = select('[data-story-stage]')
    const beats = select('[data-story-beat]')
    if (!track || !stage || !beats.length) return

    if (window.scrollY < 80 && performance.now() < 750) {
      gsap.fromTo(select('[data-hero-line]'), { y: 14 }, { y: 0, stagger: .08, duration: .36, clearProps: 'transform' })
      gsap.fromTo(select('[data-hero-frame]'), { scale: .98 }, { scale: 1, duration: .45, clearProps: 'transform' })
    }

    const indicator = { progress: 0 }
    function mark() {
      const current = Math.min(beats.length - 1, Math.floor(indicator.progress * beats.length))
      beats.forEach((beat, index) => beat.toggleAttribute('data-current', index === current))
    }
    const media = gsap.matchMedia()
    media.add('(min-width: 1024px) and (min-height: 720px) and (prefers-reduced-motion: no-preference)', () => {
      const [hero] = select('.showcase-hero')
      gsap.to(select('[data-hero-scroll]'), {
        y: 24, scale: 1.03, ease: 'none',
        scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom top', scrub: true },
      })
      if (stage.clientHeight > window.innerHeight - 100 || track.getBoundingClientRect().top < window.innerHeight) return
      track.setAttribute('data-enhanced', '')
      mark()
      gsap.to(indicator, {
        progress: 1,
        ease: 'none',
        onUpdate: mark,
        scrollTrigger: {
          trigger: track,
          start: 'top 76px',
          end: '+=100%',
          pin: stage,
          pinSpacing: false,
          scrub: .4,
          invalidateOnRefresh: true,
        },
      })
      return () => {
        track.removeAttribute('data-enhanced')
        beats.forEach((beat) => beat.removeAttribute('data-current'))
      }
    })
    return () => media.revert()
  }, { scope: root })
  return <AnimatedBeam root={root} />
}
