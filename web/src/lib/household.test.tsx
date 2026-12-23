import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCurrentHousehold } from './household'
import { resetAuthState, selectStoredHousehold, setStoredHouseholdId } from './auth'

const FIRST = {
  id: '11111111-1111-1111-1111-111111111111',
  name: '我家',
  default_currency: 'CNY',
  timezone: 'Asia/Shanghai',
  locale: 'zh-CN',
  created_at: null,
  role: 'owner',
}

const SECOND = {
  id: '22222222-2222-2222-2222-222222222222',
  name: '娘家',
  default_currency: 'VND',
  timezone: 'Asia/Ho_Chi_Minh',
  locale: 'vi',
  created_at: null,
  role: 'member',
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('useCurrentHousehold household switching', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetAuthState()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('reloads and resolves the newly selected household after the change event', async () => {
    setStoredHouseholdId(FIRST.id)
    let householdRequests = 0
    let resolveReload: ((response: Response) => void) | null = null
    const fetchMock = vi.fn((url: string) => {
      if (url.startsWith('/api/v2/households')) {
        householdRequests += 1
        if (householdRequests === 1) return Promise.resolve(jsonResponse([FIRST, SECOND]))
        return new Promise<Response>((resolve) => {
          resolveReload = resolve
        })
      }
      return Promise.resolve(jsonResponse(null))
    })
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => useCurrentHousehold())
    await waitFor(() => expect(result.current.household?.id).toBe(FIRST.id))

    act(() => {
      selectStoredHousehold(SECOND)
    })

    expect(result.current.household).toBeNull()
    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(resolveReload).not.toBeNull())
    resolveReload?.(jsonResponse([FIRST, SECOND]))
    await waitFor(() => expect(result.current.household?.id).toBe(SECOND.id))
    expect(result.current.defaultCurrency).toBe('VND')
    expect(result.current.timezone).toBe('Asia/Ho_Chi_Minh')
    expect(fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/v2/households'))).toHaveLength(2)
  })
})
