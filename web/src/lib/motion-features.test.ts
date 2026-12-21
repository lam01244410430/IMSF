import { describe, expect, it } from 'vitest'
import { loadMaxMotionFeatures, loadMotionFeatures } from './load-motion-features'

describe('motion feature loaders', () => {
  it('loads domAnimation features lazily', async () => {
    const features = await loadMotionFeatures()
    expect(typeof features.renderer).toBe('function')
  })

  it('loads domMax features lazily', async () => {
    const features = await loadMaxMotionFeatures()
    expect(typeof features.renderer).toBe('function')
  })
})
