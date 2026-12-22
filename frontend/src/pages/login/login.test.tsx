/**
 * Login page tests (Step 4, §8.4): WeChat login thành công → switchTab
 * upload; Taro.login thất bại (H5) → hiện「请在微信中打开小程序登录」.
 */
import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { taroMock, __resetTaroStorage } from '../../test/taroMock'
import Login from './index'
import { useSessionStore } from '../../store/session'

function renderLogin(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  render(<Login />, { wrapper })
  return client
}

beforeEach(() => {
  vi.clearAllMocks()
  __resetTaroStorage()
  useSessionStore.getState().clearSession()
})

afterEach(() => {
  cleanup()
})

describe('Login page', () => {
  it('logs in with WeChat and switches to upload', async () => {
    vi.mocked(taroMock.login).mockResolvedValue({ code: 'code-1' })
    vi.mocked(taroMock.request).mockResolvedValue({
      statusCode: 200,
      data: {
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        user: { id: 'u-1', wechat_openid: 'o-1' },
        households: [{ id: 'hh-1', name: '家' }],
      },
    })
    renderLogin()
    fireEvent.click(screen.getByRole('button', { name: '微信登录' }))
    await waitFor(() => {
      expect(taroMock.switchTab).toHaveBeenCalledWith({ url: '/pages/upload/index' })
    })
    expect(useSessionStore.getState().isLoggedIn).toBe(true)
  })

  it('shows the H5 hint when Taro.login fails', async () => {
    vi.mocked(taroMock.login).mockRejectedValue(new Error('login not available'))
    renderLogin()
    fireEvent.click(screen.getByRole('button', { name: '微信登录' }))
    expect(await screen.findByText('请在微信中打开小程序登录')).toBeTruthy()
    expect(taroMock.switchTab).not.toHaveBeenCalled()
  })

  it('WeChat account without household creates one before entering upload', async () => {
    vi.mocked(taroMock.login).mockResolvedValue({ code: 'code-1' })
    vi.mocked(taroMock.request)
      .mockResolvedValueOnce({
        statusCode: 200,
        data: {
          access_token: 'access-1',
          refresh_token: 'refresh-1',
          user: { id: 'u-1', wechat_openid: 'o-1' },
          households: [],
        },
      })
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

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(['households'], [])
    renderLogin(client)
    fireEvent.click(screen.getByRole('button', { name: '微信登录' }))
    const createButton = await screen.findByRole('button', { name: '创建家庭账本' })
    expect(createButton).toBeTruthy()
    expect(taroMock.switchTab).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('家庭账本名称'), { target: { value: '  我们家  ' } })
    fireEvent.click(createButton)

    await waitFor(() => {
      expect(taroMock.switchTab).toHaveBeenCalledWith({ url: '/pages/upload/index' })
    })
    expect(taroMock.request).toHaveBeenLastCalledWith(expect.objectContaining({
      url: expect.stringContaining('/households'),
      method: 'POST',
      data: { name: '我们家' },
    }))
    expect(client.getQueryData(['households'])).toEqual([
      expect.objectContaining({ id: 'hh-new', name: '我们家' }),
    ])
    expect(useSessionStore.getState().currentHouseholdId).toBe('hh-new')
  })
})
