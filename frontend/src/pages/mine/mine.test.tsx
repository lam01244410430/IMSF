/** Component test — Mine navigation entries. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import Mine from './index'
import { taroMock, __resetTaroStorage } from '../../test/taroMock'
import { STORAGE_KEYS } from '../../services/auth'
import { useSessionStore } from '../../store/session'

function renderMine() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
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
  taroMock.request.mockResolvedValue({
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
})
