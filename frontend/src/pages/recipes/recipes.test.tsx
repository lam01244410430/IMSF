/**
 * Component test — Recipes tab: public list thật, card metadata chỉ từ field
 * backend có, pagination rõ ràng và empty/error states không CTA đăng bài.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import Recipes from './index'
import { taroMock } from '../../test/taroMock'
import { listRecipes, type RecipeListItem } from '../../services/recipes'

vi.mock('../../services/recipes', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/recipes')>()
  return { ...actual, listRecipes: vi.fn() }
})

const mockList = vi.mocked(listRecipes)

function recipe(id: string, title: string, overrides: Partial<RecipeListItem> = {}): RecipeListItem {
  return {
    id,
    title,
    cover_image: null,
    cook_time: 25,
    ingredient_count: 5,
    likes_count: 12,
    created_at: '2026-12-01T10:00:00Z',
    author: null,
    description: null,
    source_url: 'https://m.meishichina.com/recipe/1',
    category: '家常菜',
    language: 'zh',
    difficulty: '简单',
    taste: '咸鲜',
    slug: id,
    author_name: '美食天下',
    ...overrides,
  }
}

function page(items: RecipeListItem[], total: number, offset = 0) {
  return { items, total, limit: 20, offset }
}

function renderRecipes() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return render(<Recipes />, { wrapper })
}

beforeEach(() => {
  vi.clearAllMocks()
  mockList.mockResolvedValue(page([], 0))
})

afterEach(() => {
  cleanup()
})

describe('Recipes tab', () => {
  it('render card thật: title, cook time, ingredient count, credit và like count; không có servings bịa', async () => {
    mockList.mockResolvedValue(page([
      recipe('r-1', '番茄炒蛋'),
      recipe('r-2', '鸡肉汤', { author: { id: 'u-1', name: '小李' }, author_name: null, cook_time: null, likes_count: 0 }),
    ], 2))
    renderRecipes()
    expect(await screen.findByText('番茄炒蛋')).toBeTruthy()
    expect(screen.getByText('25 分钟 · 5 种食材')).toBeTruthy()
    expect(screen.getByText('美食天下')).toBeTruthy()
    expect(screen.getByText('点赞 12')).toBeTruthy()
    expect(screen.getByText('鸡肉汤')).toBeTruthy()
    expect(screen.getByText('5 种食材')).toBeTruthy()
    expect(screen.getByText('小李')).toBeTruthy()
    expect(screen.getByText('点赞 0')).toBeTruthy()
    expect(screen.queryByText(/份/)).toBeNull()
  })

  it('bấm card navigate tới recipe detail route', async () => {
    mockList.mockResolvedValue(page([recipe('r-1', '番茄炒蛋')], 1))
    renderRecipes()
    fireEvent.click(await screen.findByText('番茄炒蛋'))
    expect(taroMock.navigateTo).toHaveBeenCalledWith({ url: '/pages/recipe/index?id=r-1' })
  })

  it('có thêm trang thì hiện 加载更多 và fetch offset kế tiếp', async () => {
    mockList.mockImplementation(async (opts) => {
      if ((opts?.offset ?? 0) === 0) {
        return page([recipe('r-1', '第一页'), ...Array.from({ length: 19 }, (_, i) => recipe(`r-fill-${i}`, `填充${i}`))], 21, 0)
      }
      return page([recipe('r-2', '第二页')], 21, 20)
    })
    renderRecipes()
    expect(await screen.findByText('第一页')).toBeTruthy()
    fireEvent.click(screen.getByText('加载更多'))
    expect(await screen.findByText('第二页')).toBeTruthy()
    expect(mockList).toHaveBeenLastCalledWith({ limit: 20, offset: 20 })
  })


  it('load more lỗi vẫn giữ recipes đã tải và hiện cảnh báo stale data', async () => {
    mockList.mockImplementation(async (opts) => {
      if ((opts?.offset ?? 0) === 0) {
        return page([recipe('r-1', '第一页'), ...Array.from({ length: 19 }, (_, i) => recipe(`r-fill-${i}`, `填充${i}`))], 21, 0)
      }
      throw new Error('network down')
    })
    renderRecipes()
    expect(await screen.findByText('第一页')).toBeTruthy()
    fireEvent.click(screen.getByText('加载更多'))
    expect(await screen.findByText('刷新失败，当前显示的是上次加载的数据')).toBeTruthy()
    expect(screen.getByText('第一页')).toBeTruthy()
  })

  it('search theo ingredient gọi backend filter và clear quay về list đầy đủ', async () => {
    mockList.mockImplementation(async (opts) => {
      if (opts?.ingredient === '鸡蛋') return page([recipe('r-egg', '番茄炒蛋')], 1, 0)
      return page([recipe('r-all', '鸡肉汤')], 1, 0)
    })
    renderRecipes()
    expect(await screen.findByText('鸡肉汤')).toBeTruthy()

    fireEvent.change(screen.getByPlaceholderText('按食材搜索，比如：鸡蛋'), {
      target: { value: '鸡蛋' },
    })
    fireEvent.click(screen.getByText('搜索'))
    expect(await screen.findByText('番茄炒蛋')).toBeTruthy()
    expect(screen.queryByText('鸡肉汤')).toBeNull()
    expect(screen.getByText('食材：鸡蛋')).toBeTruthy()
    expect(mockList).toHaveBeenLastCalledWith({ ingredient: '鸡蛋', limit: 20, offset: 0 })

    fireEvent.click(screen.getByText('清除筛选'))
    expect(await screen.findByText('鸡肉汤')).toBeTruthy()
    expect(screen.queryByText('食材：鸡蛋')).toBeNull()
    expect(mockList).toHaveBeenLastCalledWith({ limit: 20, offset: 0 })
  })

  it('ingredient không khớp hiện trạng thái rỗng đúng tên filter', async () => {
    mockList.mockImplementation(async (opts) => (
      opts?.ingredient ? page([], 0, 0) : page([recipe('r-all', '鸡肉汤')], 1, 0)
    ))
    renderRecipes()
    expect(await screen.findByText('鸡肉汤')).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText('按食材搜索，比如：鸡蛋'), {
      target: { value: '牛肉' },
    })
    fireEvent.click(screen.getByText('搜索'))
    expect(await screen.findByText('没有找到使用「牛肉」的菜谱')).toBeTruthy()
    expect(screen.getByText('试试其他食材，或清除筛选查看全部菜谱。')).toBeTruthy()
  })

  it('empty state trung thực và không có CTA đăng recipe (posting deferred)', async () => {
    renderRecipes()
    expect(await screen.findByText('还没有菜谱')).toBeTruthy()
    expect(screen.queryByText('去上传小票')).toBeNull()
    expect(screen.queryByText('发布菜谱')).toBeNull()
  })

  it('error panel retry gọi lại API', async () => {
    mockList.mockRejectedValueOnce(new Error('network down'))
    mockList.mockResolvedValueOnce(page([recipe('r-1', '番茄炒蛋')], 1))
    renderRecipes()
    expect(await screen.findByText('加载菜谱失败，请检查网络后重试')).toBeTruthy()
    fireEvent.click(screen.getByText('重试'))
    expect(await screen.findByText('番茄炒蛋')).toBeTruthy()
    expect(mockList).toHaveBeenCalledTimes(2)
  })
})
