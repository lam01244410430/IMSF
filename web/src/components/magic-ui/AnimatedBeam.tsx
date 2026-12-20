import { useEffect, type RefObject } from 'react'

// Magic UI: https://magicui.design/docs/components/animated-beam (MIT; see LICENSE.md)
export function AnimatedBeam({ root }: { root: RefObject<HTMLDivElement> }) {
  useEffect(() => {
    const container = root.current?.querySelector<HTMLElement>('[data-beam-container]')
    const source = container?.querySelector('[data-beam-source]')
    const targets = container?.querySelectorAll('[data-beam-target]')
    const beat = container?.closest('[data-story-beat]')
    if (!container || !source || !targets?.length || !beat) return
    let visible = false
    let active = false
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('class', 'showcase-beam')
    svg.setAttribute('aria-hidden', 'true')
    const beams = Array.from(targets, (target, index) => {
      const base = document.createElementNS(ns, 'path')
      base.setAttribute('data-base-path', '')
      const beam = document.createElementNS(ns, 'path')
      for (const path of [base, beam]) {
        path.setAttribute('fill', 'none')
        path.setAttribute('stroke', 'var(--im-accent-text)')
        path.setAttribute('stroke-width', path === base ? '1' : '2')
        svg.append(path)
      }
      beam.setAttribute('pathLength', '1')
      beam.setAttribute('stroke-dasharray', '.22 1')
      const animation = beam.animate([{ strokeDashoffset: .22 }, { strokeDashoffset: -1 }], {
        duration: 950, delay: index * 100, fill: 'both',
      })
      animation.pause()
      return { target, base, beam, animation }
    })
    function update() {
      if (!container || !source) return
      const box = container.getBoundingClientRect()
      const start = source.getBoundingClientRect()
      svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`)
      for (const { target, base, beam } of beams) {
        const end = target.getBoundingClientRect()
        const x1 = start.right - box.left
        const y1 = start.top + start.height / 2 - box.top
        const x2 = end.left - box.left
        const y2 = end.top + end.height / 2 - box.top
        const mid = (x1 + x2) / 2
        const d = `M ${x1},${y1} C ${mid},${y1} ${mid},${y2} ${x2},${y2}`
        base.setAttribute('d', d)
        beam.setAttribute('d', d)
      }
    }
    function sync() {
      const current = beat?.hasAttribute('data-current') ?? false
      if (active && !current) {
        beams.forEach(({ animation }) => { animation.pause(); animation.currentTime = 0 })
      }
      active = current
      svg.style.visibility = active ? 'visible' : 'hidden'
      for (const { animation } of beams) {
        if (!active || !visible || document.hidden) animation.pause()
        else if (animation.playState !== 'finished') animation.play()
      }
    }
    container.prepend(svg)
    const resize = new ResizeObserver(update)
    resize.observe(container)
    targets.forEach((target) => resize.observe(target))
    const intersection = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync() })
    intersection.observe(container)
    const observer = new MutationObserver(sync)
    observer.observe(beat, { attributes: true, attributeFilter: ['data-current'] })
    document.addEventListener('visibilitychange', sync)
    update()
    sync()
    return () => {
      document.removeEventListener('visibilitychange', sync)
      observer.disconnect()
      intersection.disconnect()
      resize.disconnect()
      beams.forEach(({ animation }) => animation.cancel())
      svg.remove()
    }
  }, [root])
  return null
}
