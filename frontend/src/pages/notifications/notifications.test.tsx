/**
 * Component test — Notifications page: in-app list thật, Lazy Tracking
 * one-tap respond, pagination, conflict refetch và auth/empty states.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import Notifications from './index'
import { taroMock, __resetTaroStorage } from '../../test/taroMock'
import { STORAGE_KEYS } from '../../services/auth'
import type { AppNotification } from '../../services/notifications'
import { useSessionStore } from '../../store/session'
import { useUiStore } from '../../store/ui'

const lazyOpen: AppNotification = {
  id: 'n-lazy',
  user_id: 'u-1',
  household_id: 'h-1',
  type: 'lazy_tracking',
  ref_type: 'inventory_item',
  ref_id: 'item-1',
  channel: 'in_app',
  payload_json: { item_name: '鸡蛋', actions: ['used_up', 'extended'] },
  status: 'sent',
  response: null,
  sent_at: '2026-12-20T08:00:00Z',
  responded_at: null,
  created_at: '2026-12-20T08:00:00Z',
  read_at: null,
}

const maintenanceOpen: AppNotification = {
  ...lazyOpen,
  id: 'n-maint',
  type: 'maintenance_reminder',
  ref_type: 'equipment',
  ref_id: 'eq-1',
  payload_json: { equipment_name: '空气净化器' },
}

const lazyResponded: AppNotification = {
  ...lazyOpen,
  id: 'n-responded',
  payload_json: { item_name: '牛奶' },
  status: 'responded',
  response: 'used_up',
  responded_at: '2026-12-20T09:00:00Z',
}

function markReadResult(
  opts: { url: string; method?: string; data?: unknown },
  rows: AppNotification[],
) {
  if (opts.method !== 'POST' || !opts.url.includes('/notifications/read')) return null
  const ids = ((opts.data as { ids?: string[] } | undefined)?.ids ?? [])
  return {
    statusCode: 200,
    data: ids
      .map((id) => rows.find((row) => row.id === id))
      .filter((row): row is AppNotification => Boolean(row))
      .map((row) => ({
        ...row,
        status: row.status === 'sent' || row.status === 'delivered' ? 'read' : row.status,
        read_at: row.read_at ?? '2026-12-20T10:00:00Z',
      })),
  }
}

function renderNotifications() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return render(<Notifications />, { wrapper })
}

function mockNotifications(data: AppNotification[]) {
  taroMock.request.mockImplementation(async (opts: { url: string; method?: string; data?: unknown }) => {
    const marked = markReadResult(opts, data)
    if (marked) return marked
    if (opts.url.includes('/api/v2/notifications')) return { statusCode: 200, data }
    return { statusCode: 200, data: [] }
  })
}

beforeEach(() => {
  __resetTaroStorage()
  vi.clearAllMocks()
  taroMock.setStorageSync(STORAGE_KEYS.access, 'access-valid')
  useSessionStore.setState({
    isLoggedIn: true,
    user: { id: 'u-1' },
    currentHouseholdId: 'h-1',
    households: [{ id: 'h-1', name: '家' }],
  })
  useUiStore.setState({ isOnline: true, toasts: [] })
  mockNotifications([lazyOpen, maintenanceOpen, lazyResponded])
})

afterEach(() => {
  cleanup()
  useSessionStore.setState({ isLoggedIn: false, user: null, currentHouseholdId: null, households: [] })
  useUiStore.setState({ isOnline: true, toasts: [] })
})

describe('Notifications page', () => {
  it('render in-app notifications thật, type/status và chỉ lazy open có actions', async () => {
    renderNotifications()
    expect(await screen.findByText('鸡蛋快过期了，请确认是否已用完。')).toBeTruthy()
    expect(screen.getByText('空气净化器需要保养。')).toBeTruthy()
    expect(screen.getAllByText('快过期').length).toBeGreaterThan(0)
    expect(screen.getByText('保养提醒')).toBeTruthy()
    await waitFor(() => expect(screen.getAllByText('已读').length).toBe(2))
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: expect.stringContaining('/api/v2/notifications/read'),
        data: { ids: ['n-lazy', 'n-maint'] },
      }),
    )
    expect(screen.getByText('已处理 · 已用完')).toBeTruthy()
    expect(screen.getByText('已用完')).toBeTruthy()
    expect(screen.getByText('再放三天')).toBeTruthy()
  })

  it('bấm 已用完 → POST respond đúng payload và cập nhật status từ response', async () => {
    const updated: AppNotification = { ...lazyOpen, status: 'responded', response: 'used_up' }
    taroMock.request.mockImplementation(async (opts: { url: string; method?: string; data?: unknown }) => {
      const rows = [lazyOpen, maintenanceOpen, lazyResponded]
      const marked = markReadResult(opts, rows)
      if (marked) return marked
      if (opts.method === 'POST' && opts.url.includes('/notifications/n-lazy/respond')) {
        return { statusCode: 200, data: updated }
      }
      if (opts.url.includes('/api/v2/notifications')) {
        return { statusCode: 200, data: [lazyOpen, maintenanceOpen, lazyResponded] }
      }
      return { statusCode: 200, data: [] }
    })
    renderNotifications()
    await screen.findByText('鸡蛋快过期了，请确认是否已用完。')
    fireEvent.click(screen.getByText('已用完'))
    await waitFor(() =>
      expect(taroMock.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          url: expect.stringContaining('/api/v2/notifications/n-lazy/respond'),
          data: { response: 'used_up', days: 3 },
        }),
      ),
    )
    expect((await screen.findAllByText('已处理 · 已用完')).length).toBeGreaterThan(0)
  })

  it('bấm 再放三天 → POST extended days=3', async () => {
    taroMock.request.mockImplementation(async (opts: { url: string; method?: string }) => {
      const rows = [lazyOpen, maintenanceOpen, lazyResponded]
      const marked = markReadResult(opts, rows)
      if (marked) return marked
      if (opts.method === 'POST' && opts.url.includes('/notifications/n-lazy/respond')) {
        return { statusCode: 200, data: { ...lazyOpen, status: 'responded', response: 'extended' } }
      }
      if (opts.url.includes('/api/v2/notifications')) {
        return { statusCode: 200, data: [lazyOpen, maintenanceOpen, lazyResponded] }
      }
      return { statusCode: 200, data: [] }
    })
    renderNotifications()
    await screen.findByText('鸡蛋快过期了，请确认是否已用完。')
    fireEvent.click(screen.getByText('再放三天'))
    await waitFor(() =>
      expect(taroMock.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          data: { response: 'extended', days: 3 },
        }),
      ),
    )
  })

  it('respond 409 → refetch và action biến mất theo trạng thái server mới', async () => {
    let listData = [lazyOpen, maintenanceOpen, lazyResponded]
    taroMock.request.mockImplementation(async (opts: { url: string; method?: string }) => {
      const rows = [lazyOpen, maintenanceOpen, lazyResponded]
      const marked = markReadResult(opts, rows)
      if (marked) return marked
      if (opts.method === 'POST' && opts.url.includes('/notifications/n-lazy/respond')) {
        listData = [{ ...lazyOpen, status: 'responded', response: 'extended' }, maintenanceOpen, lazyResponded]
        return { statusCode: 409, data: { detail: 'Only an open lazy_tracking notification can be responded to' } }
      }
      if (opts.url.includes('/api/v2/notifications')) return { statusCode: 200, data: listData }
      return { statusCode: 200, data: [] }
    })
    renderNotifications()
    await screen.findByText('鸡蛋快过期了，请确认是否已用完。')
    fireEvent.click(screen.getByText('再放三天'))
    await waitFor(() => expect(screen.getByText('已处理 · 再放三天')).toBeTruthy())
    expect(screen.queryByText('已用完')).toBeNull()
    expect(screen.queryByText('再放三天')).toBeNull()
  })

  it('extended 409 vì item đã consumed → copy conflict đúng, không nói reminder đã xử lý', async () => {
    taroMock.request.mockImplementation(async (opts: { url: string; method?: string }) => {
      const rows = [lazyOpen, maintenanceOpen, lazyResponded]
      const marked = markReadResult(opts, rows)
      if (marked) return marked
      if (opts.method === 'POST' && opts.url.includes('/notifications/n-lazy/respond')) {
        return { statusCode: 409, data: { detail: 'Linked inventory item is already consumed' } }
      }
      if (opts.url.includes('/api/v2/notifications')) {
        return { statusCode: 200, data: [lazyOpen, maintenanceOpen, lazyResponded] }
      }
      return { statusCode: 200, data: [] }
    })
    renderNotifications()
    await screen.findByText('鸡蛋快过期了，请确认是否已用完。')
    fireEvent.click(screen.getByText('再放三天'))
    await waitFor(() =>
      expect(useUiStore.getState().toasts[0]?.message).toBe('食材已用完，不能再延期'),
    )
  })

  it('pagination: load more gọi offset tiếp theo và append notifications', async () => {
    const firstPage = Array.from({ length: 20 }, (_, index) => ({
      ...lazyOpen,
      id: `n-${index}`,
      payload_json: { item_name: `食材${index}` },
    }))
    const secondPage = [{ ...lazyOpen, id: 'n-20', payload_json: { item_name: '食材20' } }]
    taroMock.request.mockImplementation(async (opts: { url: string; method?: string; data?: unknown }) => {
      const marked = markReadResult(opts, [...firstPage, ...secondPage])
      if (marked) return marked
      if (opts.url.includes('offset=20')) return { statusCode: 200, data: secondPage }
      if (opts.url.includes('/api/v2/notifications')) return { statusCode: 200, data: firstPage }
      return { statusCode: 200, data: [] }
    })
    renderNotifications()
    expect(await screen.findByText('食材0快过期了，请确认是否已用完。')).toBeTruthy()
    fireEvent.click(screen.getByText('加载更多'))
    expect(await screen.findByText('食材20快过期了，请确认是否已用完。')).toBeTruthy()
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringContaining('offset=20') }),
    )
  })

  it('empty state và login gate hiển thị đúng', async () => {
    mockNotifications([])
    const { unmount } = renderNotifications()
    expect(await screen.findByText('暂时没有通知')).toBeTruthy()
    unmount()

    useSessionStore.setState({ isLoggedIn: false, user: null, currentHouseholdId: null, households: [] })
    renderNotifications()
    expect(await screen.findByText('请先登录')).toBeTruthy()
    fireEvent.click(screen.getByText('去登录'))
    expect(taroMock.redirectTo).toHaveBeenCalledWith({ url: '/pages/login/index' })
  })
})
