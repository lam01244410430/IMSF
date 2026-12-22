/**
 * Equipment maintenance API — parity with the existing web /app/maintenance
 * client and backend app/api/equipments.py.
 *
 * - GET /equipments?household_id → equipment rows with server-computed
 *   next_maintenance_date and days_until_maintenance in the household timezone.
 * - GET /equipments/{id}/maintenance → history, newest first.
 * - POST /equipments/{id}/maintenance → creates the log and updates the
 *   equipment atomically; positive cost also creates a ledger transaction.
 *   cost=0 intentionally does not create a transaction because
 *   transactions.amount is CHECK > 0.
 */
import { request } from './http'
import type { Currency } from '../utils/format'
import type { Transaction } from './transactions'

export type MaintenanceType = 'cleaning' | 'filter_replace' | 'repair' | 'inspection'

export const MAINTENANCE_TYPES: readonly MaintenanceType[] = [
  'cleaning',
  'filter_replace',
  'repair',
  'inspection',
]

export const MAINTENANCE_TYPE_LABELS: Record<MaintenanceType, string> = {
  cleaning: '清洁',
  filter_replace: '更换滤芯',
  repair: '维修',
  inspection: '检查',
}

export interface Equipment {
  id: string
  household_id: string
  type: string
  name: string | null
  device_type: string
  brand_model: string | null
  usage_intensity: string | null
  last_maintained_at: string | null
  next_maintenance_date: string | null
  rag_maintenance_notes: string | null
  status: string
  household_size: number | null
  usage_per_week: number | null
  maintenance_interval_days: number | null
  created_at: string | null
  updated_at: string | null
  days_until_maintenance: number | null
}

export interface MaintenanceLog {
  id: string
  equipment_id: string
  performed_at: string | null
  maintenance_type: MaintenanceType
  note: string | null
  cost: number | null
  currency: string | null
  transaction_id: string | null
  created_at: string | null
  updated_at: string | null
}

export interface MaintenanceCreateInput {
  performed_at: string
  maintenance_type: MaintenanceType
  note?: string | null
  cost?: number | null
  currency?: Currency | null
}

export interface MaintenanceCreateResult {
  log: MaintenanceLog
  equipment: Equipment
  transaction: Transaction | null
}

export function listEquipments(householdId: string): Promise<Equipment[]> {
  const q = new URLSearchParams({ household_id: householdId })
  return request<Equipment[]>(`/equipments?${q.toString()}`)
}

export function getMaintenanceHistory(
  equipmentId: string,
  opts?: { limit?: number; offset?: number },
): Promise<MaintenanceLog[]> {
  const q = new URLSearchParams()
  if (opts?.limit !== undefined) q.set('limit', String(opts.limit))
  if (opts?.offset !== undefined) q.set('offset', String(opts.offset))
  const query = q.toString()
  const suffix = query ? `?${query}` : ''
  return request<MaintenanceLog[]>(`/equipments/${equipmentId}/maintenance${suffix}`)
}

export function logMaintenance(
  equipmentId: string,
  body: MaintenanceCreateInput,
): Promise<MaintenanceCreateResult> {
  return request<MaintenanceCreateResult>(`/equipments/${equipmentId}/maintenance`, {
    method: 'POST',
    body,
  })
}

export function equipmentDisplayName(equipment: Equipment): string {
  return equipment.name ?? equipment.type
}

/** 0 is a valid explicit maintenance cost; empty input is the only null case. */
export function validateMaintenanceCostText(text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return '费用请输入正确的金额（最多两位小数）'
  return null
}
