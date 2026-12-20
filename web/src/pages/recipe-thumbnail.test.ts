import { describe, expect, it } from 'vitest'
import { recipeThumbnail } from './recipe-thumbnail'

describe('landing recipe thumbnails', () => {
  it('uses the same-origin optimizer with the chosen size for supported sources', () => {
    const original = 'https://i3r.meishitx.com/atta/recipe/cover.jpg?x-oss-process=style/p500'
    const url = new URL(recipeThumbnail(original, 256)!, 'https://imsf.example')
    expect(url.pathname).toBe('/_vercel/image')
    expect(url.searchParams.get('url')).toBe(original)
    expect(url.searchParams.get('w')).toBe('256')
    expect(url.searchParams.get('q')).toBe('65')
    expect(recipeThumbnail(original, 320)).toContain('&w=320&')
  })

  it('keeps local covers but never submits other origins or paths to the optimizer', () => {
    expect(recipeThumbnail('/recipe-thumbnails/cover.webp', 256)).toBe('/recipe-thumbnails/cover.webp')
    for (const cover of [
      '//example.com/cover.jpg', '/\\example.com/cover.jpg', 'https://example.com/cover.jpg',
      'http://monngonmoingay.com/wp-content/uploads/cover.jpg',
      'https://monngonmoingay.com/other/cover.jpg', 'https://monngonmoingay.com:8080/wp-content/uploads/cover.jpg',
    ]) expect(recipeThumbnail(cover, 256)).toBeNull()
  })
})
