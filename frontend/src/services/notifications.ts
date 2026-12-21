/**
 * Notifications API — in-app notification channel (Phase 2 design §5/§6).
 *
 * Backend expose list + batch mark-read + respond Lazy Tracking. Trạng thái
 * read nằm trên server nên đồng bộ giữa các thiết bị; read vẫn là trạng thái
 * open/actionable cho tới khi respond đóng reminder.
 */
import { request } from './http'

export type NotificationType = 'expiry_reminder' | 'lazy_tracking' | 'maintenance_reminder' | 'system'
export type NotificationStatus = 'sent' | 'delivered' | 'read' | 'responded' | 'failed'
export type NotificationResponse = 'used_up' | 'extended'

export interface AppNotification {
  id: string
  user_id: string
  household_id: string
  type: NotificationType
  ref_type: string
  ref_id: string | null
  channel: string
  payload_json: Record<string, unknown> | null
  status: NotificationStatus
  response: string | null
  sent_at: string | null
  responded_at: string | null
  created_at: string | null
  read_at: string | null
}

export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = {
  expiry_reminder: '过期提醒',
  lazy_tracking: '快过期',
  maintenance_reminder: '保养提醒',
  system: '系统',
}

export const NOTIFICATION_RESPONSE_LABELS: Record<NotificationResponse, string> = {
  used_up: '已用完',
  extended: '再放三天',
}

export function listNotifications(
  householdId: string,
  opts?: { limit?: number; offset?: number },
): Promise<AppNotification[]> {
  const q = new URLSearchParams({
    household_id: householdId,
    limit: String(opts?.limit ?? 20),
    offset: String(opts?.offset ?? 0),
  })
  return request<AppNotification[]>(`/notifications?${q.toString()}`)
}

export function markNotificationsRead(ids: string[]): Promise<AppNotification[]> {
  return request<AppNotification[]>('/notifications/read', {
    method: 'POST',
    body: { ids },
  })
}

export function respondNotification(
  notificationId: string,
  response: NotificationResponse,
  days = 3,
): Promise<AppNotification> {
  return request<AppNotification>(`/notifications/${encodeURIComponent(notificationId)}/respond`, {
    method: 'POST',
    body: { response, days },
  })
}

/** Open = backend còn cho respond Lazy Tracking (sent/delivered/read). */
export function isOpenNotification(notification: Pick<AppNotification, 'status'>): boolean {
  return notification.status === 'sent' || notification.status === 'delivered' || notification.status === 'read'
}

/** Unread = open và chưa được mark-read trên server. */
export function isUnreadNotification(notification: Pick<AppNotification, 'status'>): boolean {
  return notification.status === 'sent' || notification.status === 'delivered'
}

export function canRespondNotification(notification: AppNotification): boolean {
  return notification.type === 'lazy_tracking' && isOpenNotification(notification)
}

function payloadString(notification: AppNotification, key: string): string | null {
  const value = notification.payload_json?.[key]
  return typeof value === 'string' && value.trim() ? value : null
}

/** Text hiển thị từ payload thật; fallback generic theo type, không bịa nội dung. */
export function notificationText(notification: AppNotification): string {
  const message = payloadString(notification, 'message')
  if (message) return message
  const title = payloadString(notification, 'title')
  if (title) return title
  if (notification.type === 'lazy_tracking') {
    const itemName = payloadString(notification, 'item_name')
    return itemName ? `${itemName}快过期了，请确认是否已用完。` : '食材快过期了，请确认是否已用完。'
  }
  if (notification.type === 'maintenance_reminder') {
    const equipmentName = payloadString(notification, 'equipment_name')
    return equipmentName ? `${equipmentName}需要保养。` : '有设备需要保养。'
  }
  if (notification.type === 'expiry_reminder') return '有食材即将过期。'
  return '系统通知'
}

export function notificationStatusText(notification: AppNotification): string {
  if (notification.status === 'responded') {
    if (notification.response === 'used_up' || notification.response === 'extended') {
      return `已处理 · ${NOTIFICATION_RESPONSE_LABELS[notification.response]}`
    }
    return '已处理'
  }
  if (notification.status === 'failed') return '失败'
  if (notification.status === 'read') return '已读'
  return '未读'
}
