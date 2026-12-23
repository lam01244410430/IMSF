import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STORAGE_KEYS, selectStoredHousehold } from '../lib/auth'
import type { AppNotification } from '../lib/api'
import { NotificationsBell } from './NotificationsBell'

const NOTIFICATION: AppNotification = {
  id: 'notif-1',
  user_id: 'user-1',
  household_id: 'household-1',
  type: 'lazy_tracking',
  ref_type: 'inventory_item',
  ref_id: 'item-1',
  channel: 'in_app',
  payload_json: { message: '鸡蛋快过期了，请确认是否已用完。' },
  status: 'sent',
  response: null,
  sent_at: '2026-11-22T08:00:00+08:00',
  responded_at: null,
  created_at: '2026-11-22T08:00:00+08:00',
  read_at: null,
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('NotificationsBell', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem(STORAGE_KEYS.access, 'not-a-jwt')
    window.localStorage.setItem(STORAGE_KEYS.household, NOTIFICATION.household_id)
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('loads server unread state and marks visible rows read on open', async () => {
    const seenEvent = vi.fn()
    window.addEventListener('imsf:notifications-seen', seenEvent)
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (url.startsWith('/api/v2/notifications/read')) {
        return Promise.resolve(jsonResponse([
          { ...NOTIFICATION, status: 'read', read_at: '2026-11-22T09:00:00+08:00' },
        ]))
      }
      if (url.startsWith('/api/v2/notifications')) return Promise.resolve(jsonResponse([NOTIFICATION]))
      return Promise.resolve(jsonResponse(null, 404))
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<NotificationsBell />)
    await waitFor(() => expect(screen.getByText('1')).toBeDefined())

    fireEvent.click(screen.getByRole('button', { name: '通知（1 条未读）' }))
    expect(await screen.findByText('鸡蛋快过期了，请确认是否已用完。')).toBeDefined()
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v2/notifications/read',
        expect.objectContaining({ method: 'POST' }),
      )
    })
    const readCall = fetchMock.mock.calls.find(([url]) => String(url).startsWith('/api/v2/notifications/read'))
    if (!readCall) throw new Error('mark-read request was not made')
    expect(JSON.parse((readCall[1] as RequestInit).body as string)).toEqual({ ids: ['notif-1'] })
    await waitFor(() => expect(screen.getByRole('button', { name: '通知' })).toBeDefined())
    expect(seenEvent).toHaveBeenCalledOnce()
    window.removeEventListener('imsf:notifications-seen', seenEvent)
  })

  it('does not mark rows read when the panel closes before they load', async () => {
    let notificationRequests = 0
    let resolveOpenList: ((response: Response) => void) | null = null
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (url.startsWith('/api/v2/notifications/read')) {
        return Promise.resolve(jsonResponse([]))
      }
      if (url.startsWith('/api/v2/notifications')) {
        notificationRequests += 1
        if (notificationRequests === 1) return Promise.resolve(jsonResponse([]))
        return new Promise<Response>((resolve) => {
          resolveOpenList = resolve
        })
      }
      return Promise.resolve(jsonResponse(null, 404))
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<NotificationsBell />)
    await waitFor(() => expect(notificationRequests).toBe(1))

    fireEvent.click(screen.getByRole('button', { name: '通知' }))
    expect(screen.getByLabelText('关闭通知')).toBeDefined()
    await waitFor(() => expect(resolveOpenList).not.toBeNull())
    fireEvent.click(screen.getByLabelText('关闭通知'))
    resolveOpenList?.(jsonResponse([NOTIFICATION]))
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('/api/v2/notifications/read'))).toBe(false)
    expect(screen.getByText('1')).toBeDefined()
  })

  it('marks prefetched rows read even when the panel closes before refresh finishes', async () => {
    let notificationRequests = 0
    let resolveOpenList: ((response: Response) => void) | null = null
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (url.startsWith('/api/v2/notifications/read')) {
        return Promise.resolve(jsonResponse([
          { ...NOTIFICATION, status: 'read', read_at: '2026-11-22T09:00:00+08:00' },
        ]))
      }
      if (url.startsWith('/api/v2/notifications')) {
        notificationRequests += 1
        if (notificationRequests === 1) return Promise.resolve(jsonResponse([NOTIFICATION]))
        return new Promise<Response>((resolve) => {
          resolveOpenList = resolve
        })
      }
      return Promise.resolve(jsonResponse(null, 404))
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<NotificationsBell />)
    await waitFor(() => expect(screen.getByText('1')).toBeDefined())

    fireEvent.click(screen.getByRole('button', { name: '通知（1 条未读）' }))
    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/v2/notifications/read'))).toHaveLength(1)
    })
    fireEvent.click(screen.getByLabelText('关闭通知'))
    resolveOpenList?.(jsonResponse([NOTIFICATION]))
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/v2/notifications/read'))).toHaveLength(1)
    expect(screen.queryByText('1')).toBeNull()
    expect(screen.getByRole('button', { name: '通知' })).toBeDefined()
  })

  it('a slower old-household response cannot overwrite the newly selected household', async () => {
    const secondHousehold = {
      id: 'household-2',
      name: '娘家',
      default_currency: 'VND',
      timezone: 'Asia/Ho_Chi_Minh',
    }
    const oldNotification = { ...NOTIFICATION, id: 'old-notif', household_id: NOTIFICATION.household_id }
    const newNotification = {
      ...NOTIFICATION,
      id: 'new-notif',
      household_id: secondHousehold.id,
      payload_json: { message: '牛奶快过期了，请确认是否已用完。' },
    }
    const resolvers = new Map<string, (response: Response) => void>()
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (url.startsWith('/api/v2/notifications?')) {
        const household = new URLSearchParams(url.split('?')[1]).get('household_id') ?? 'unknown'
        return new Promise<Response>((resolve) => {
          resolvers.set(household, resolve)
        })
      }
      return Promise.resolve(jsonResponse(null, 404))
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<NotificationsBell />)
    await waitFor(() => expect(resolvers.has(NOTIFICATION.household_id)).toBe(true))
    act(() => {
      selectStoredHousehold(secondHousehold)
    })
    await waitFor(() => expect(resolvers.has(secondHousehold.id)).toBe(true))

    resolvers.get(NOTIFICATION.household_id)?.(jsonResponse([oldNotification]))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.queryByText('1')).toBeNull()

    resolvers.get(secondHousehold.id)?.(jsonResponse([newNotification]))
    expect(await screen.findByText('1')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: '通知（1 条未读）' }))
    expect(await screen.findByText('牛奶快过期了，请确认是否已用完。')).toBeDefined()
    expect(screen.queryByText('鸡蛋快过期了，请确认是否已用完。')).toBeNull()
  })

  it('shows a localized read-sync failure without clearing unread state', async () => {
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (url.startsWith('/api/v2/notifications/read')) {
        return Promise.resolve(jsonResponse({}, 500))
      }
      if (url.startsWith('/api/v2/notifications')) return Promise.resolve(jsonResponse([NOTIFICATION]))
      return Promise.resolve(jsonResponse(null, 404))
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<NotificationsBell />)
    await waitFor(() => expect(screen.getByText('1')).toBeDefined())

    fireEvent.click(screen.getByRole('button', { name: '通知（1 条未读）' }))
    expect(await screen.findByText('已读状态同步失败，请稍后重试')).toBeDefined()
    expect(screen.queryByText('Request failed (500)')).toBeNull()
    expect(screen.getByText('1')).toBeDefined()
  })
})
