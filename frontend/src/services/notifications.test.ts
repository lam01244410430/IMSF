/**
 * Unit tests — notifications.ts: API paths/payloads và display helpers.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { taroMock, __resetTaroStorage } from '../test/taroMock'
import { STORAGE_KEYS } from './auth'
import {
  canRespondNotification,
  isOpenNotification,
  isUnreadNotification,
  listNotifications,
  markNotificationsRead,
  notificationStatusText,
  notificationText,
  respondNotification,
  type AppNotification,
} from './notifications'

const notification: AppNotification = {
  id: 'n-1',
  user_id: 'u-1',
  household_id: 'h-1',
  type: 'lazy_tracking',
  ref_type: 'inventory_item',
  ref_id: 'item-1',
  channel: 'in_app',
  payload_json: { item_name: '鸡蛋', actions: ['used_up', 'extended'] },
  status: 'sent',
  response: null,
  sent_at: '2026-12-20T08:00:00Z',
  responded_at: null,
  created_at: '2026-12-20T08:00:00Z',
  read_at: null,
}

beforeEach(() => {
  __resetTaroStorage()
  vi.clearAllMocks()
  taroMock.setStorageSync(STORAGE_KEYS.access, 'access-valid')
})

describe('notifications API paths', () => {
  it('listNotifications: household + pagination query', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: [notification] })
    await expect(listNotifications('h-1', { limit: 20, offset: 40 })).resolves.toEqual([notification])
    const url = (taroMock.request.mock.calls[0][0] as { url: string }).url
    expect(url).toContain('/api/v2/notifications?')
    expect(url).toContain('household_id=h-1')
    expect(url).toContain('limit=20')
    expect(url).toContain('offset=40')
  })

  it('markNotificationsRead: POST batch ids', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: [{ ...notification, status: 'read' }] })
    await markNotificationsRead(['n-1'])
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: expect.stringContaining('/api/v2/notifications/read'),
        data: { ids: ['n-1'] },
      }),
    )
  })

  it('respondNotification: POST response + days', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: { ...notification, status: 'responded' } })
    await respondNotification('n-1', 'extended', 3)
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: expect.stringContaining('/api/v2/notifications/n-1/respond'),
        data: { response: 'extended', days: 3 },
      }),
    )
  })
})

describe('notification display helpers', () => {
  it('open/canRespond đúng contract backend', () => {
    expect(isOpenNotification({ status: 'sent' })).toBe(true)
    expect(isOpenNotification({ status: 'delivered' })).toBe(true)
    expect(isOpenNotification({ status: 'read' })).toBe(true)
    expect(isOpenNotification({ status: 'responded' })).toBe(false)
    expect(isUnreadNotification({ status: 'sent' })).toBe(true)
    expect(isUnreadNotification({ status: 'delivered' })).toBe(true)
    expect(isUnreadNotification({ status: 'read' })).toBe(false)
    expect(isUnreadNotification({ status: 'responded' })).toBe(false)
    expect(canRespondNotification(notification)).toBe(true)
    expect(canRespondNotification({ ...notification, type: 'maintenance_reminder' })).toBe(false)
    expect(canRespondNotification({ ...notification, status: 'responded' })).toBe(false)
  })

  it('notificationText dùng payload thật trước fallback generic', () => {
    expect(notificationText(notification)).toBe('鸡蛋快过期了，请确认是否已用完。')
    expect(notificationText({ ...notification, payload_json: { message: 'custom message' } })).toBe('custom message')
    expect(notificationText({ ...notification, payload_json: null })).toBe('食材快过期了，请确认是否已用完。')
    expect(
      notificationText({
        ...notification,
        type: 'maintenance_reminder',
        payload_json: { equipment_name: '空气净化器' },
      }),
    ).toBe('空气净化器需要保养。')
    expect(notificationText({ ...notification, type: 'system', payload_json: null })).toBe('系统通知')
  })

  it('status text phản ánh read/unread server thật; responded kèm response', () => {
    expect(notificationStatusText(notification)).toBe('未读')
    expect(notificationStatusText({ ...notification, status: 'delivered' })).toBe('未读')
    expect(notificationStatusText({ ...notification, status: 'read' })).toBe('已读')
    expect(notificationStatusText({ ...notification, status: 'failed' })).toBe('失败')
    expect(notificationStatusText({ ...notification, status: 'responded', response: 'used_up' })).toBe('已处理 · 已用完')
    expect(notificationStatusText({ ...notification, status: 'responded', response: 'extended' })).toBe('已处理 · 再放三天')
  })
})
