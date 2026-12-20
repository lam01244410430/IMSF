/**
 * Unit tests — recipes.ts: public list/detail paths, idempotent actions và
 * helper hiển thị chỉ dùng field backend thật.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { taroMock, __resetTaroStorage } from '../test/taroMock'
import { STORAGE_KEYS } from './auth'
import {
  getRecipe,
  ingredientText,
  likeRecipe,
  listRecipes,
  recipeAttributes,
  recipeCredit,
  recipeMeta,
  saveRecipe,
  unlikeRecipe,
  unsaveRecipe,
} from './recipes'

beforeEach(() => {
  __resetTaroStorage()
  vi.clearAllMocks()
  taroMock.setStorageSync(STORAGE_KEYS.access, 'access-valid')
})

describe('recipes API paths', () => {
  it('listRecipes: limit/offset mặc định + ingredient filter khi có', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: { items: [], total: 0, limit: 20, offset: 0 } })
    await listRecipes({ ingredient: '鸡蛋' })
    const call = taroMock.request.mock.calls[0][0] as { url: string }
    expect(call.url).toContain('/api/v2/recipes?')
    expect(call.url).toContain('limit=20')
    expect(call.url).toContain('offset=0')
    expect(call.url).toContain('ingredient=%E9%B8%A1%E8%9B%8B')
  })

  it('getRecipe encode id/slug trong path', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: { id: 'r-1' } })
    await getRecipe('ga nuong')
    const call = taroMock.request.mock.calls[0][0] as { url: string }
    expect(call.url).toContain('/api/v2/recipes/ga%20nuong')
  })

  it('like/unlike/save/unsave đều là POST đúng endpoint, không body', async () => {
    taroMock.request.mockResolvedValue({ statusCode: 200, data: {} })
    await likeRecipe('r-1')
    await unlikeRecipe('r-1')
    await saveRecipe('r-1')
    await unsaveRecipe('r-1')
    const urls = taroMock.request.mock.calls.map((call) => (call[0] as { url: string }).url)
    expect(urls.some((url) => url.endsWith('/api/v2/recipes/r-1/like'))).toBe(true)
    expect(urls.some((url) => url.endsWith('/api/v2/recipes/r-1/unlike'))).toBe(true)
    expect(urls.some((url) => url.endsWith('/api/v2/recipes/r-1/save'))).toBe(true)
    expect(urls.some((url) => url.endsWith('/api/v2/recipes/r-1/unsave'))).toBe(true)
    for (const call of taroMock.request.mock.calls) {
      expect((call[0] as { method?: string }).method).toBe('POST')
      expect((call[0] as { data?: unknown }).data).toBeUndefined()
    }
  })
})

describe('recipe display helpers', () => {
  it('recipeMeta chỉ gồm cook_time thật + ingredient_count, không bịa servings', () => {
    expect(recipeMeta({ cook_time: 25, ingredient_count: 6 })).toBe('25 分钟 · 6 种食材')
    expect(recipeMeta({ cook_time: null, ingredient_count: 3 })).toBe('3 种食材')
  })

  it('recipeCredit ưu tiên user author, fallback author_name nguồn thật', () => {
    expect(recipeCredit({ author: { id: 'u-1', name: '小李' }, author_name: '美食天下' })).toBe('小李')
    expect(recipeCredit({ author: null, author_name: '美食天下' })).toBe('美食天下')
    expect(recipeCredit({ author: null, author_name: null })).toBeNull()
  })

  it('recipeAttributes chỉ nối category/difficulty/taste backend có', () => {
    expect(recipeAttributes({ category: '家常菜', difficulty: '简单', taste: '咸鲜' })).toBe('家常菜 · 简单 · 咸鲜')
    expect(recipeAttributes({ category: null, difficulty: '简单', taste: null })).toBe('简单')
    expect(recipeAttributes({ category: null, difficulty: null, taste: null })).toBe('')
  })

  it('ingredientText giữ quantity/unit thật và không hiện null', () => {
    expect(ingredientText({ name: '鸡蛋', quantity: 2, unit: '个' })).toBe('鸡蛋 · 2 个')
    expect(ingredientText({ name: '葱', quantity: null, unit: null })).toBe('葱')
    expect(ingredientText({ name: '盐', quantity: 0.5, unit: null })).toBe('盐 · 0.5')
  })
})
