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

  it('setSession không nhận household cũ khi user mới không phải member', async () => {
    taroMock.setStorageSync(STORAGE_KEYS.household, 'h-other-user')
    const { useSessionStore } = await import('./session')
    useSessionStore.getState().setSession({ id: 'u-new' }, [])
    expect(useSessionStore.getState().currentHouseholdId).toBeNull()
    expect(taroMock.getStorageSync(STORAGE_KEYS.household)).toBe('')
  })

  it('setSession với household cũ không hợp lệ fallback về household đầu tiên của user', async () => {
    taroMock.setStorageSync(STORAGE_KEYS.household, 'h-other-user')
    const { useSessionStore } = await import('./session')
    useSessionStore.getState().setSession({ id: 'u-new' }, [{ id: 'h-1', name: 'Home' }])
    expect(useSessionStore.getState().currentHouseholdId).toBe('h-1')
    expect(taroMock.getStorageSync(STORAGE_KEYS.household)).toBe('h-1')
  })

  it('removeHousehold dùng fallback query cache khi cold-start chưa hydrate danh sách', async () => {
    const { useSessionStore } = await import('./session')
    useSessionStore.setState({
      user: { id: 'u-new' },
      isLoggedIn: true,
      households: [],
      currentHouseholdId: 'h-left',
    })
    useSessionStore.getState().removeHousehold('h-left', [
      { id: 'h-next', name: '娘家' },
    ])
    expect(useSessionStore.getState().households).toEqual([{ id: 'h-next', name: '娘家' }])
    expect(useSessionStore.getState().currentHouseholdId).toBe('h-next')
    expect(taroMock.getStorageSync(STORAGE_KEYS.household)).toBe('h-next')
  })

  it('addHousehold thêm household mới và chọn làm current', async () => {
    const { useSessionStore } = await import('./session')
    useSessionStore.getState().setSession({ id: 'u-new' }, [])
    useSessionStore.getState().addHousehold({ id: 'h-new', name: '我们家' })
    expect(useSessionStore.getState().households).toEqual([{ id: 'h-new', name: '我们家' }])
    expect(useSessionStore.getState().currentHouseholdId).toBe('h-new')
    expect(taroMock.getStorageSync(STORAGE_KEYS.household)).toBe('h-new')
  })
})
