/**
 * Households API — Phase 1 §5.1 (đối chiếu app/api/households.py).
 * GET /households → [{id, name, default_currency, timezone, locale,
 * created_at, role}]. POST /households {name} → 201 household (creator là owner).
 */
import { request } from './http'

export interface Household {
  id: string
  name: string
  default_currency: string
  timezone: string
  locale: string
  created_at: string | null
  role: string
}

export function listHouseholds(): Promise<Household[]> {
  return request<Household[]>('/households')
}

export function createHousehold(name: string): Promise<Household> {
  return request<Household>('/households', { method: 'POST', body: { name } })
}

export interface HouseholdInvite {
  id: string
  household_id: string
  code: string
  created_at: string | null
  expires_at: string
}

export interface HouseholdInviteMetadata {
  id: string
  household_id: string
  created_at: string | null
  expires_at: string | null
}

export interface HouseholdMember {
  user_id: string
  name: string
  role: string
  joined_at: string | null
  is_self: boolean
}

export function createHouseholdInvite(householdId: string): Promise<HouseholdInvite> {
  return request<HouseholdInvite>(`/households/${householdId}/invites`, { method: 'POST' })
}

export function joinHousehold(code: string): Promise<Household> {
  return request<Household>('/households/join', { method: 'POST', body: { code } })
}

export function listHouseholdMembers(householdId: string): Promise<HouseholdMember[]> {
  return request<HouseholdMember[]>(`/households/${householdId}/members`)
}

export function listHouseholdInvites(householdId: string): Promise<HouseholdInviteMetadata[]> {
  return request<HouseholdInviteMetadata[]>(`/households/${householdId}/invites`)
}

export function revokeHouseholdInvite(householdId: string, inviteId: string): Promise<void> {
  return request<void>(`/households/${householdId}/invites/${inviteId}`, { method: 'DELETE' })
}

export function removeHouseholdMember(householdId: string, userId: string): Promise<void> {
  return request<void>(`/households/${householdId}/members/${userId}`, { method: 'DELETE' })
}
