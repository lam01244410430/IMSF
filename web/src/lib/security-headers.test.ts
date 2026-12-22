import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('web security headers', () => {
  it('configures baseline browser hardening headers for every route', () => {
    const config = JSON.parse(readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8')) as {
      headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>
    }
    const route = config.headers?.find((entry) => entry.source === '/(.*)')
    expect(route).toBeDefined()
    const headers = new Map(route!.headers.map((header) => [header.key, header.value]))
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(headers.get('X-Frame-Options')).toBe('DENY')
    expect(headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
    expect(headers.get('Permissions-Policy')).toBe(
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=()',
    )
  })

  it('locks scripts to self plus the exact hash of the pre-paint theme script', () => {
    const config = JSON.parse(readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8')) as {
      headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>
    }
    const headers = new Map(
      config.headers?.find((entry) => entry.source === '/(.*)')!.headers.map((header) => [header.key, header.value]),
    )
    const csp = headers.get('Content-Security-Policy')
    expect(csp).toBeDefined()
    const directives = new Map(
      csp!.split(';').map((part) => {
        const [name, ...tokens] = part.trim().split(/\s+/)
        return [name, tokens.join(' ')]
      }),
    )
    expect(directives.get('default-src')).toBe("'self'")
    expect(directives.get('connect-src')).toBe("'self'")
    expect(directives.get('object-src')).toBe("'none'")
    expect(directives.get('base-uri')).toBe("'self'")
    expect(directives.get('form-action')).toBe("'self'")
    expect(directives.get('frame-ancestors')).toBe("'none'")

    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8')
    const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/)?.[1]
    expect(inlineScript).toContain("localStorage.getItem('imsf.theme')")
    const digest = createHash('sha256').update(inlineScript!).digest('base64')
    const scriptSrc = directives.get('script-src') ?? ''
    expect(scriptSrc).toContain("'self'")
    expect(scriptSrc).toContain(`'sha256-${digest}'`)
    expect(scriptSrc).not.toContain("'unsafe-inline'")
  })
})
