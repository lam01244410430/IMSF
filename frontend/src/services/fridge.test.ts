/**
 * Unit tests — fridge.ts: API paths/payloads + expiry display helpers.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { taroMock, __resetTaroStorage } from '../test/taroMock'
import { STORAGE_KEYS } from './auth'
import {
  consumeFridgeItem,
  expiryLabel,
  expiryTone,
  extendFridgeItem,
  fridgeDisplayName,
  listFridge,
  sortFridgeItems,
  storageZoneLabel,
  type FridgeItem,
} from './fridge'

const item: FridgeItem = {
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

beforeEach(() => {
  __resetTaroStorage()
  vi.clearAllMocks()
  taroMock.setStorageSync(STORAGE_KEYS.access, 'access-valid')
})

describe('fridge API paths', () => {
  it('listFridge: household_id + status=active + pagination mặc định', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: [item] })
    const result = await listFridge('h-1')
    expect(result).toEqual([item])
    const url = (taroMock.request.mock.calls[0][0] as { url: string }).url
    expect(url).toContain('/api/v2/fridge?')
    expect(url).toContain('household_id=h-1')
    expect(url).toContain('status=active')
    expect(url).toContain('limit=100')
    expect(url).toContain('offset=0')
  })

  it('listFridge: expiring_within_days đi vào query khi được truyền', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: [] })
    await listFridge('h-1', { status: 'expiring', expiringWithinDays: 3, limit: 20, offset: 20 })
    const url = (taroMock.request.mock.calls[0][0] as { url: string }).url
    expect(url).toContain('status=expiring')
    expect(url).toContain('expiring_within_days=3')
    expect(url).toContain('limit=20')
    expect(url).toContain('offset=20')
  })

  it('consumeFridgeItem: POST /fridge/{id}/consume không body', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: { ...item, status: 'consumed' } })
    await consumeFridgeItem('item-1')
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: expect.stringContaining('/api/v2/fridge/item-1/consume'),
      }),
    )
  })

  it('extendFridgeItem: POST /fridge/{id}/extend với days', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: item })
    await extendFridgeItem('item-1', 3)
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: expect.stringContaining('/api/v2/fridge/item-1/extend'),
        data: { days: 3 },
      }),
    )
  })
})

describe('fridge display helpers', () => {
  it('canonical_name ưu tiên hơn raw_name', () => {
    expect(fridgeDisplayName(item)).toBe('牛奶')
    expect(fridgeDisplayName({ ...item, canonical_name: null })).toBe('sữa tươi')
  })

  it('storage zone labels zh-CN cho các zone backend', () => {
    expect(storageZoneLabel('frozen')).toBe('冷冻')
    expect(storageZoneLabel('fridge')).toBe('冷藏')
    expect(storageZoneLabel('pantry')).toBe('常温')
    expect(storageZoneLabel('cellar')).toBe('cellar')
  })

  it('expiryLabel phản ánh đúng days_left do backend tính', () => {
    expect(expiryLabel({ ...item, days_left: null })).toBe('无保质期')
    expect(expiryLabel({ ...item, days_left: -2 })).toBe('已过期 2 天')
    expect(expiryLabel({ ...item, days_left: 0 })).toBe('今天过期')
    expect(expiryLabel({ ...item, days_left: 5 })).toBe('还剩 5 天')
  })

  it('expiryTone: expired < urgent <= 3 ngày < fresh; null là unknown', () => {
    expect(expiryTone({ ...item, days_left: -1 })).toBe('expired')
    expect(expiryTone({ ...item, days_left: 0 })).toBe('urgent')
    expect(expiryTone({ ...item, days_left: 3 })).toBe('urgent')
    expect(expiryTone({ ...item, days_left: 4 })).toBe('fresh')
    expect(expiryTone({ ...item, days_left: null })).toBe('unknown')
  })

  it('sortFridgeItems giữ thứ tự backend: expiry sớm trước, null cuối', () => {
    const early = { ...item, id: 'early', auto_expiry_date: '2026-12-21' }
    const late = { ...item, id: 'late', auto_expiry_date: '2026-12-25' }
    const noExpiry = { ...item, id: 'none', auto_expiry_date: null }
    expect(sortFridgeItems([noExpiry, late, early]).map((x) => x.id)).toEqual(['early', 'late', 'none'])
  })
})
