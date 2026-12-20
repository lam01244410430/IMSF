/**
 * Unit tests — auth.ts token lifecycle security.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { taroMock, __resetTaroStorage } from '../test/taroMock'
import { logout, refreshAccessToken, STORAGE_KEYS } from './auth'

beforeEach(() => {
  __resetTaroStorage()
  vi.clearAllMocks()
  taroMock.setStorageSync(STORAGE_KEYS.access, 'access-old')
  taroMock.setStorageSync(STORAGE_KEYS.refresh, 'refresh-valid')
})

describe('refreshAccessToken', () => {
  it('logout trong lúc refresh đang chờ thì không ghi access token mới', async () => {
    const resolvers: Array<(value: { statusCode: number; data: unknown }) => void> = []
    taroMock.request.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve)
        }),
    )
    const pending = refreshAccessToken()
    logout()
    resolvers[0]?.({ statusCode: 200, data: { access_token: 'access-new' } })
    await expect(pending).rejects.toMatchObject({ status: 401 })
    expect(taroMock.getStorageSync(STORAGE_KEYS.access)).toBe('')
    expect(taroMock.getStorageSync(STORAGE_KEYS.refresh)).toBe('')
  })

  it('refresh token còn nguyên thì access token mới được ghi như hiện tại', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: { access_token: 'access-new' } })
    await expect(refreshAccessToken()).resolves.toBe('access-new')
    expect(taroMock.getStorageSync(STORAGE_KEYS.access)).toBe('access-new')
    expect(taroMock.getStorageSync(STORAGE_KEYS.refresh)).toBe('refresh-valid')
  })
})
