/**
 * Fridge inventory API — Phase 2 design §5.1/§5.2 (đối chiếu backend
 * app/api/fridge.py).
 *
 * Response shapes (backend thật):
 * - GET /fridge?household_id&status=active&limit → `[inventory item]`.
 *   `status='active'` nghĩa là mọi item chưa consumed; backend trả
 *   `canonical_name` qua join master_ingredients và `days_left` là
 *   auto_expiry_date − hôm nay trong timezone của household.
 * - POST /fridge/{id}/consume (no body) → item đã chuyển consumed.
 * - POST /fridge/{id}/extend `{days}` → item với auto_expiry_date += days;
 *   item chưa có expiry thì cộng từ hôm nay. `days` mặc định backend là 3.
 */
import { request } from './http'

export type FridgeStatus = 'fresh' | 'expiring' | 'expired' | 'consumed'
export type FridgeQueryStatus = 'active' | FridgeStatus
export type StorageZone = 'frozen' | 'fridge' | 'pantry'

export interface FridgeItem {
  id: string
  household_id: string
  receipt_id: string | null
  receipt_line_id: string | null
  raw_name: string
  canonical_ingredient_id: string | null
  canonical_name: string | null
  quantity: number
  unit: string
  price: number | null
  currency: string
  storage_zone: StorageZone
  added_date: string | null
  auto_expiry_date: string | null
  status: FridgeStatus
  consumed_at: string | null
  created_at: string | null
  updated_at: string | null
  days_left: number | null
}

export const STORAGE_ZONE_LABELS: Record<string, string> = {
  frozen: '冷冻',
  fridge: '冷藏',
  pantry: '常温',
}

export function listFridge(
  householdId: string,
  opts?: {
    status?: FridgeQueryStatus
    expiringWithinDays?: number
    limit?: number
    offset?: number
  },
): Promise<FridgeItem[]> {
  const q = new URLSearchParams({
    household_id: householdId,
    status: opts?.status ?? 'active',
    limit: String(opts?.limit ?? 100),
    offset: String(opts?.offset ?? 0),
  })
  if (opts?.expiringWithinDays !== undefined) {
    q.set('expiring_within_days', String(opts.expiringWithinDays))
  }
  return request<FridgeItem[]>(`/fridge?${q.toString()}`)
}

export function consumeFridgeItem(itemId: string): Promise<FridgeItem> {
  return request<FridgeItem>(`/fridge/${itemId}/consume`, { method: 'POST' })
}

export function extendFridgeItem(itemId: string, days = 3): Promise<FridgeItem> {
  return request<FridgeItem>(`/fridge/${itemId}/extend`, {
    method: 'POST',
    body: { days },
  })
}

export function fridgeDisplayName(item: FridgeItem): string {
  return item.canonical_name ?? item.raw_name
}

/** Thứ tự backend: expiry sớm trước, item không expiry xuống cuối. */
export function sortFridgeItems(items: FridgeItem[]): FridgeItem[] {
  return [...items].sort((a, b) => {
    if (!a.auto_expiry_date && !b.auto_expiry_date) return 0
    if (!a.auto_expiry_date) return 1
    if (!b.auto_expiry_date) return -1
    return a.auto_expiry_date.localeCompare(b.auto_expiry_date)
  })
}

export function storageZoneLabel(zone: string): string {
  return STORAGE_ZONE_LABELS[zone] ?? zone
}

/** Nhãn hạn dùng trung thực từ `days_left` do backend tính theo timezone nhà. */
export function expiryLabel(item: FridgeItem): string {
  if (item.days_left === null) return '无保质期'
  if (item.days_left < 0) return `已过期 ${Math.abs(item.days_left)} 天`
  if (item.days_left === 0) return '今天过期'
  return `还剩 ${item.days_left} 天`
}

export type ExpiryTone = 'expired' | 'urgent' | 'fresh' | 'unknown'

export function expiryTone(item: FridgeItem): ExpiryTone {
  if (item.days_left === null) return 'unknown'
  if (item.days_left < 0) return 'expired'
  if (item.days_left <= 3) return 'urgent'
  return 'fresh'
}
