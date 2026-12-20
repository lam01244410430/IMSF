/**
 * Shopping-list API — Phase 2 design §3.2/§5.1/§5.2 (đối chiếu backend
 * app/api/shopping_lists.py).
 *
 * Một household chỉ có tối đa một open list. `PATCH item` theo field
 * presence: omitted giữ nguyên, explicit null xóa amount/unit optional.
 * Complete là terminal; list done chỉ đọc.
 */
import { request } from './http'

export type ShoppingListStatus = 'open' | 'done'

export interface ShoppingListItem {
  id: string
  shopping_list_id: string
  master_ingredient_id: string | null
  raw_name: string
  amount: number | null
  unit: string | null
  checked: boolean
  created_at: string | null
  updated_at: string | null
}

export interface ShoppingList {
  id: string
  household_id: string
  source_recipe_id: string | null
  status: ShoppingListStatus
  completed_at: string | null
  created_at: string | null
  updated_at: string | null
  items: ShoppingListItem[]
}

export interface ShoppingListItemCreateInput {
  raw_name: string
  amount?: number
  unit?: string
}

export interface ShoppingListItemPatchInput {
  checked?: boolean
  amount?: number | null
  unit?: string | null
}

export function listShoppingLists(householdId: string): Promise<ShoppingList[]> {
  const q = new URLSearchParams({ household_id: householdId })
  return request<ShoppingList[]>(`/shopping-lists?${q.toString()}`)
}

export function createShoppingList(householdId: string): Promise<ShoppingList> {
  return request<ShoppingList>('/shopping-lists', {
    method: 'POST',
    body: { household_id: householdId },
  })
}

export function createShoppingListFromRecipe(householdId: string, recipeId: string): Promise<ShoppingList> {
  return request<ShoppingList>('/shopping-lists/from-recipe', {
    method: 'POST',
    body: { household_id: householdId, recipe_id: recipeId },
  })
}

export function addShoppingListItem(
  listId: string,
  body: ShoppingListItemCreateInput,
): Promise<ShoppingListItem> {
  return request<ShoppingListItem>(`/shopping-lists/${encodeURIComponent(listId)}/items`, {
    method: 'POST',
    body,
  })
}

export function patchShoppingListItem(
  listId: string,
  itemId: string,
  body: ShoppingListItemPatchInput,
): Promise<ShoppingListItem> {
  // wx.request không hỗ trợ PATCH; backend expose PUT alias với cùng
  // field-presence semantics (omitted giữ nguyên, explicit null xóa).
  return request<ShoppingListItem>(
    `/shopping-lists/${encodeURIComponent(listId)}/items/${encodeURIComponent(itemId)}`,
    { method: 'PUT', body },
  )
}

export function deleteShoppingListItem(listId: string, itemId: string): Promise<void> {
  return request<void>(
    `/shopping-lists/${encodeURIComponent(listId)}/items/${encodeURIComponent(itemId)}`,
    { method: 'DELETE' },
  )
}

export function completeShoppingList(listId: string): Promise<ShoppingList> {
  return request<ShoppingList>(`/shopping-lists/${encodeURIComponent(listId)}/complete`, { method: 'POST' })
}

export type ShoppingAmountError = 'invalid' | 'scale'

/** Parse amount theo contract backend: optional, >0, tối đa 2 chữ số thập phân. */
export function parseShoppingAmountText(
  raw: string,
): { amount: number | null; error: null } | { amount: null; error: ShoppingAmountError } {
  const trimmed = raw.trim()
  if (!trimmed) return { amount: null, error: null }
  const normalized = trimmed.replace(',', '.')
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)) return { amount: null, error: 'invalid' }
  const amount = Number(normalized)
  if (!Number.isFinite(amount) || amount <= 0) return { amount: null, error: 'invalid' }
  const fraction = normalized.split('.')[1] ?? ''
  if (fraction.length > 2) return { amount: null, error: 'scale' }
  return { amount, error: null }
}

export function shoppingAmountErrorText(error: ShoppingAmountError): string {
  return error === 'scale' ? '数量最多保留两位小数' : '请输入正确的数量'
}

export function shoppingItemQuantityText(item: Pick<ShoppingListItem, 'amount' | 'unit'>): string {
  return [item.amount, item.unit].filter((part) => part !== null && part !== '').join(' ')
}

export function formatCompletedDate(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10)
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${mm}-${dd}`
}
