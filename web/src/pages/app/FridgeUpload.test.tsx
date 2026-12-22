import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FridgePage } from './Fridge'
import { UploadPage } from './Upload'
import { LanguageProvider } from '../../lib/LanguageProvider'

const HOUSEHOLD = {
  id: '11111111-1111-1111-1111-111111111111',
  name: '我家',
  default_currency: 'CNY',
  timezone: 'Asia/Shanghai',
  locale: 'zh-CN',
  created_at: null,
  role: 'owner',
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function fridgeItem(id: string, name: string, days_left: number | null) {
  return {
    id,
    household_id: HOUSEHOLD.id,
    receipt_id: null,
    receipt_line_id: null,
    raw_name: name,
    canonical_ingredient_id: null,
    quantity: 1,
    unit: '个',
    price: null,
    currency: 'CNY',
    storage_zone: 'fridge',
    added_date: '2026-11-20',
    auto_expiry_date: days_left === null ? null : '2026-11-22',
    status: 'fresh',
    consumed_at: null,
    created_at: null,
    updated_at: null,
    canonical_name: name,
    days_left,
  }
}

describe('FridgePage expiry chips', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.startsWith('/api/v2/households')) return Promise.resolve(jsonResponse([HOUSEHOLD]))
        if (url.startsWith('/api/v2/fridge')) {
          return Promise.resolve(
            jsonResponse([
              fridgeItem('i-expired', '牛奶', -2),
              fridgeItem('i-today', '鸡蛋', 0),
              fridgeItem('i-soon', '青菜', 2),
              fridgeItem('i-fresh', '大米', 10),
              fridgeItem('i-none', '盐', null),
            ]),
          )
        }
        return Promise.resolve(jsonResponse(null, 404))
      }),
    )
    window.localStorage.clear()
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('every chip carries icon + text, never colour alone', async () => {
    render(
      <MemoryRouter>
        <FridgePage />
      </MemoryRouter>,
    )
    // Expired, today, soon, fresh, no-expiry — all as text.
    expect(await screen.findByText('已过期 2 天')).toBeDefined()
    expect(screen.getByText('今天过期')).toBeDefined()
    expect(screen.getByText('还剩 2 天')).toBeDefined()
    expect(screen.getByText('还剩 10 天')).toBeDefined()
    expect(screen.getByText('无保质期')).toBeDefined()
    // Grouped by expiry: expired first.
    expect(screen.getByText('已过期（1）')).toBeDefined()
    expect(screen.getByText('快过期（3 天内）（2）')).toBeDefined()
    expect(screen.getByText('新鲜（1）')).toBeDefined()
    expect(screen.getByText('无保质期（1）')).toBeDefined()
    // Lazy Tracking 1-tap actions exist on every row.
    expect(screen.getAllByRole('button', { name: '已用完' })).toHaveLength(5)
    expect(screen.getAllByRole('button', { name: '再放三天' })).toHaveLength(5)
  })
})

describe('UploadPage receipt upload', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  function postCalls() {
    return fetchMock.mock.calls.filter((call) => {
      const init = call[1] as RequestInit | undefined
      return call[0] === '/api/v2/receipts' && init?.method === 'POST'
    })
  }

  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(() => 'blob:receipt-preview'),
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    })
    fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.startsWith('/api/v2/households')) return Promise.resolve(jsonResponse([HOUSEHOLD]))
      if (url === '/api/v2/receipts' && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ id: 'r-uploaded', status: 'pending' }, 202))
      }
      if (url.startsWith('/api/v2/receipts')) return Promise.resolve(jsonResponse([]))
      return Promise.resolve(jsonResponse(null, 404))
    })
    vi.stubGlobal('fetch', fetchMock)
    window.localStorage.clear()
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function renderUpload() {
    return render(
      <LanguageProvider>
        <MemoryRouter>
          <UploadPage />
        </MemoryRouter>
      </LanguageProvider>,
    )
  }

  async function waitUntilReady() {
    const button = screen.getByRole('button', { name: '拍照' }) as HTMLButtonElement
    await waitFor(() => expect(button.disabled).toBe(false))
  }

  function albumInput(container: HTMLElement): HTMLInputElement {
    const input = container.querySelector<HTMLInputElement>('input[aria-label="从相册选择小票照片"]')
    expect(input).not.toBeNull()
    return input as HTMLInputElement
  }

  it('enables capture and uploads a valid image with household id and idempotency key', async () => {
    const { container } = renderUpload()
    await waitUntilReady()
    expect(screen.queryByText(/自动识别暂不可用|temporarily unavailable/)).toBeNull()

    fireEvent.change(albumInput(container), {
      target: { files: [new File(['receipt'], 'receipt.jpg', { type: 'image/jpeg' })] },
    })

    await waitFor(() => expect(postCalls()).toHaveLength(1))
    const [, init] = postCalls()[0] as [string, RequestInit]
    const body = init.body as FormData
    expect(body.get('household_id')).toBe(HOUSEHOLD.id)
    expect((body.get('image') as File).name).toBe('receipt.jpg')
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toMatch(
      /^[0-9a-f-]{36}$/i,
    )
    expect(screen.getByAltText('已选择的小票照片')).toHaveProperty('src', 'blob:receipt-preview')
  })

  it('rejects an unsupported image type before any upload request', async () => {
    const { container } = renderUpload()
    await waitUntilReady()

    fireEvent.change(albumInput(container), {
      target: { files: [new File(['gif'], 'receipt.gif', { type: 'image/gif' })] },
    })

    expect(await screen.findByText('仅支持 JPG、PNG、WebP 图片')).toBeDefined()
    expect(postCalls()).toHaveLength(0)
  })

  it('reuses the same idempotency key when retrying the same failed upload', async () => {
    let uploads = 0
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.startsWith('/api/v2/households')) return Promise.resolve(jsonResponse([HOUSEHOLD]))
      if (url === '/api/v2/receipts' && init?.method === 'POST') {
        uploads += 1
        if (uploads === 1) {
          return Promise.resolve(jsonResponse({ detail: '票据识别服务尚未在此部署环境启用' }, 503))
        }
        return Promise.resolve(jsonResponse({ id: 'r-uploaded', status: 'pending' }, 202))
      }
      if (url.startsWith('/api/v2/receipts')) return Promise.resolve(jsonResponse([]))
      return Promise.resolve(jsonResponse(null, 404))
    })
    const { container } = renderUpload()
    await waitUntilReady()

    fireEvent.change(albumInput(container), {
      target: { files: [new File(['receipt'], 'receipt.png', { type: 'image/png' })] },
    })
    expect(await screen.findByText('票据识别服务尚未在此部署环境启用')).toBeDefined()
    await waitFor(() => expect(postCalls()).toHaveLength(1))

    fireEvent.click(screen.getByRole('button', { name: '重新上传' }))
    await waitFor(() => expect(postCalls()).toHaveLength(2))
    const firstKey = ((postCalls()[0][1] as RequestInit).headers as Record<string, string>)['Idempotency-Key']
    const retryKey = ((postCalls()[1][1] as RequestInit).headers as Record<string, string>)['Idempotency-Key']
    expect(retryKey).toBe(firstKey)
  })
})
