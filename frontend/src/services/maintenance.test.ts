import { beforeEach, describe, expect, it, vi } from 'vitest'
import { taroMock, __resetTaroStorage } from '../test/taroMock'
import { STORAGE_KEYS } from './auth'
import {
  equipmentDisplayName,
  getMaintenanceHistory,
  listEquipments,
  logMaintenance,
  MAINTENANCE_TYPE_LABELS,
  validateMaintenanceCostText,
  type Equipment,
} from './maintenance'

const equipment: Equipment = {
  id: 'eq-1',
  household_id: 'h-1',
  type: 'air_purifier',
  name: '空气净化器',
  device_type: 'air_purifier',
  brand_model: null,
  usage_intensity: null,
  last_maintained_at: null,
  next_maintenance_date: '2026-12-30',
  rag_maintenance_notes: null,
  status: 'active',
  household_size: null,
  usage_per_week: null,
  maintenance_interval_days: 90,
  created_at: null,
  updated_at: null,
  days_until_maintenance: 8,
}

beforeEach(() => {
  __resetTaroStorage()
  vi.clearAllMocks()
  taroMock.setStorageSync(STORAGE_KEYS.access, 'access-valid')
})

describe('maintenance API paths', () => {
  it('listEquipments gửi household_id query', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: [equipment] })
    const result = await listEquipments('h-1')
    expect(result).toEqual([equipment])
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringContaining('/api/v2/equipments?household_id=h-1') }),
    )
  })

  it('getMaintenanceHistory GET history endpoint', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: [] })
    await getMaintenanceHistory('eq-1')
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringContaining('/api/v2/equipments/eq-1/maintenance') }),
    )
  })

  it('getMaintenanceHistory gửi limit/offset phân trang khi có', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: [] })
    await getMaintenanceHistory('eq-1', { limit: 20, offset: 40 })
    const url = (taroMock.request.mock.calls[0][0] as { url: string }).url
    expect(url).toContain('/api/v2/equipments/eq-1/maintenance?')
    expect(url).toContain('limit=20')
    expect(url).toContain('offset=40')
  })

  it('logMaintenance POST body nguyên vẹn, gồm cost 0 khi caller truyền 0', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 201, data: { log: null, equipment, transaction: null } })
    await logMaintenance('eq-1', {
      performed_at: '2026-12-22T00:00:00+08:00',
      maintenance_type: 'filter_replace',
      note: null,
      cost: 0,
      currency: 'CNY',
    })
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: expect.stringContaining('/api/v2/equipments/eq-1/maintenance'),
        data: {
          performed_at: '2026-12-22T00:00:00+08:00',
          maintenance_type: 'filter_replace',
          note: null,
          cost: 0,
          currency: 'CNY',
        },
      }),
    )
  })
})

describe('maintenance helpers', () => {
  it('display name ưu tiên name, fallback type', () => {
    expect(equipmentDisplayName(equipment)).toBe('空气净化器')
    expect(equipmentDisplayName({ ...equipment, name: null })).toBe('air_purifier')
  })

  it('cost validation cho phép rỗng và 0, chặn quá 2 số thập phân hoặc không phải số', () => {
    expect(validateMaintenanceCostText('')).toBeNull()
    expect(validateMaintenanceCostText('0')).toBeNull()
    expect(validateMaintenanceCostText('12.50')).toBeNull()
    expect(validateMaintenanceCostText('1.005')).toBe('费用请输入正确的金额（最多两位小数）')
    expect(validateMaintenanceCostText('abc')).toBe('费用请输入正确的金额（最多两位小数）')
  })

  it('maintenance type labels khớp backend enum', () => {
    expect(MAINTENANCE_TYPE_LABELS).toEqual({
      cleaning: '清洁',
      filter_replace: '更换滤芯',
      repair: '维修',
      inspection: '检查',
    })
  })
})
