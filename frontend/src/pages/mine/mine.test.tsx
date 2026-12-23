/** Component test — Mine navigation entries. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import Mine from './index'
import { taroMock, __resetTaroStorage } from '../../test/taroMock'
import { STORAGE_KEYS } from '../../services/auth'
import { useSessionStore } from '../../store/session'
import { DialogHost } from '../../ui/primitives/Dialog'

function renderMine() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      {children}
      <DialogHost />
    </QueryClientProvider>
  )
  return render(<Mine />, { wrapper })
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
  taroMock.request.mockImplementation((opts) => {
    const url = String(opts.url)
    if (url.includes('/members')) {
      return Promise.resolve({
        statusCode: 200,
        data: [
          { user_id: 'u-1', name: '我', role: 'owner', joined_at: null, is_self: true },
          { user_id: 'u-2', name: '妈妈', role: 'member', joined_at: null, is_self: false },
        ],
      }) as never
    }
    if (url.includes('/invites')) {
      return Promise.resolve({ statusCode: 200, data: [] }) as never
    }
    return Promise.resolve({
      statusCode: 200,
      data: [
        {
          id: 'h-1',
          name: '家',
          default_currency: 'CNY',
          timezone: 'Asia/Shanghai',
          locale: 'zh-CN',
          created_at: null,
          role: 'owner',
        },
      ],
    }) as never
  })
})

afterEach(() => {
  cleanup()
  useSessionStore.setState({ isLoggedIn: false, user: null, currentHouseholdId: null, households: [] })
})

describe('Mine page', () => {
  it('entry 购物清单 mở trang shopping bằng navigateTo', async () => {
    renderMine()
    expect(await screen.findByText('购物清单')).toBeTruthy()
    fireEvent.click(screen.getByText('购物清单'))
    expect(taroMock.navigateTo).toHaveBeenCalledWith({ url: '/pages/shopping/index' })
  })

  it('entry 通知 mở trang notifications bằng navigateTo', async () => {
    renderMine()
    expect(await screen.findByText('通知')).toBeTruthy()
    fireEvent.click(screen.getByText('通知'))
    expect(taroMock.navigateTo).toHaveBeenCalledWith({ url: '/pages/notifications/index' })
  })

  it('cache household rỗng không mở lại form khi session vừa có household', async () => {
    vi.mocked(taroMock.request).mockResolvedValue({ statusCode: 200, data: [] })
    useSessionStore.setState({
      currentHouseholdId: 'h-new',
      households: [{ id: 'h-new', name: '我们家' }],
    })

    renderMine()
    expect(await screen.findByText('退出登录')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '创建家庭账本' })).toBeNull()
  })

  it('logout trong lúc create household đang chờ không ghi lại household selection', async () => {
    useSessionStore.setState({ currentHouseholdId: null, households: [] })
    let resolveCreate: ((value: { statusCode: number; data: unknown }) => void) | undefined
    vi.mocked(taroMock.request).mockImplementation((opts) => {
      if (opts.method === 'POST') {
        return new Promise<{ statusCode: number; data: unknown }>((resolve) => {
          resolveCreate = resolve
        }) as never
      }
      return Promise.resolve({ statusCode: 200, data: [] }) as never
    })

    renderMine()
    const createButton = await screen.findByRole('button', { name: '创建家庭账本' })
    fireEvent.change(screen.getByLabelText('家庭账本名称'), { target: { value: '我们家' } })
    fireEvent.click(createButton)
    await waitFor(() => {
      expect(taroMock.request).toHaveBeenCalledWith(expect.objectContaining({ method: 'POST' }))
    })

    fireEvent.click(screen.getByRole('button', { name: '退出登录' }))
    expect(useSessionStore.getState().isLoggedIn).toBe(false)

    await act(async () => {
      resolveCreate?.({
        statusCode: 201,
        data: {
          id: 'hh-late',
          name: '我们家',
          default_currency: 'CNY',
          timezone: 'Asia/Shanghai',
          locale: 'zh-CN',
          created_at: null,
          role: 'owner',
        },
      })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(useSessionStore.getState().currentHouseholdId).toBeNull()
    expect(useSessionStore.getState().households).toEqual([])
    expect(taroMock.getStorageSync(STORAGE_KEYS.household)).toBe('')
  })

  it('rời trang khi vẫn đăng nhập không làm mất household vừa tạo', async () => {
    useSessionStore.setState({ currentHouseholdId: null, households: [] })
    let resolveCreate: ((value: { statusCode: number; data: unknown }) => void) | undefined
    vi.mocked(taroMock.request).mockImplementation((opts) => {
      if (opts.method === 'POST') {
        return new Promise<{ statusCode: number; data: unknown }>((resolve) => {
          resolveCreate = resolve
        }) as never
      }
      return Promise.resolve({ statusCode: 200, data: [] }) as never
    })

    const view = renderMine()
    const createButton = await screen.findByRole('button', { name: '创建家庭账本' })
    fireEvent.change(screen.getByLabelText('家庭账本名称'), { target: { value: '我们家' } })
    fireEvent.click(createButton)
    await waitFor(() => {
      expect(taroMock.request).toHaveBeenCalledWith(expect.objectContaining({ method: 'POST' }))
    })

    view.unmount()
    await act(async () => {
      resolveCreate?.({
        statusCode: 201,
        data: {
          id: 'hh-created-away',
          name: '我们家',
          default_currency: 'CNY',
          timezone: 'Asia/Shanghai',
          locale: 'zh-CN',
          created_at: null,
          role: 'owner',
        },
      })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(useSessionStore.getState().isLoggedIn).toBe(true)
    expect(useSessionStore.getState().currentHouseholdId).toBe('hh-created-away')
    expect(taroMock.getStorageSync(STORAGE_KEYS.household)).toBe('hh-created-away')
  })

  it('account không có household có thể tạo household ngay từ Mine', async () => {
    useSessionStore.setState({ currentHouseholdId: null, households: [] })
    vi.mocked(taroMock.request)
      .mockResolvedValueOnce({ statusCode: 200, data: [] })
      .mockResolvedValueOnce({
        statusCode: 201,
        data: {
          id: 'hh-new',
          name: '我们家',
          default_currency: 'CNY',
          timezone: 'Asia/Shanghai',
          locale: 'zh-CN',
          created_at: null,
          role: 'owner',
        },
      })

    renderMine()
    const createButton = await screen.findByRole('button', { name: '创建家庭账本' })
    expect(screen.getByRole('button', { name: '退出登录' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('家庭账本名称'), { target: { value: '我们家' } })
    fireEvent.click(createButton)

    await waitFor(() => {
      expect(useSessionStore.getState().currentHouseholdId).toBe('hh-new')
    })
    expect(taroMock.request).toHaveBeenCalledWith(expect.objectContaining({
      url: expect.stringContaining('/households'),
      method: 'POST',
      data: { name: '我们家' },
    }))
  })

  it('owner tạo invite và copy plaintext một lần mà không cần lưu plaintext trong metadata', async () => {
    vi.mocked(taroMock.request).mockImplementation((opts) => {
      const url = String(opts.url)
      if (opts.method === 'POST' && url.includes('/invites')) {
        return Promise.resolve({
          statusCode: 201,
          data: {
            id: 'i-new',
            household_id: 'h-1',
            code: 'abcdef1234567890abcdef12',
            created_at: null,
            expires_at: '2026-12-30T00:00:00+00:00',
          },
        }) as never
      }
      if (url.includes('/members')) {
        return Promise.resolve({
          statusCode: 200,
          data: [{ user_id: 'u-1', name: '我', role: 'owner', joined_at: null, is_self: true }],
        }) as never
      }
      if (url.includes('/invites')) {
        return Promise.resolve({ statusCode: 200, data: [] }) as never
      }
      return Promise.resolve({
        statusCode: 200,
        data: [{
          id: 'h-1', name: '家', default_currency: 'CNY', timezone: 'Asia/Shanghai',
          locale: 'zh-CN', created_at: null, role: 'owner',
        }],
      }) as never
    })

    renderMine()
    fireEvent.click(await screen.findByRole('button', { name: '生成邀请码' }))
    expect(await screen.findByText('abcdef1234567890abcdef12')).toBeTruthy()
    expect(taroMock.request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      url: expect.stringContaining('/api/v2/households/h-1/invites'),
      data: undefined,
    }))

    fireEvent.click(screen.getByRole('button', { name: '复制邀请码' }))
    await waitFor(() => {
      expect(taroMock.setClipboardData).toHaveBeenCalledWith({ data: 'abcdef1234567890abcdef12' })
    })
  })

  it('account chưa có household join bằng invite code và household mới được chọn', async () => {
    useSessionStore.setState({ currentHouseholdId: null, households: [] })
    vi.mocked(taroMock.request).mockImplementation((opts) => {
      const url = String(opts.url)
      if (opts.method === 'POST' && url.includes('/households/join')) {
        return Promise.resolve({
          statusCode: 200,
          data: {
            id: 'h-joined', name: '娘家', default_currency: 'CNY', timezone: 'Asia/Shanghai',
            locale: 'zh-CN', created_at: null, role: 'member',
          },
        }) as never
      }
      if (url.includes('/members') || url.includes('/invites')) {
        return Promise.resolve({ statusCode: 200, data: [] }) as never
      }
      return Promise.resolve({ statusCode: 200, data: [] }) as never
    })

    renderMine()
    fireEvent.change(await screen.findByLabelText('邀请码'), { target: { value: 'abcdef1234567890abcdef12' } })
    fireEvent.click(screen.getByRole('button', { name: '加入家庭账本' }))

    await waitFor(() => {
      expect(useSessionStore.getState().currentHouseholdId).toBe('h-joined')
    })
    expect(taroMock.getStorageSync(STORAGE_KEYS.household)).toBe('h-joined')
    expect(taroMock.request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      url: expect.stringContaining('/api/v2/households/join'),
      data: { code: 'abcdef1234567890abcdef12' },
    }))
  })

  it('invite code không hợp lệ hiện lỗi không lộ detail server', async () => {
    useSessionStore.setState({ currentHouseholdId: null, households: [] })
    vi.mocked(taroMock.request).mockImplementation((opts) => {
      const url = String(opts.url)
      if (opts.method === 'POST' && url.includes('/households/join')) {
        return Promise.resolve({
          statusCode: 404,
          data: { detail: 'Invitation code is invalid or expired' },
        }) as never
      }
      return Promise.resolve({ statusCode: 200, data: [] }) as never
    })

    renderMine()
    fireEvent.change(await screen.findByLabelText('邀请码'), { target: { value: 'bad-code' } })
    fireEvent.click(screen.getByRole('button', { name: '加入家庭账本' }))
    expect(await screen.findByText('邀请码无效或已过期')).toBeTruthy()
    expect(screen.queryByText('Invitation code is invalid or expired')).toBeNull()
    expect(useSessionStore.getState().currentHouseholdId).toBeNull()
  })

  it('owner thu hồi invite chưa dùng bằng DELETE scoped', async () => {
    let inviteActive = true
    vi.mocked(taroMock.request).mockImplementation((opts) => {
      const url = String(opts.url)
      if (opts.method === 'DELETE' && url.includes('/invites/i-active')) {
        inviteActive = false
        return Promise.resolve({ statusCode: 204, data: null }) as never
      }
      if (url.includes('/members')) {
        return Promise.resolve({
          statusCode: 200,
          data: [{ user_id: 'u-1', name: '我', role: 'owner', joined_at: null, is_self: true }],
        }) as never
      }
      if (url.includes('/invites')) {
        return Promise.resolve({
          statusCode: 200,
          data: inviteActive ? [{
            id: 'i-active', household_id: 'h-1', created_at: null,
            expires_at: '2026-12-30T00:00:00+00:00',
          }] : [],
        }) as never
      }
      return Promise.resolve({
        statusCode: 200,
        data: [{
          id: 'h-1', name: '家', default_currency: 'CNY', timezone: 'Asia/Shanghai',
          locale: 'zh-CN', created_at: null, role: 'owner',
        }],
      }) as never
    })

    renderMine()
    fireEvent.click(await screen.findByRole('button', { name: '撤销' }))
    await waitFor(() => {
      expect(taroMock.request).toHaveBeenCalledWith(expect.objectContaining({
        method: 'DELETE',
        url: expect.stringContaining('/api/v2/households/h-1/invites/i-active'),
      }))
    })
    await waitFor(() => {
      expect(screen.getByText('暂无有效邀请')).toBeTruthy()
    })
  })


  it('member tự rời household active và chuyển sang household còn lại', async () => {
    useSessionStore.setState({
      currentHouseholdId: 'h-1',
      households: [{ id: 'h-1', name: '家' }, { id: 'h-2', name: '娘家' }],
    })
    taroMock.setStorageSync(STORAGE_KEYS.household, 'h-1')
    let leftHousehold = false
    vi.mocked(taroMock.request).mockImplementation((opts) => {
      const url = String(opts.url)
      if (opts.method === 'DELETE' && url.includes('/members/u-1')) {
        leftHousehold = true
        return Promise.resolve({ statusCode: 204, data: null }) as never
      }
      if (url.includes('/members')) {
        return Promise.resolve({
          statusCode: 200,
          data: [
            { user_id: 'u-2', name: '妈妈', role: 'owner', joined_at: null, is_self: false },
            { user_id: 'u-1', name: '我', role: 'member', joined_at: null, is_self: true },
          ],
        }) as never
      }
      if (url.includes('/invites')) return Promise.resolve({ statusCode: 200, data: [] }) as never
      return Promise.resolve({
        statusCode: 200,
        data: leftHousehold ? [
          { id: 'h-2', name: '娘家', default_currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', locale: 'vi', created_at: null, role: 'owner' },
        ] : [
          { id: 'h-1', name: '家', default_currency: 'CNY', timezone: 'Asia/Shanghai', locale: 'zh-CN', created_at: null, role: 'member' },
          { id: 'h-2', name: '娘家', default_currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', locale: 'vi', created_at: null, role: 'owner' },
        ],
      }) as never
    })

    renderMine()
    fireEvent.click(await screen.findByRole('button', { name: '退出' }))
    expect(await screen.findByText('确定退出该家庭账本吗？你将立即失去访问权限；你之前添加的数据会保留在该账本中。')).toBeTruthy()
    const confirmButtons = screen.getAllByRole('button', { name: '退出' })
    fireEvent.click(confirmButtons[confirmButtons.length - 1])

    await waitFor(() => {
      expect(useSessionStore.getState().currentHouseholdId).toBe('h-2')
    })
    expect(taroMock.getStorageSync(STORAGE_KEYS.household)).toBe('h-2')
    expect(taroMock.request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'DELETE',
      url: expect.stringContaining('/api/v2/households/h-1/members/u-1'),
    }))
  })

  it('member rời household cuối cùng thì quay lại onboarding tạo/join', async () => {
    useSessionStore.setState({ currentHouseholdId: 'h-1', households: [{ id: 'h-1', name: '家' }] })
    taroMock.setStorageSync(STORAGE_KEYS.household, 'h-1')
    let leftHousehold = false
    vi.mocked(taroMock.request).mockImplementation((opts) => {
      const url = String(opts.url)
      if (opts.method === 'DELETE' && url.includes('/members/u-1')) {
        leftHousehold = true
        return Promise.resolve({ statusCode: 204, data: null }) as never
      }
      if (url.includes('/members')) {
        return Promise.resolve({
          statusCode: 200,
          data: [
            { user_id: 'u-2', name: '妈妈', role: 'owner', joined_at: null, is_self: false },
            { user_id: 'u-1', name: '我', role: 'member', joined_at: null, is_self: true },
          ],
        }) as never
      }
      if (url.includes('/invites')) return Promise.resolve({ statusCode: 200, data: [] }) as never
      return Promise.resolve({
        statusCode: 200,
        data: leftHousehold ? [] : [{ id: 'h-1', name: '家', default_currency: 'CNY', timezone: 'Asia/Shanghai', locale: 'zh-CN', created_at: null, role: 'member' }],
      }) as never
    })

    renderMine()
    fireEvent.click(await screen.findByRole('button', { name: '退出' }))
    const confirmButtons = screen.getAllByRole('button', { name: '退出' })
    fireEvent.click(confirmButtons[confirmButtons.length - 1])

    await waitFor(() => {
      expect(useSessionStore.getState().currentHouseholdId).toBeNull()
    })
    expect(taroMock.getStorageSync(STORAGE_KEYS.household)).toBe('')
    expect(await screen.findByRole('button', { name: '创建家庭账本' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '加入家庭账本' })).toBeTruthy()
  })

  it('owner xoá member sau xác nhận và không xoá chính owner/self', async () => {
    renderMine()
    expect(await screen.findByText('妈妈')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: '移除' })).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: '移除' }))
    expect(await screen.findByText('确定移除该成员吗？其访问权限会立即停止；尚未使用的邀请需单独撤销。')).toBeTruthy()
    const confirmButtons = screen.getAllByRole('button', { name: '移除' })
    fireEvent.click(confirmButtons[confirmButtons.length - 1])

    await waitFor(() => {
      expect(taroMock.request).toHaveBeenCalledWith(expect.objectContaining({
        method: 'DELETE',
        url: expect.stringContaining('/api/v2/households/h-1/members/u-2'),
      }))
    })
  })
})
