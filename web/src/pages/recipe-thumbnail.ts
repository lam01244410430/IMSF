const coverPaths: Readonly<Record<string, string>> = {
  'monngonmoingay.com': '/wp-content/uploads/',
  'i3r.meishitx.com': '/atta/recipe/',
}

export function recipeThumbnail(cover: string, width: 256 | 320): string | null {
  if (cover.startsWith('/') && !cover.startsWith('//') && !cover.includes('\\')) return cover
  try {
    const url = new URL(cover)
    const path = Object.hasOwn(coverPaths, url.hostname) ? coverPaths[url.hostname] : undefined
    if (url.protocol !== 'https:' || url.port || url.username || url.password || !path || !url.pathname.startsWith(path)) return null
    return `/_vercel/image?url=${encodeURIComponent(url.href)}&w=${width}&q=65`
  } catch {
    return null
  }
}
