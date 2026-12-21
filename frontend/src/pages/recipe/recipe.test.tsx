/**
 * Component test — Recipe detail: public detail render đủ field thật và
 * like/save auth-aware theo đúng endpoint idempotent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import RecipeDetailPage from './index'
import { taroMock, __resetTaroStorage } from '../../test/taroMock'
import { STORAGE_KEYS } from '../../services/auth'
import { ApiError } from '../../services/errors'
import {
  getRecipe,
  likeRecipe,
  saveRecipe,
  unlikeRecipe,
  unsaveRecipe,
  type RecipeDetail,
} from '../../services/recipes'
import { createShoppingListFromRecipe } from '../../services/shopping'
import { useSessionStore } from '../../store/session'

vi.mock('../../services/recipes', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/recipes')>()
  return {
    ...actual,
    getRecipe: vi.fn(),
    likeRecipe: vi.fn(),
    unlikeRecipe: vi.fn(),
    saveRecipe: vi.fn(),
    unsaveRecipe: vi.fn(),
  }
})

vi.mock('../../services/shopping', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/shopping')>()
  return {
    ...actual,
    createShoppingListFromRecipe: vi.fn(),
  }
})

const mockGet = vi.mocked(getRecipe)
const mockLike = vi.mocked(likeRecipe)
const mockUnlike = vi.mocked(unlikeRecipe)
const mockSave = vi.mocked(saveRecipe)
const mockUnsave = vi.mocked(unsaveRecipe)
const mockCreateShoppingList = vi.mocked(createShoppingListFromRecipe)

const detail: RecipeDetail = {
  id: 'r-1',
  title: '番茄炒蛋',
  cover_image: null,
  cook_time: 15,
  ingredient_count: 2,
  likes_count: 8,
  created_at: '2026-12-01T10:00:00Z',
  author: { id: 'u-1', name: '小李' },
  description: '酸甜下饭的一道家常菜。',
  source_url: null,
  category: '家常菜',
  language: 'zh',
  difficulty: '简单',
  taste: '咸鲜',
  slug: 'fanqiechaodan',
  author_name: null,
  liked: false,
  saved: false,
  ingredients: [
    { name: '鸡蛋', quantity: 2, unit: '个' },
    { name: '番茄', quantity: 1, unit: '个' },
  ],
  steps: [
    { text: '鸡蛋打散。', image: null },
    { text: '番茄切块后下锅炒熟。', image: null },
  ],
  comment_count: 0,
  saved_count: 3,
  author_recipe_count: 4,
}

function renderDetail() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return render(<RecipeDetailPage />, { wrapper })
}

beforeEach(() => {
  vi.clearAllMocks()
  taroMock.useRouter.mockReturnValue({ params: { id: 'r-1' } })
  mockGet.mockResolvedValue(detail)
  mockLike.mockResolvedValue({ id: 'r-1', likes_count: 9, liked: true })
  mockUnlike.mockResolvedValue({ id: 'r-1', likes_count: 8, liked: false })
  mockSave.mockResolvedValue({ id: 'r-1', saved: true })
  mockUnsave.mockResolvedValue({ id: 'r-1', saved: false })
  mockCreateShoppingList.mockResolvedValue({
    id: 'list-1',
    household_id: 'h-1',
    source_recipe_id: 'r-1',
    status: 'open',
    completed_at: null,
    created_at: null,
    updated_at: null,
    items: [],
  })
  __resetTaroStorage()
  taroMock.setStorageSync(STORAGE_KEYS.access, 'access-valid')
})

afterEach(() => {
  cleanup()
  __resetTaroStorage()
  useSessionStore.setState({ isLoggedIn: false, user: null, currentHouseholdId: null, households: [] })
})

describe('Recipe detail page', () => {
  it('render title/meta/author/description/ingredients/steps từ dữ liệu thật', async () => {
    renderDetail()
    expect(await screen.findByText('番茄炒蛋')).toBeTruthy()
    expect(screen.getByText('15 分钟 · 2 种食材 · 点赞 8 · 收藏 3')).toBeTruthy()
    expect(screen.getByText('小李 · 4 篇菜谱')).toBeTruthy()
    expect(screen.getByText('酸甜下饭的一道家常菜。')).toBeTruthy()
    expect(screen.getByText('鸡蛋 · 2 个')).toBeTruthy()
    expect(screen.getByText('番茄 · 1 个')).toBeTruthy()
    expect(screen.getByText('鸡蛋打散。')).toBeTruthy()
    expect(screen.getByText('番茄切块后下锅炒熟。')).toBeTruthy()
  })

  it('user chưa login thấy CTA login thay vì action like/save', async () => {
    taroMock.removeStorageSync(STORAGE_KEYS.access)
    renderDetail()
    expect(await screen.findByText('登录后可点赞和收藏')).toBeTruthy()
    expect(screen.getByText('去登录')).toBeTruthy()
    expect(screen.queryByText('点赞')).toBeNull()
    expect(screen.queryByText('收藏')).toBeNull()
  })


  it('cold launch còn token trong storage vẫn hiện action dù session store chưa bootstrap', async () => {
    renderDetail()
    expect(await screen.findByLabelText('点赞 番茄炒蛋')).toBeTruthy()
    expect(screen.getByLabelText('收藏 番茄炒蛋')).toBeTruthy()
    expect(screen.queryByText('登录后可点赞和收藏')).toBeNull()
  })


  it('publicGet clear credential trong lúc load thì detail đổi sang login prompt, không hiện action chết', async () => {
    mockGet.mockImplementation(async () => {
      taroMock.removeStorageSync(STORAGE_KEYS.access)
      return detail
    })
    renderDetail()
    expect(await screen.findByText('登录后可点赞和收藏')).toBeTruthy()
    expect(screen.queryByLabelText('点赞 番茄炒蛋')).toBeNull()
    expect(screen.queryByLabelText('收藏 番茄炒蛋')).toBeNull()
  })

  it('bấm 点赞 gọi like endpoint và cập nhật count/state ngay', async () => {
    renderDetail()
    await screen.findByText('番茄炒蛋')
    fireEvent.click(screen.getByLabelText('点赞 番茄炒蛋'))
    await waitFor(() => expect(mockLike).toHaveBeenCalledWith('r-1'))
    expect(await screen.findByText('已点赞')).toBeTruthy()
    expect(screen.getByText('15 分钟 · 2 种食材 · 点赞 9 · 收藏 3')).toBeTruthy()
    expect(mockUnlike).not.toHaveBeenCalled()
  })


  it('recipe đã liked thì bấm 已点赞 gọi unlike endpoint', async () => {
    mockGet.mockResolvedValue({ ...detail, liked: true, likes_count: 9 })
    renderDetail()
    await screen.findByText('番茄炒蛋')
    fireEvent.click(screen.getByLabelText('取消点赞 番茄炒蛋'))
    await waitFor(() => expect(mockUnlike).toHaveBeenCalledWith('r-1'))
    expect(await screen.findByText('点赞')).toBeTruthy()
    expect(mockLike).not.toHaveBeenCalled()
  })

  it('bấm 收藏 gọi save endpoint rồi refetch count thật từ backend', async () => {
    mockGet.mockReset()
    mockGet
      .mockResolvedValueOnce(detail)
      .mockResolvedValue({ ...detail, saved: true, saved_count: 4 })
    renderDetail()
    await screen.findByText('番茄炒蛋')
    fireEvent.click(screen.getByLabelText('收藏 番茄炒蛋'))
    await waitFor(() => expect(mockSave).toHaveBeenCalledWith('r-1'))
    expect(await screen.findByText('已收藏')).toBeTruthy()
    expect(screen.getByText('15 分钟 · 2 种食材 · 点赞 8 · 收藏 4')).toBeTruthy()
    expect(mockUnsave).not.toHaveBeenCalled()
  })

  it('error panel retry gọi lại detail', async () => {
    mockGet.mockRejectedValueOnce(new Error('network down'))
    mockGet.mockResolvedValueOnce(detail)
    renderDetail()
    expect(await screen.findByText('加载菜谱失败，请检查网络后重试')).toBeTruthy()
    fireEvent.click(screen.getByText('重试'))
    expect(await screen.findByText('番茄炒蛋')).toBeTruthy()
    expect(mockGet).toHaveBeenCalledTimes(2)
  })

  it('bấm 生成购物清单 → POST from-recipe với household hiện tại rồi mở trang shopping', async () => {
    useSessionStore.setState({
      isLoggedIn: true,
      user: { id: 'u-1' },
      currentHouseholdId: 'h-1',
      households: [{ id: 'h-1', name: '家' }],
    })
    renderDetail()
    await screen.findByText('番茄炒蛋')
    fireEvent.click(screen.getByLabelText('生成购物清单 番茄炒蛋'))
    await waitFor(() => expect(mockCreateShoppingList).toHaveBeenCalledWith('h-1', 'r-1'))
    await waitFor(() => expect(taroMock.navigateTo).toHaveBeenCalledWith({ url: '/pages/shopping/index' }))
  })

  it('from-recipe 409 vì đã có open list → vẫn mở trang shopping thay vì ngõ cụt', async () => {
    useSessionStore.setState({
      isLoggedIn: true,
      user: { id: 'u-1' },
      currentHouseholdId: 'h-1',
      households: [{ id: 'h-1', name: '家' }],
    })
    mockCreateShoppingList.mockRejectedValue(new ApiError(409, '已有进行中的购物清单'))
    renderDetail()
    await screen.findByText('番茄炒蛋')
    fireEvent.click(screen.getByLabelText('生成购物清单 番茄炒蛋'))
    await waitFor(() => expect(taroMock.navigateTo).toHaveBeenCalledWith({ url: '/pages/shopping/index' }))
  })

  it('logged-in nhưng không có household → không hiện nút tạo shopping list chết', async () => {
    useSessionStore.setState({ isLoggedIn: true, user: { id: 'u-1' }, currentHouseholdId: null, households: [] })
    renderDetail()
    await screen.findByText('番茄炒蛋')
    expect(screen.queryByLabelText('生成购物清单 番茄炒蛋')).toBeNull()
  })
})
