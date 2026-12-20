import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ShoppingPage } from './Shopping'

const HOUSEHOLD = {
  id: '11111111-1111-1111-1111-111111111111',
  name: '我家',
  default_currency: 'CNY',
  timezone: 'Asia/Shanghai',
  locale: 'zh-CN',
  created_at: null,
  role: 'owner',
}

function jsonResponse(body: unknown, status = 200): Response {
  if (status === 204) return new Response(null, { status })
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function item(overrides: Record<string, unknown> = {}) {
  return {
    id: 'item-1',
    shopping_list_id: 'list-1',
    master_ingredient_id: null,
    raw_name: '鸡蛋',
    amount: 1,
    unit: 'kg',
    checked: false,
    created_at: null,
    updated_at: null,
    ...overrides,
  }
}

function shoppingList(overrides: Record<string, unknown> = {}) {
  return {
    id: 'list-1',
    household_id: HOUSEHOLD.id,
    source_recipe_id: null,
    status: 'open',
    completed_at: null,
    created_at: '2026-12-20T08:00:00+00:00',
    updated_at: null,
    items: [item()],
    ...overrides,
  }
}

function renderPage() {
  return render(
    <MemoryRouter>
      <ShoppingPage />
    </MemoryRouter>,
  )
}

type FetchMock = ReturnType<typeof vi.fn>

function mockBase(fetchMock: FetchMock, lists: unknown[]) {
  fetchMock.mockImplementation((url: string) => {
    if (url.startsWith('/api/v2/households'))
      return Promise.resolve(jsonResponse([HOUSEHOLD]))
    if (url.startsWith('/api/v2/shopping-lists?'))
      return Promise.resolve(jsonResponse(lists))
    return Promise.resolve(jsonResponse({ detail: 'not found' }, 404))
  })
}

describe('ShoppingPage', () => {
  let fetchMock: FetchMock

  beforeEach(() => {
    window.localStorage.clear()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('empty state creates an open list for the current household', async () => {
    const created = shoppingList({ items: [] })
    mockBase(fetchMock, [])
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/api/v2/shopping-lists' && init?.method === 'POST')
        return Promise.resolve(jsonResponse(created, 201))
      if (url.startsWith('/api/v2/households'))
        return Promise.resolve(jsonResponse([HOUSEHOLD]))
      if (url.startsWith('/api/v2/shopping-lists?'))
        return Promise.resolve(jsonResponse([]))
      return Promise.resolve(jsonResponse({ detail: 'not found' }, 404))
    })

    renderPage()
    fireEvent.click(
      await screen.findByRole('button', { name: '新建购物清单' }),
    )

    expect(await screen.findByText('清单还没有项目，先添加一项吧。')).toBeDefined()
    const call = fetchMock.mock.calls.find(
      ([url, init]: [string, RequestInit?]) =>
        url === '/api/v2/shopping-lists' && init?.method === 'POST',
    )
    expect(call).toBeDefined()
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      household_id: HOUSEHOLD.id,
    })
  })

  it('explains the missing household instead of rendering a blank page', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.startsWith('/api/v2/households'))
        return Promise.resolve(jsonResponse([]))
      return Promise.resolve(jsonResponse({ detail: 'not found' }, 404))
    })

    renderPage()

    expect(
      await screen.findByText(
        '当前账号还没有家庭；创建或加入家庭后才能使用购物清单。',
      ),
    ).toBeDefined()
    expect(screen.queryByRole('button', { name: '新建购物清单' })).toBeNull()
    expect(
      fetchMock.mock.calls.some(([url]: [string]) =>
        url.startsWith('/api/v2/shopping-lists?'),
      ),
    ).toBe(false)
  })

  it('ticks an item with PATCH checked=true', async () => {
    mockBase(fetchMock, [shoppingList()])
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (
        url === '/api/v2/shopping-lists/list-1/items/item-1' &&
        init?.method === 'PATCH'
      ) {
        return Promise.resolve(jsonResponse(item({ checked: true })))
      }
      if (url.startsWith('/api/v2/households'))
        return Promise.resolve(jsonResponse([HOUSEHOLD]))
      if (url.startsWith('/api/v2/shopping-lists?'))
        return Promise.resolve(jsonResponse([shoppingList()]))
      return Promise.resolve(jsonResponse({ detail: 'not found' }, 404))
    })

    renderPage()
    const checkbox = await screen.findByRole('checkbox', { name: '鸡蛋' })
    fireEvent.click(checkbox)

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([url, init]: [string, RequestInit?]) =>
          url === '/api/v2/shopping-lists/list-1/items/item-1' &&
          init?.method === 'PATCH',
      )
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ checked: true })
    })
    await waitFor(() => {
      expect(
        (screen.getByRole('checkbox', { name: '鸡蛋' }) as HTMLInputElement)
          .checked,
      ).toBe(true)
    })
  })

  it('adds an item with optional amount and unit', async () => {
    const created = item({
      id: 'item-2',
      raw_name: '牛奶',
      amount: 1.5,
      unit: 'L',
    })
    mockBase(fetchMock, [shoppingList()])
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (
        url === '/api/v2/shopping-lists/list-1/items' &&
        init?.method === 'POST'
      ) {
        return Promise.resolve(jsonResponse(created, 201))
      }
      if (url.startsWith('/api/v2/households'))
        return Promise.resolve(jsonResponse([HOUSEHOLD]))
      if (url.startsWith('/api/v2/shopping-lists?'))
        return Promise.resolve(jsonResponse([shoppingList()]))
      return Promise.resolve(jsonResponse({ detail: 'not found' }, 404))
    })

    renderPage()
    await screen.findByRole('checkbox', { name: '鸡蛋' })
    const form = document.querySelector('.shopping-add-form') as HTMLElement
    const fields = within(form)
    fireEvent.change(fields.getByLabelText('名称'), {
      target: { value: '牛奶' },
    })
    fireEvent.change(fields.getByLabelText('数量'), {
      target: { value: '1,5' },
    })
    fireEvent.change(fields.getByLabelText('单位'), {
      target: { value: 'L' },
    })
    fireEvent.click(fields.getByRole('button', { name: '添加' }))

    expect(await screen.findByText('牛奶')).toBeDefined()
    const call = fetchMock.mock.calls.find(
      ([url, init]: [string, RequestInit?]) =>
        url === '/api/v2/shopping-lists/list-1/items' &&
        init?.method === 'POST',
    )
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      raw_name: '牛奶',
      amount: 1.5,
      unit: 'L',
    })
  })

  it('rejects an invalid amount before calling the API', async () => {
    mockBase(fetchMock, [shoppingList()])
    renderPage()
    await screen.findByRole('checkbox', { name: '鸡蛋' })
    const form = document.querySelector('.shopping-add-form') as HTMLElement
    const fields = within(form)
    fireEvent.change(fields.getByLabelText('名称'), {
      target: { value: '牛奶' },
    })
    fireEvent.change(fields.getByLabelText('数量'), {
      target: { value: '0' },
    })
    fireEvent.click(fields.getByRole('button', { name: '添加' }))

    expect(await screen.findByText('数量必须大于 0，或留空。')).toBeDefined()
    expect(
      fetchMock.mock.calls.some(
        ([url, init]: [string, RequestInit?]) =>
          url === '/api/v2/shopping-lists/list-1/items' &&
          init?.method === 'POST',
      ),
    ).toBe(false)
  })

  it('rejects amounts with more than two decimal places before the API', async () => {
    mockBase(fetchMock, [shoppingList()])
    renderPage()
    await screen.findByRole('checkbox', { name: '鸡蛋' })
    const form = document.querySelector('.shopping-add-form') as HTMLElement
    const fields = within(form)
    fireEvent.change(fields.getByLabelText('名称'), {
      target: { value: '牛奶' },
    })
    fireEvent.change(fields.getByLabelText('数量'), {
      target: { value: '0.001' },
    })
    fireEvent.click(fields.getByRole('button', { name: '添加' }))

    expect(await screen.findByText('数量最多保留两位小数。')).toBeDefined()
    expect(
      fetchMock.mock.calls.some(
        ([url, init]: [string, RequestInit?]) =>
          url === '/api/v2/shopping-lists/list-1/items' &&
          init?.method === 'POST',
      ),
    ).toBe(false)
  })

  it('rejects units over the backend 20 character limit before the API', async () => {
    mockBase(fetchMock, [shoppingList()])
    renderPage()
    await screen.findByRole('checkbox', { name: '鸡蛋' })
    const form = document.querySelector('.shopping-add-form') as HTMLElement
    const fields = within(form)
    fireEvent.change(fields.getByLabelText('名称'), {
      target: { value: '牛奶' },
    })
    const unitInput = fields.getByLabelText('单位')
    fireEvent.change(unitInput, { target: { value: 'x'.repeat(21) } })
    fireEvent.click(fields.getByRole('button', { name: '添加' }))

    expect(await screen.findByText('单位最多 20 个字符。')).toBeDefined()
    expect(
      fetchMock.mock.calls.some(
        ([url, init]: [string, RequestInit?]) =>
          url === '/api/v2/shopping-lists/list-1/items' &&
          init?.method === 'POST',
      ),
    ).toBe(false)
  })

  it('trims pasted unit whitespace without dropping meaningful characters', async () => {
    const trimmedUnit = 'x'.repeat(18)
    const created = item({
      id: 'item-2',
      raw_name: '牛奶',
      amount: null,
      unit: trimmedUnit,
    })
    mockBase(fetchMock, [shoppingList()])
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (
        url === '/api/v2/shopping-lists/list-1/items' &&
        init?.method === 'POST'
      ) {
        return Promise.resolve(jsonResponse(created, 201))
      }
      if (url.startsWith('/api/v2/households'))
        return Promise.resolve(jsonResponse([HOUSEHOLD]))
      if (url.startsWith('/api/v2/shopping-lists?'))
        return Promise.resolve(jsonResponse([shoppingList()]))
      return Promise.resolve(jsonResponse({ detail: 'not found' }, 404))
    })

    renderPage()
    await screen.findByRole('checkbox', { name: '鸡蛋' })
    const form = document.querySelector('.shopping-add-form') as HTMLElement
    const fields = within(form)
    fireEvent.change(fields.getByLabelText('名称'), {
      target: { value: '牛奶' },
    })
    fireEvent.change(fields.getByLabelText('单位'), {
      target: { value: `  ${trimmedUnit}  ` },
    })
    fireEvent.click(fields.getByRole('button', { name: '添加' }))

    expect(await screen.findByText('牛奶')).toBeDefined()
    const call = fetchMock.mock.calls.find(
      ([url, init]: [string, RequestInit?]) =>
        url === '/api/v2/shopping-lists/list-1/items' &&
        init?.method === 'POST',
    )
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      raw_name: '牛奶',
      unit: trimmedUnit,
    })
  })

  it('saves amount/unit edits and can clear both with explicit null', async () => {
    const updated = item({ amount: null, unit: null })
    mockBase(fetchMock, [shoppingList()])
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (
        url === '/api/v2/shopping-lists/list-1/items/item-1' &&
        init?.method === 'PATCH'
      ) {
        return Promise.resolve(jsonResponse(updated))
      }
      if (url.startsWith('/api/v2/households'))
        return Promise.resolve(jsonResponse([HOUSEHOLD]))
      if (url.startsWith('/api/v2/shopping-lists?'))
        return Promise.resolve(jsonResponse([shoppingList()]))
      return Promise.resolve(jsonResponse({ detail: 'not found' }, 404))
    })

    renderPage()
    await screen.findByRole('checkbox', { name: '鸡蛋' })
    const row = document.querySelector('.shopping-row') as HTMLElement
    const fields = within(row)
    fireEvent.change(fields.getByLabelText('数量'), { target: { value: '' } })
    fireEvent.change(fields.getByLabelText('单位'), { target: { value: '' } })
    fireEvent.click(fields.getByRole('button', { name: '保存' }))

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([url, init]: [string, RequestInit?]) =>
          url === '/api/v2/shopping-lists/list-1/items/item-1' &&
          init?.method === 'PATCH',
      )
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        amount: null,
        unit: null,
      })
    })
  })

  it('deletes an item', async () => {
    mockBase(fetchMock, [shoppingList()])
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (
        url === '/api/v2/shopping-lists/list-1/items/item-1' &&
        init?.method === 'DELETE'
      ) {
        return Promise.resolve(jsonResponse(null, 204))
      }
      if (url.startsWith('/api/v2/households'))
        return Promise.resolve(jsonResponse([HOUSEHOLD]))
      if (url.startsWith('/api/v2/shopping-lists?'))
        return Promise.resolve(jsonResponse([shoppingList()]))
      return Promise.resolve(jsonResponse({ detail: 'not found' }, 404))
    })

    renderPage()
    await screen.findByRole('checkbox', { name: '鸡蛋' })
    fireEvent.click(screen.getByRole('button', { name: '删除' }))

    await waitFor(() => {
      expect(screen.queryByText('鸡蛋')).toBeNull()
    })
    expect(
      fetchMock.mock.calls.some(
        ([url, init]: [string, RequestInit?]) =>
          url === '/api/v2/shopping-lists/list-1/items/item-1' &&
          init?.method === 'DELETE',
      ),
    ).toBe(true)
  })

  it('confirm completion moves the list to read-only history', async () => {
    const done = shoppingList({
      status: 'done',
      completed_at: '2026-12-20T10:00:00+00:00',
    })
    mockBase(fetchMock, [shoppingList()])
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (
        url === '/api/v2/shopping-lists/list-1/complete' &&
        init?.method === 'POST'
      ) {
        return Promise.resolve(jsonResponse(done))
      }
      if (url.startsWith('/api/v2/households'))
        return Promise.resolve(jsonResponse([HOUSEHOLD]))
      if (url.startsWith('/api/v2/shopping-lists?'))
        return Promise.resolve(jsonResponse([shoppingList()]))
      return Promise.resolve(jsonResponse({ detail: 'not found' }, 404))
    })
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    renderPage()
    fireEvent.click(
      await screen.findByRole('button', { name: '完成清单' }),
    )

    expect(await screen.findByText('已完成清单')).toBeDefined()
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '完成清单' })).toBeNull()
    })
    expect(screen.getByText('暂无进行中的购物清单')).toBeDefined()
    expect(
      fetchMock.mock.calls.some(
        ([url, init]: [string, RequestInit?]) =>
          url === '/api/v2/shopping-lists/list-1/complete' &&
          init?.method === 'POST',
      ),
    ).toBe(true)
  })

  it('cancelling completion makes no API call', async () => {
    mockBase(fetchMock, [shoppingList()])
    vi.spyOn(window, 'confirm').mockReturnValue(false)

    renderPage()
    fireEvent.click(
      await screen.findByRole('button', { name: '完成清单' }),
    )

    expect(
      fetchMock.mock.calls.some(
        ([url, init]: [string, RequestInit?]) =>
          url === '/api/v2/shopping-lists/list-1/complete' &&
          init?.method === 'POST',
      ),
    ).toBe(false)
    expect(screen.getByRole('checkbox', { name: '鸡蛋' })).toBeDefined()
  })
})
