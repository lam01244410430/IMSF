/**
 * Unit tests — shopping.ts: API paths/payloads + amount validation helpers.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { taroMock, __resetTaroStorage } from '../test/taroMock'
import { STORAGE_KEYS } from './auth'
import {
  addShoppingListItem,
  completeShoppingList,
  createShoppingList,
  createShoppingListFromRecipe,
  deleteShoppingListItem,
  formatCompletedDate,
  listShoppingLists,
  parseShoppingAmountText,
  patchShoppingListItem,
  shoppingAmountErrorText,
  shoppingItemQuantityText,
  type ShoppingList,
  type ShoppingListItem,
} from './shopping'

const item: ShoppingListItem = {
  id: 'item-1',
  shopping_list_id: 'list-1',
  master_ingredient_id: null,
  raw_name: '鸡蛋',
  amount: 2,
  unit: '个',
  checked: false,
  created_at: null,
  updated_at: null,
}

const list: ShoppingList = {
  id: 'list-1',
  household_id: 'h-1',
  source_recipe_id: null,
  status: 'open',
  completed_at: null,
  created_at: null,
  updated_at: null,
  items: [item],
}

beforeEach(() => {
  __resetTaroStorage()
  vi.clearAllMocks()
  taroMock.setStorageSync(STORAGE_KEYS.access, 'access-valid')
})

describe('shopping-list API paths', () => {
  it('listShoppingLists: household_id query', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: [list] })
    await expect(listShoppingLists('h-1')).resolves.toEqual([list])
    const url = (taroMock.request.mock.calls[0][0] as { url: string }).url
    expect(url).toContain('/api/v2/shopping-lists?')
    expect(url).toContain('household_id=h-1')
  })

  it('createShoppingList: POST household_id', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 201, data: list })
    await createShoppingList('h-1')
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: expect.stringContaining('/api/v2/shopping-lists'),
        data: { household_id: 'h-1' },
      }),
    )
  })

  it('createShoppingListFromRecipe: POST /from-recipe với household + recipe', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 201, data: list })
    await createShoppingListFromRecipe('h-1', 'r-1')
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: expect.stringContaining('/api/v2/shopping-lists/from-recipe'),
        data: { household_id: 'h-1', recipe_id: 'r-1' },
      }),
    )
  })

  it('addShoppingListItem: POST item body', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 201, data: item })
    await addShoppingListItem('list-1', { raw_name: '鸡蛋', amount: 2, unit: '个' })
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: expect.stringContaining('/api/v2/shopping-lists/list-1/items'),
        data: { raw_name: '鸡蛋', amount: 2, unit: '个' },
      }),
    )
  })

  it('patchShoppingListItem: PATCH field presence, explicit null được giữ', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: item })
    await patchShoppingListItem('list-1', 'item-1', { checked: true, amount: null, unit: null })
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'PATCH',
        url: expect.stringContaining('/api/v2/shopping-lists/list-1/items/item-1'),
        data: { checked: true, amount: null, unit: null },
      }),
    )
  })

  it('deleteShoppingListItem và completeShoppingList đúng endpoint', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 204, data: null })
    await deleteShoppingListItem('list-1', 'item-1')
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'DELETE',
        url: expect.stringContaining('/api/v2/shopping-lists/list-1/items/item-1'),
      }),
    )

    taroMock.request.mockResolvedValue({ statusCode: 200, data: { ...list, status: 'done' } })
    await completeShoppingList('list-1')
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: expect.stringContaining('/api/v2/shopping-lists/list-1/complete'),
      }),
    )
  })
})

describe('shopping amount helpers', () => {
  it('parseShoppingAmountText: optional blank, decimal comma và tối đa 2dp', () => {
    expect(parseShoppingAmountText('')).toEqual({ amount: null, error: null })
    expect(parseShoppingAmountText('  ')).toEqual({ amount: null, error: null })
    expect(parseShoppingAmountText('2')).toEqual({ amount: 2, error: null })
    expect(parseShoppingAmountText('0.5')).toEqual({ amount: 0.5, error: null })
    expect(parseShoppingAmountText('1,5')).toEqual({ amount: 1.5, error: null })
  })

  it('parseShoppingAmountText reject sai định dạng, <=0 và quá 2dp', () => {
    expect(parseShoppingAmountText('abc')).toEqual({ amount: null, error: 'invalid' })
    expect(parseShoppingAmountText('0')).toEqual({ amount: null, error: 'invalid' })
    expect(parseShoppingAmountText('-1')).toEqual({ amount: null, error: 'invalid' })
    expect(parseShoppingAmountText('1.005')).toEqual({ amount: null, error: 'scale' })
    expect(shoppingAmountErrorText('invalid')).toBe('请输入正确的数量')
    expect(shoppingAmountErrorText('scale')).toBe('数量最多保留两位小数')
  })

  it('display helpers không bịa quantity/date khi null', () => {
    expect(shoppingItemQuantityText({ amount: 2, unit: '个' })).toBe('2 个')
    expect(shoppingItemQuantityText({ amount: null, unit: 'kg' })).toBe('kg')
    expect(shoppingItemQuantityText({ amount: null, unit: null })).toBe('')
    expect(formatCompletedDate('2026-12-20T10:00:00Z')).toBe('2026-12-20')
    expect(formatCompletedDate(null)).toBe('—')
  })
})
