/**
 * Session store bootstrap — cold start phải nhận token/household đã lưu.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { taroMock, __resetTaroStorage } from '../test/taroMock'
import { STORAGE_KEYS } from '../services/auth'

beforeEach(() => {
  __resetTaroStorage()
  vi.resetModules()
})

describe('session store bootstrap', () => {
  it('cold start có access token + household trong storage → store khởi tạo đã login', async () => {
    taroMock.setStorageSync(STORAGE_KEYS.access, 'access-valid')
    taroMock.setStorageSync(STORAGE_KEYS.household, 'h-1')
    const { useSessionStore } = await import('./session')
    expect(useSessionStore.getState().isLoggedIn).toBe(true)
    expect(useSessionStore.getState().currentHouseholdId).toBe('h-1')
  })

  it('không có access token → store khởi tạo chưa login', async () => {
    const { useSessionStore } = await import('./session')
    expect(useSessionStore.getState().isLoggedIn).toBe(false)
  })
})
