import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PageMotion } from '../components/PageMotion'
import {
  loadMaxMotionFeatures,
  loadMotionFeatures,
  markMotionFeaturesUnavailable,
  withStaticRenderingFallback,
} from './load-motion-features'

afterEach(() => {
  cleanup()
  delete document.documentElement.dataset.motionFeatures
})

describe('motion feature loaders', () => {
  it('loads domAnimation features lazily', async () => {
    const features = await loadMotionFeatures()
    expect(typeof features.renderer).toBe('function')
  })

  it('loads domMax features lazily', async () => {
    const features = await loadMaxMotionFeatures()
    expect(typeof features.renderer).toBe('function')
  })

  it('marks the static rendering fallback when a feature bundle fails', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    markMotionFeaturesUnavailable(new Error('missing chunk'))

    expect(document.documentElement.dataset.motionFeatures).toBe('unavailable')
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })

  it('marks critical page surfaces when LazyMotion feature loading rejects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const failingFeatures = () => withStaticRenderingFallback(
      Promise.reject(new Error('missing chunk')),
    )

    render(<PageMotion features={failingFeatures}><p>page content</p></PageMotion>)

    const surface = screen.getByText('page content').closest('[data-motion-fallback]')
    expect(surface).not.toBeNull()
    await waitFor(() => {
      expect(document.documentElement.dataset.motionFeatures).toBe('unavailable')
    })
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})
