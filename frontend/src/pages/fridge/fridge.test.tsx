/**
 * Component test — Fridge page: inventory thật + Lazy Tracking actions.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import Fridge from './index'
import { taroMock, __resetTaroStorage } from '../../test/taroMock'
import { STORAGE_KEYS } from '../../services/auth'
import type { FridgeItem } from '../../services/fridge'
import { useSessionStore } from '../../store/session'
import { useUiStore } from '../../store/ui'

const milk: FridgeItem = {
  id: 'item-1',
  household_id: 'h-1',
  receipt_id: 'rc-1',
  receipt_line_id: 'line-1',
  raw_name: 'sữa tươi',
  canonical_ingredient_id: 'mi-1',
  canonical_name: '牛奶',
  quantity: 1,
  unit: 'L',
  price: 12.5,
  currency: 'CNY',
  storage_zone: 'fridge',
  added_date: '2026-12-18',
  auto_expiry_date: '2026-12-22',
  status: 'fresh',
  consumed_at: null,
  created_at: null,
  updated_at: null,
  days_left: 2,
}

const rice: FridgeItem = {
  ...milk,
  id: 'item-2',
  raw_name: 'gạo',
  canonical_ingredient_id: null,
  canonical_name: null,
  quantity: 2.5,
  unit: 'kg',
  price: null,
  storage_zone: 'pantry',
  auto_expiry_date: null,
  days_left: null,
}

function renderFridge() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return render(<Fridge />, { wrapper })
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
  useUiStore.setState({ isOnline: true })
  taroMock.request.mockImplementation(async (opts: { url: string; method?: string }) => {
    if (opts.url.includes('/api/v2/fridge')) {
      return { statusCode: 200, data: [milk, rice] }
    }
    return { statusCode: 200, data: [] }
  })
})

afterEach(() => {
  cleanup()
  useSessionStore.setState({ isLoggedIn: false, user: null, currentHouseholdId: null, households: [] })
  useUiStore.setState({ isOnline: true })
})

describe('Fridge page', () => {
  it('render inventory thật: canonical name, raw fallback, số lượng, zone và expiry labels', async () => {
    renderFridge()
    expect(await screen.findByText('牛奶')).toBeTruthy()
    expect(screen.getByText('gạo')).toBeTruthy()
    expect(screen.getByText('1 L · 冷藏 · ¥12.5 · 到期 2026-12-22')).toBeTruthy()
    expect(screen.getByText('2.5 kg · 常温')).toBeTruthy()
    expect(screen.getByText('还剩 2 天')).toBeTruthy()
    expect(screen.getByText('快过期（3 天内）（1）')).toBeTruthy()
    expect(screen.getByText('无保质期（1）')).toBeTruthy()
    expect(screen.getByText('有 1 件食材即将或已经过期')).toBeTruthy()
  })

  it('bấm 已用完 → POST consume và item biến mất khỏi active list', async () => {
    taroMock.request.mockImplementation(async (opts: { url: string; method?: string }) => {
      if (opts.url.includes('/consume')) {
        return { statusCode: 200, data: { ...milk, status: 'consumed', consumed_at: '2026-12-20T10:00:00Z' } }
      }
      if (opts.url.includes('/api/v2/fridge')) return { statusCode: 200, data: [milk, rice] }
      return { statusCode: 200, data: [] }
    })
    renderFridge()
    await screen.findByText('牛奶')
    fireEvent.click(screen.getByLabelText('已用完 牛奶'))
    await waitFor(() => expect(screen.queryByText('牛奶')).toBeNull())
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: expect.stringContaining('/api/v2/fridge/item-1/consume'),
      }),
    )
    expect(screen.getByText('gạo')).toBeTruthy()
  })

  it('bấm 再放三天 → POST extend {days:3} và cập nhật đúng row', async () => {
    const extended = { ...milk, auto_expiry_date: '2026-12-25', days_left: 5 }
    taroMock.request.mockImplementation(async (opts: { url: string; method?: string }) => {
      if (opts.url.includes('/extend')) return { statusCode: 200, data: extended }
      if (opts.url.includes('/api/v2/fridge')) return { statusCode: 200, data: [milk, rice] }
      return { statusCode: 200, data: [] }
    })
    renderFridge()
    await screen.findByText('牛奶')
    fireEvent.click(screen.getByLabelText('再放三天 牛奶'))
    expect(await screen.findByText('还剩 5 天')).toBeTruthy()
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: expect.stringContaining('/api/v2/fridge/item-1/extend'),
        data: { days: 3 },
      }),
    )
  })

  it('chưa login → CTA 去登录, không gọi fridge API', async () => {
    useSessionStore.setState({ isLoggedIn: false, user: null, currentHouseholdId: null, households: [] })
    renderFridge()
    expect(await screen.findByText('去登录')).toBeTruthy()
    expect(taroMock.request).not.toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringContaining('/api/v2/fridge') }),
    )
  })

  it('đã login nhưng không có household → trạng thái honest, không loop về login', async () => {
    useSessionStore.setState({
      isLoggedIn: true,
      user: { id: 'u-1' },
      currentHouseholdId: null,
      households: [],
    })
    renderFridge()
    expect(await screen.findByText('当前账号还没有家庭账本')).toBeTruthy()
    expect(screen.getByText(/加入或创建家庭账本后即可查看冰箱/)).toBeTruthy()
    expect(screen.queryByText('去登录')).toBeNull()
    expect(taroMock.request).not.toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringContaining('/api/v2/fridge') }),
    )
  })

  it('empty state có CTA upload khi active inventory rỗng', async () => {
    taroMock.request.mockImplementation(async (opts: { url: string }) => {
      if (opts.url.includes('/api/v2/fridge')) return { statusCode: 200, data: [] }
      return { statusCode: 200, data: [] }
    })
    renderFridge()
    expect(await screen.findByText('冰箱还是空的')).toBeTruthy()
    expect(screen.getByText('拍一张小票，确认后食材会自动入库。')).toBeTruthy()
    fireEvent.click(screen.getByText('去上传小票'))
    expect(taroMock.switchTab).toHaveBeenCalledWith({ url: '/pages/upload/index' })
  })

  it('refresh lỗi sau khi đã có dữ liệu → giữ inventory cached và hiện cảnh báo', async () => {
    let pullDownRefresh: (() => Promise<void>) | undefined
    taroMock.usePullDownRefresh.mockImplementation((cb: () => Promise<void>) => {
      pullDownRefresh = cb
    })
    renderFridge()
    expect(await screen.findByText('牛奶')).toBeTruthy()
    taroMock.request.mockImplementation(async (opts: { url: string }) => {
      if (opts.url.includes('/api/v2/fridge')) return { statusCode: 400, data: { detail: 'bad' } }
      return { statusCode: 200, data: [] }
    })
    await pullDownRefresh?.()
    expect(await screen.findByText('刷新失败，当前显示的是上次加载的数据')).toBeTruthy()
    expect(screen.getByText('牛奶')).toBeTruthy()
    expect(screen.getByText('gạo')).toBeTruthy()
    expect(screen.queryByText('加载冰箱失败，请检查网络后重试')).toBeNull()
  })

  it('refresh bị 403 sau khi có dữ liệu → ẩn cached inventory vì quyền không còn hợp lệ', async () => {
    let pullDownRefresh: (() => Promise<void>) | undefined
    taroMock.usePullDownRefresh.mockImplementation((cb: () => Promise<void>) => {
      pullDownRefresh = cb
    })
    renderFridge()
    expect(await screen.findByText('牛奶')).toBeTruthy()
    taroMock.request.mockImplementation(async (opts: { url: string }) => {
      if (opts.url.includes('/api/v2/fridge')) {
        return { statusCode: 403, data: { detail: 'household_id does not belong to user' } }
      }
      return { statusCode: 200, data: [] }
    })
    await pullDownRefresh?.()
    expect(await screen.findByText('加载冰箱失败，请检查网络后重试')).toBeTruthy()
    expect(screen.queryByText('牛奶')).toBeNull()
    expect(screen.queryByText('gạo')).toBeNull()
    expect(screen.queryByText('刷新失败，当前显示的是上次加载的数据')).toBeNull()
  })

  it('API lỗi ngay lần tải đầu → panel lỗi có nút 重试', async () => {
    taroMock.request.mockImplementation(async (opts: { url: string }) => {
      if (opts.url.includes('/api/v2/fridge')) return { statusCode: 400, data: { detail: 'bad' } }
      return { statusCode: 200, data: [] }
    })
    renderFridge()
    expect(await screen.findByText('加载冰箱失败，请检查网络后重试')).toBeTruthy()
    expect(screen.getByText('重试')).toBeTruthy()
  })
})
