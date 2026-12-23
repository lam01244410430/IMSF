/** Unit tests — household sharing API paths and payloads. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { taroMock, __resetTaroStorage } from '../test/taroMock'
import { STORAGE_KEYS } from './auth'
import {
  createHouseholdInvite,
  joinHousehold,
  listHouseholdInvites,
  listHouseholdMembers,
  removeHouseholdMember,
  revokeHouseholdInvite,
} from './households'

beforeEach(() => {
  __resetTaroStorage()
  vi.clearAllMocks()
  taroMock.setStorageSync(STORAGE_KEYS.access, 'access-valid')
})

describe('household sharing API paths', () => {
  it('createHouseholdInvite posts without a body', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 201, data: { id: 'i-1', code: 'abc' } })
    await createHouseholdInvite('h-1')
    expect(taroMock.request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      url: expect.stringContaining('/api/v2/households/h-1/invites'),
      data: undefined,
    }))
  })

  it('joinHousehold posts only the trimmed code payload supplied by caller', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: { id: 'h-1' } })
    await joinHousehold('abc123')
    expect(taroMock.request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      url: expect.stringContaining('/api/v2/households/join'),
      data: { code: 'abc123' },
    }))
  })

  it('member and invite management use scoped REST paths', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: [] })
    await listHouseholdMembers('h-1')
    await listHouseholdInvites('h-1')
    expect(taroMock.request).toHaveBeenNthCalledWith(1, expect.objectContaining({
      method: 'GET',
      url: expect.stringContaining('/api/v2/households/h-1/members'),
    }))
    expect(taroMock.request).toHaveBeenNthCalledWith(2, expect.objectContaining({
      method: 'GET',
      url: expect.stringContaining('/api/v2/households/h-1/invites'),
    }))

    taroMock.request.mockResolvedValue({ statusCode: 204, data: null })
    await revokeHouseholdInvite('h-1', 'i-1')
    await removeHouseholdMember('h-1', 'u-2')
    expect(taroMock.request).toHaveBeenNthCalledWith(3, expect.objectContaining({
      method: 'DELETE',
      url: expect.stringContaining('/api/v2/households/h-1/invites/i-1'),
    }))
    expect(taroMock.request).toHaveBeenNthCalledWith(4, expect.objectContaining({
      method: 'DELETE',
      url: expect.stringContaining('/api/v2/households/h-1/members/u-2'),
    }))
  })
})
