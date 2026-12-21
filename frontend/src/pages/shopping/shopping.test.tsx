/**
 * Component test — Shopping page: open list thật, CRUD item, complete
 * terminal và done history read-only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import Shopping from './index'
import { taroMock, __resetTaroStorage } from '../../test/taroMock'
import { STORAGE_KEYS } from '../../services/auth'
import type { ShoppingList, ShoppingListItem } from '../../services/shopping'
import { useSessionStore } from '../../store/session'
import { useUiStore } from '../../store/ui'

const egg: ShoppingListItem = {
  id: 'item-1',
  shopping_list_id: 'list-open',
  master_ingredient_id: null,
  raw_name: '鸡蛋',
  amount: 2,
  unit: '个',
  checked: false,
  created_at: null,
  updated_at: null,
}

const milk: ShoppingListItem = {
  ...egg,
  id: 'item-2',
  raw_name: '牛奶',
  amount: null,
  unit: 'L',
  checked: true,
}

const openList: ShoppingList = {
  id: 'list-open',
  household_id: 'h-1',
  source_recipe_id: 'r-1',
  status: 'open',
  completed_at: null,
  created_at: null,
  updated_at: null,
  items: [egg, milk],
}

const doneList: ShoppingList = {
  ...openList,
  id: 'list-done',
  source_recipe_id: null,
  status: 'done',
  completed_at: '2026-12-19T10:00:00Z',
  items: [{ ...egg, id: 'item-done', shopping_list_id: 'list-done', raw_name: '番茄', checked: true }],
}

const replacementOpenList: ShoppingList = {
  ...openList,
  id: 'list-replacement',
  source_recipe_id: null,
  items: [{ ...egg, id: 'item-replacement', shopping_list_id: 'list-replacement', raw_name: '菠菜' }],
}

function renderShopping() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return render(<Shopping />, { wrapper })
}

function mockLists(data: ShoppingList[]) {
  taroMock.request.mockImplementation(async (opts: { url: string }) => {
    if (opts.url.includes('/api/v2/shopping-lists') && !opts.url.includes('/items') && !opts.url.includes('/complete')) {
      return { statusCode: 200, data }
    }
    return { statusCode: 200, data: [] }
  })
}

beforeEach(() => {
  __resetTaroStorage()
  vi.clearAllMocks()
  taroMock.setStorageSync(STORAGE_KEYS.access, 'access-valid')
  useSessionStore.setState({
    isLoggedIn: true,
    user: { id: 'u-1' },
    currentHouseholdId: 'h-1',
    households: [{ id: 'h-1', name: '家' }],
  })
  useUiStore.setState({ isOnline: true })
  mockLists([openList, doneList])
})

afterEach(() => {
  cleanup()
  useSessionStore.setState({ isLoggedIn: false, user: null, currentHouseholdId: null, households: [] })
  useUiStore.setState({ isOnline: true })
})

describe('Shopping page', () => {
  it('render open list thật, quantity, source recipe và done history read-only', async () => {
    renderShopping()
    expect(await screen.findByText('鸡蛋')).toBeTruthy()
    expect(screen.getByText('牛奶')).toBeTruthy()
    expect(screen.getAllByText('2 个').length).toBeGreaterThan(0)
    expect(screen.getAllByText('L').length).toBeGreaterThan(0)
    expect(screen.getByText('查看来源菜谱')).toBeTruthy()
    expect(screen.getByText('已完成（1）')).toBeTruthy()
    expect(screen.getByText('2026-12-19 · 1 项')).toBeTruthy()
    expect(screen.getByText('番茄')).toBeTruthy()
    expect(screen.queryByLabelText('勾选 番茄')).toBeNull()
  })

  it('bấm switch → PUT checked và cập nhật item thật từ response', async () => {
    taroMock.request.mockImplementation(async (opts: { url: string; method?: string; data?: unknown }) => {
      if (opts.method === 'PUT' && opts.url.includes('/items/item-1')) {
        expect(opts.data).toEqual({ checked: true })
        return { statusCode: 200, data: { ...egg, checked: true } }
      }
      if (opts.url.includes('/api/v2/shopping-lists')) return { statusCode: 200, data: [openList, doneList] }
      return { statusCode: 200, data: [] }
    })
    renderShopping()
    await screen.findByText('鸡蛋')
    fireEvent.click(screen.getByLabelText('勾选 鸡蛋'))
    await waitFor(() =>
      expect(taroMock.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'PUT',
          url: expect.stringContaining('/api/v2/shopping-lists/list-open/items/item-1'),
          data: { checked: true },
        }),
      ),
    )
  })

  it('add form validate 2dp trước khi gọi API', async () => {
    renderShopping()
    await screen.findByText('鸡蛋')
    fireEvent.change(screen.getByPlaceholderText('比如：鸡蛋'), { target: { value: '黄瓜' } })
    fireEvent.change(screen.getByPlaceholderText('可选'), { target: { value: '1.005' } })
    fireEvent.click(screen.getByText('添加'))
    expect(await screen.findByText('数量最多保留两位小数')).toBeTruthy()
    expect(taroMock.request).not.toHaveBeenCalledWith(
      expect.objectContaining({ method: 'POST', url: expect.stringContaining('/items') }),
    )
  })

  it('add hợp lệ → POST item và append vào open list', async () => {
    const cucumber: ShoppingListItem = {
      ...egg,
      id: 'item-3',
      raw_name: '黄瓜',
      amount: 1.5,
      unit: 'kg',
    }
    taroMock.request.mockImplementation(async (opts: { url: string; method?: string }) => {
      if (opts.method === 'POST' && opts.url.includes('/items')) return { statusCode: 201, data: cucumber }
      if (opts.url.includes('/api/v2/shopping-lists')) return { statusCode: 200, data: [openList, doneList] }
      return { statusCode: 200, data: [] }
    })
    renderShopping()
    await screen.findByText('鸡蛋')
    fireEvent.change(screen.getByPlaceholderText('比如：鸡蛋'), { target: { value: '黄瓜' } })
    fireEvent.change(screen.getByPlaceholderText('可选'), { target: { value: '1.5' } })
    fireEvent.change(screen.getByPlaceholderText('个 / kg / L'), { target: { value: 'kg' } })
    fireEvent.click(screen.getByText('添加'))
    expect(await screen.findByText('黄瓜')).toBeTruthy()
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: expect.stringContaining('/api/v2/shopping-lists/list-open/items'),
        data: { raw_name: '黄瓜', amount: 1.5, unit: 'kg' },
      }),
    )
  })

  it('edit amount/unit → PUT chỉ field thay đổi', async () => {
    taroMock.request.mockImplementation(async (opts: { url: string; method?: string; data?: unknown }) => {
      if (opts.method === 'PUT' && opts.url.includes('/items/item-1')) {
        return { statusCode: 200, data: { ...egg, ...(opts.data as object) } }
      }
      if (opts.url.includes('/api/v2/shopping-lists')) return { statusCode: 200, data: [openList, doneList] }
      return { statusCode: 200, data: [] }
    })
    renderShopping()
    await screen.findByText('鸡蛋')
    fireEvent.click(screen.getAllByText('编辑')[0])
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByPlaceholderText('留空表示不填数量'), { target: { value: '3.25' } })
    fireEvent.click(within(dialog).getByText('保存'))
    await waitFor(() =>
      expect(taroMock.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'PUT',
          url: expect.stringContaining('/api/v2/shopping-lists/list-open/items/item-1'),
          data: { amount: 3.25 },
        }),
      ),
    )
    expect(await screen.findByText('3.25 个')).toBeTruthy()
  })

  it('delete item cần confirm rồi DELETE và xóa khỏi list', async () => {
    taroMock.request.mockImplementation(async (opts: { url: string; method?: string }) => {
      if (opts.method === 'DELETE') return { statusCode: 204, data: null }
      if (opts.url.includes('/api/v2/shopping-lists')) return { statusCode: 200, data: [openList, doneList] }
      return { statusCode: 200, data: [] }
    })
    renderShopping()
    await screen.findByText('鸡蛋')
    fireEvent.click(screen.getAllByText('删除')[0])
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByText('删除'))
    await waitFor(() =>
      expect(taroMock.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'DELETE',
          url: expect.stringContaining('/api/v2/shopping-lists/list-open/items/item-1'),
        }),
      ),
    )
    await waitFor(() => expect(screen.queryByText('鸡蛋')).toBeNull())
    expect(screen.getByText('牛奶')).toBeTruthy()
  })

  it('complete cần confirm, POST complete và open list trở thành read-only history', async () => {
    const completed = { ...openList, status: 'done' as const, completed_at: '2026-12-20T10:00:00Z' }
    taroMock.request.mockImplementation(async (opts: { url: string; method?: string }) => {
      if (opts.method === 'POST' && opts.url.includes('/complete')) return { statusCode: 200, data: completed }
      if (opts.url.includes('/api/v2/shopping-lists')) return { statusCode: 200, data: [openList, doneList] }
      return { statusCode: 200, data: [] }
    })
    renderShopping()
    await screen.findByText('鸡蛋')
    fireEvent.click(screen.getByText('完成清单'))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByText('完成'))
    await waitFor(() =>
      expect(taroMock.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          url: expect.stringContaining('/api/v2/shopping-lists/list-open/complete'),
        }),
      ),
    )
    expect(await screen.findByText('还没有进行中的购物清单')).toBeTruthy()
    expect(screen.getByText('2026-12-20 · 2 项')).toBeTruthy()
  })

  it('refresh thay open list trong lúc confirm → complete vẫn nhắm đúng list đã xác nhận', async () => {
    let lists: ShoppingList[] = [openList, doneList]
    taroMock.request.mockImplementation(async (opts: { url: string; method?: string }) => {
      if (opts.method === 'POST' && opts.url.includes('/complete')) {
        return { statusCode: 409, data: { detail: 'Shopping list is already done' } }
      }
      if (opts.url.includes('/api/v2/shopping-lists')) return { statusCode: 200, data: lists }
      return { statusCode: 200, data: [] }
    })
    renderShopping()
    await screen.findByText('鸡蛋')
    fireEvent.click(screen.getByText('完成清单'))
    expect(await screen.findByRole('dialog')).toBeTruthy()

    lists = [replacementOpenList, doneList]
    const didShow = taroMock.useDidShow.mock.calls.at(-1)?.[0] as (() => void) | undefined
    expect(didShow).toBeTruthy()
    await act(async () => {
      didShow?.()
    })
    expect(await screen.findByText('菠菜')).toBeTruthy()

    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByText('完成'))
    await waitFor(() =>
      expect(taroMock.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          url: expect.stringContaining('/api/v2/shopping-lists/list-open/complete'),
        }),
      ),
    )
    expect(taroMock.request).not.toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringContaining('/list-replacement/complete') }),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('không có open list → empty state tạo list mới', async () => {
    const created: ShoppingList = { ...openList, id: 'list-new', source_recipe_id: null, items: [] }
    taroMock.request.mockImplementation(async (opts: { url: string; method?: string }) => {
      if (opts.method === 'POST' && opts.url.endsWith('/api/v2/shopping-lists')) return { statusCode: 201, data: created }
      if (opts.url.includes('/api/v2/shopping-lists')) return { statusCode: 200, data: [doneList] }
      return { statusCode: 200, data: [] }
    })
    renderShopping()
    expect(await screen.findByText('还没有进行中的购物清单')).toBeTruthy()
    fireEvent.click(screen.getByText('创建购物清单'))
    await waitFor(() =>
      expect(taroMock.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          data: { household_id: 'h-1' },
        }),
      ),
    )
    expect(await screen.findByText('清单还是空的')).toBeTruthy()
  })

  it('create 409 do member khác vừa tạo list → refetch và tự hiện open list thật', async () => {
    let lists: ShoppingList[] = [doneList]
    taroMock.request.mockImplementation(async (opts: { url: string; method?: string }) => {
      if (opts.method === 'POST' && opts.url.endsWith('/api/v2/shopping-lists')) {
        lists = [openList, doneList]
        return { statusCode: 409, data: { detail: 'Household already has an open shopping list' } }
      }
      if (opts.url.includes('/api/v2/shopping-lists')) return { statusCode: 200, data: lists }
      return { statusCode: 200, data: [] }
    })
    renderShopping()
    expect(await screen.findByText('还没有进行中的购物清单')).toBeTruthy()
    fireEvent.click(screen.getByText('创建购物清单'))
    expect(await screen.findByText('鸡蛋')).toBeTruthy()
    expect(screen.queryByText('还没有进行中的购物清单')).toBeNull()
  })

  it('đã login nhưng không có household → trạng thái honest, không gọi shopping API', async () => {
    useSessionStore.setState({ isLoggedIn: true, user: { id: 'u-1' }, currentHouseholdId: null, households: [] })
    renderShopping()
    expect(await screen.findByText('当前账号还没有家庭账本')).toBeTruthy()
    expect(taroMock.request).not.toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringContaining('/api/v2/shopping-lists') }),
    )
  })
})
