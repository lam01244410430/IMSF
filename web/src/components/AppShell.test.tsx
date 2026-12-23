import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from './AppShell'
import {
  STORAGE_KEYS,
  resetAuthState,
  setStoredHouseholdId,
  setStoredHouseholdName,
  setStoredUserName,
  setTokens,
  selectStoredHousehold,
  USER_PROFILE_UPDATED_EVENT,
} from '../lib/auth'

function renderShell(initialEntries: string[] = ['/app/upload']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <AppShell />
    </MemoryRouter>,
  )
}

/** The account button's visible name (desktop; hidden by CSS <768px). */
function topbarUserText(): string | null {
  return document.querySelector('.account-menu-name')?.textContent ?? null
}

/** Renders the current route pathname so navigation can be asserted. */
function LocationProbe() {
  const { pathname } = useLocation()
  return <div data-testid="location">{pathname}</div>
}

function renderShellWithProbe(initialEntries: string[] = ['/app/upload']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <AppShell />
      <LocationProbe />
    </MemoryRouter>,
  )
}

function locationPath(): string | null {
  return screen.getByTestId('location').textContent
}

function accountButton(): HTMLElement {
  // The trigger's accessible name is the i18n account label
  // ('账户' / 'Tài khoản' / 'Account').
  return screen.getByRole('button', { name: /账户|Tài khoản|Account/ })
}

function openMenu() {
  fireEvent.click(accountButton())
  return screen.getByRole('menu')
}

describe('AppShell topbar display name (Phase 4)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetAuthState()
  })

  // @testing-library/react only auto-registers cleanup when vitest
  // globals are on; this config uses globals: false, so clean up
  // explicitly — otherwise renders accumulate and queries go ambiguous.
  afterEach(() => {
    cleanup()
  })

  it('shows the stored display name', () => {
    setTokens('access-1', 'refresh-1')
    setStoredUserName('小明')
    renderShell()
    expect(topbarUserText()).toBe('小明')
  })

  it('missing name → email local part, never the full email', () => {
    setTokens('access-1', 'refresh-1')
    window.localStorage.setItem(STORAGE_KEYS.email, 'lam@example.com')
    renderShell()
    expect(topbarUserText()).toBe('lam')
  })

  it('logged in with nothing stored → plain 用户, no UUID', () => {
    setTokens('access-1', 'refresh-1')
    renderShell()
    expect(topbarUserText()).toBe('用户')
  })

  it('logged out with nothing stored → 未登录', () => {
    renderShell()
    expect(topbarUserText()).toBe('未登录')
  })

  it('sidebar footer shows the stored household name, never the id (Phase 4, F-06a)', () => {
    setTokens('access-1', 'refresh-1')
    setStoredHouseholdId('11111111-2222-3333-4444-555555555555')
    setStoredHouseholdName('我家')
    renderShell()
    expect(
      document.querySelector('.app-sidebar-footer')?.textContent,
    ).toBe('家庭 我家')
  })

  it('no household name stored → plain 家庭, no UUID (Phase 4, F-06a)', () => {
    setTokens('access-1', 'refresh-1')
    setStoredHouseholdId('11111111-2222-3333-4444-555555555555')
    renderShell()
    expect(
      document.querySelector('.app-sidebar-footer')?.textContent,
    ).toBe('家庭')
  })

  it('sidebar nav groups have distinct aria-labels (Phase 4, F-12)', () => {
    renderShell()
    const labels = Array.from(
      document.querySelectorAll('.app-sidebar-nav-group'),
    ).map((el) => el.getAttribute('aria-label'))
    expect(labels).toHaveLength(3)
    expect(new Set(labels).size).toBe(3)
    expect(labels).toContain('应用导航')
    expect(labels).toContain('记账导航')
    expect(labels).toContain('生活导航')
  })

  it('updates the displayed name when the profile-updated event fires', () => {
    setTokens('access-1', 'refresh-1')
    setStoredUserName('Old Name')
    renderShell()
    expect(topbarUserText()).toBe('Old Name')
    setStoredUserName('New Name')
    fireEvent(window, new Event(USER_PROFILE_UPDATED_EVENT))
    expect(topbarUserText()).toBe('New Name')
  })

  it('never shows a UUID from the JWT', () => {
    // A real JWT whose sub is a UUID-like id; the topbar must not
    // render any part of it.
    const uuid = '11111111-2222-3333-4444-555555555555'
    const payload = btoa(JSON.stringify({ sub: uuid, exp: 9999999999 }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')
    setTokens(`header.${payload}.sig`, 'refresh-1')
    setStoredUserName('小明')
    renderShell()
    expect(topbarUserText()).toBe('小明')
    expect(topbarUserText()).not.toContain(uuid)
    expect(topbarUserText()).not.toContain('11111111')
  })
})

describe('AppShell sidebar (Dashboard Phase B, D1)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetAuthState()
  })

  afterEach(() => {
    cleanup()
  })

  it('first nav item is 仪表盘 → /app/dashboard, no 首页 item, no duplicate 拍照 item', () => {
    setTokens('access-1', 'refresh-1')
    render(
      <MemoryRouter initialEntries={['/app/dashboard']}>
        <AppShell />
      </MemoryRouter>,
    )
    const sidebarLabels = Array.from(
      document.querySelectorAll('.sidebar-nav-item .nav-label'),
    ).map((el) => el.textContent)
    expect(sidebarLabels[0]).toBe('仪表盘')
    expect(sidebarLabels).not.toContain('首页')
    // /app/upload stays reachable via the sidebar 拍照 button + FAB.
    expect(
      document.querySelector('.app-sidebar-photo')?.textContent,
    ).toBe('拍照')
    expect(
      document.querySelector('.sidebar-nav-item[href="/app/dashboard"]'),
    ).not.toBeNull()
    expect(
      document.querySelector('.sidebar-nav-item[href="/app/upload"]'),
    ).toBeNull()
    // Bottom nav mirrors NAV_GROUP_1: 仪表盘 first on mobile too.
    const bottomLabels = Array.from(
      document.querySelectorAll('.app-bottomnav-item span'),
    ).map((el) => el.textContent)
    expect(bottomLabels[0]).toBe('仪表盘')
    expect(bottomLabels).not.toContain('首页')
    // Shopping is desktop-sidebar only: a fifth bottom item would sit
    // under the centre FAB on mobile.
    expect(sidebarLabels).toContain('购物清单')
    expect(bottomLabels).not.toContain('购物清单')
    expect(
      document.querySelector('.sidebar-nav-item[href="/app/shopping"]'),
    ).not.toBeNull()
  })
})

describe('AppShell account menu (header feature, Lam 2026-11-22)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetAuthState()
  })

  afterEach(() => {
    cleanup()
  })

  it('button shows the account icon + stored name, starts closed', () => {
    setTokens('access-1', 'refresh-1')
    setStoredUserName('小明')
    renderShell()
    const button = accountButton()
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.getAttribute('aria-haspopup')).toBe('menu')
    expect(screen.queryByRole('menu')).toBeNull()
    // The 'mine' account icon, not just text. (Vite inlines small
    // SVGs as data URIs in tests, so assert on the mine icon's
    // distinctive body path — the person silhouette — not a filename.)
    const use = button.querySelector('use')
    expect(use).not.toBeNull()
    expect(use?.getAttribute('href')).toContain('M4.5%2020.5a7.5')
    expect(button.textContent).toContain('小明')
  })

  it('click opens the menu with name + email, 我的 link and logout', () => {
    setTokens('access-1', 'refresh-1')
    setStoredUserName('小明')
    window.localStorage.setItem(STORAGE_KEYS.email, 'lam@example.com')
    renderShell()
    const panel = openMenu()
    expect(accountButton().getAttribute('aria-expanded')).toBe('true')
    expect(panel.textContent).toContain('小明')
    expect(panel.textContent).toContain('lam@example.com')
    expect(
      screen.getByRole('menuitem', { name: '我的' }),
    ).toHaveProperty('href')
    expect(
      screen.getByRole('menuitem', { name: '我的' }).getAttribute('href'),
    ).toBe('/app/mine')
    expect(screen.getByRole('menuitem', { name: '退出' })).toBeTruthy()
  })

  it('Escape closes the menu and returns focus to the trigger', () => {
    setTokens('access-1', 'refresh-1')
    setStoredUserName('小明')
    renderShell()
    openMenu()
    const items = screen.getAllByRole('menuitem')
    fireEvent.keyDown(items[0] as HTMLElement, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(accountButton())
  })

  it('pointerdown outside closes the menu', () => {
    setTokens('access-1', 'refresh-1')
    setStoredUserName('小明')
    renderShell()
    openMenu()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('ArrowDown opens and focuses the first item, then moves and wraps', () => {
    setTokens('access-1', 'refresh-1')
    setStoredUserName('小明')
    renderShell()
    accountButton().focus()
    fireEvent.keyDown(accountButton(), { key: 'ArrowDown' })
    const items = screen.getAllByRole('menuitem')
    expect(items).toHaveLength(2)
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(items[0] as HTMLElement, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[1])
    fireEvent.keyDown(items[1] as HTMLElement, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[0])
  })

  it('ArrowUp moves up, Home jumps to first, End jumps to last', () => {
    setTokens('access-1', 'refresh-1')
    setStoredUserName('小明')
    renderShell()
    openMenu()
    const items = screen.getAllByRole('menuitem')
    fireEvent.keyDown(items[0] as HTMLElement, { key: 'End' })
    expect(document.activeElement).toBe(items[1])
    fireEvent.keyDown(items[1] as HTMLElement, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(items[0] as HTMLElement, { key: 'Home' })
    expect(document.activeElement).toBe(items[0])
  })

  it('logout clears the stored auth and navigates to /', () => {
    setTokens('access-1', 'refresh-1')
    setStoredUserName('小明')
    renderShellWithProbe(['/app/dashboard'])
    expect(locationPath()).toBe('/app/dashboard')
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: '退出' }))
    expect(window.localStorage.getItem(STORAGE_KEYS.access)).toBeNull()
    expect(window.localStorage.getItem(STORAGE_KEYS.refresh)).toBeNull()
    expect(window.localStorage.getItem(STORAGE_KEYS.userName)).toBeNull()
    expect(locationPath()).toBe('/')
  })

  it('我的 link navigates to /app/mine and closes the menu', () => {
    setTokens('access-1', 'refresh-1')
    setStoredUserName('小明')
    renderShellWithProbe(['/app/dashboard'])
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: '我的' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(locationPath()).toBe('/app/mine')
  })

  it('logged out: button shows 未登录 + icon; menu offers only Log in / Register', () => {
    renderShell()
    const button = accountButton()
    expect(button.textContent).toContain('未登录')
    expect(button.querySelector('use')?.getAttribute('href')).toContain(
      'M4.5%2020.5a7.5',
    )
    openMenu()
    const items = screen.getAllByRole('menuitem')
    expect(items).toHaveLength(2)
    expect(
      screen.getByRole('menuitem', { name: '登录' }).getAttribute('href'),
    ).toBe('/login')
    expect(
      screen.getByRole('menuitem', { name: '注册' }).getAttribute('href'),
    ).toBe('/register')
    expect(screen.queryByRole('menuitem', { name: '退出' })).toBeNull()
  })
})


describe('AppShell first-household onboarding', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetAuthState()
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const HOUSEHOLD = {
    id: '11111111-2222-3333-4444-555555555555',
    name: '我们家',
    default_currency: 'CNY',
    timezone: 'Asia/Shanghai',
    locale: 'zh-CN',
    created_at: null,
    role: 'owner',
  }

  function tokenForSub(sub: string): string {
    const payload = btoa(JSON.stringify({ sub, exp: 9999999999 }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')
    return `header.${payload}.sig`
  }

  it('offers creation when the account has no household and unlocks the app after creation', async () => {
    setTokens('access-1', 'refresh-1')
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/v2/households' && init?.method === 'POST') {
        return Promise.resolve(jsonResponse(HOUSEHOLD, 201))
      }
      if (url === '/api/v2/households') {
        return Promise.resolve(jsonResponse([]))
      }
      return Promise.reject(new Error(`unexpected fetch ${url}`))
    })
    vi.stubGlobal('fetch', fetchMock)

    renderShell(['/app/dashboard'])

    expect(
      await screen.findByRole('heading', { name: '创建或加入家庭账本' }),
    ).toBeTruthy()
    fireEvent.change(screen.getByLabelText('家庭账本名称'), {
      target: { value: '  我们家  ' },
    })
    const submit = screen.getByRole('button', { name: '创建家庭账本' })
    fireEvent.click(submit)
    fireEvent.click(submit)

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: '创建或加入家庭账本' })).toBeNull()
    })
    expect(window.localStorage.getItem(STORAGE_KEYS.household)).toBe(HOUSEHOLD.id)
    expect(window.localStorage.getItem(STORAGE_KEYS.householdName)).toBe('我们家')
    expect(document.querySelector('.app-sidebar-footer')?.textContent).toBe('家庭 我们家')
    const posts = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST')
    expect(posts).toHaveLength(1)
    const post = posts[0]
    expect(JSON.parse(String((post[1] as RequestInit).body))).toEqual({ name: '我们家' })
  })

  it('discards a created household selection when the account changes before the response', async () => {
    setTokens(tokenForSub('user-a'), 'refresh-a')
    let resolveCreate!: (response: Response) => void
    const createResponse = new Promise<Response>((resolve) => {
      resolveCreate = resolve
    })
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/v2/households' && init?.method === 'POST') return createResponse
      if (url === '/api/v2/households') return Promise.resolve(jsonResponse([]))
      return Promise.reject(new Error(`unexpected fetch ${url}`))
    })
    vi.stubGlobal('fetch', fetchMock)

    renderShell(['/app/dashboard'])
    expect(await screen.findByRole('heading', { name: '创建或加入家庭账本' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('家庭账本名称'), { target: { value: '我们家' } })
    fireEvent.click(screen.getByRole('button', { name: '创建家庭账本' }))
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'POST')).toBe(true)
    })

    act(() => {
      setTokens(tokenForSub('user-b'), 'refresh-b')
    })
    await act(async () => {
      resolveCreate(jsonResponse(HOUSEHOLD, 201))
      await createResponse
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(window.localStorage.getItem(STORAGE_KEYS.household)).toBeNull()
    expect(window.localStorage.getItem(STORAGE_KEYS.householdName)).toBeNull()
  })

  it('offers joining in the zero-household gate and unlocks the app after a valid invite', async () => {
    const joined = {
      ...HOUSEHOLD,
      id: '22222222-2222-3333-4444-555555555555',
      name: '娘家',
      role: 'member',
    }
    setTokens('access-1', 'refresh-1')
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/v2/households/join' && init?.method === 'POST') {
        return Promise.resolve(jsonResponse(joined))
      }
      if (url === '/api/v2/households') {
        return Promise.resolve(jsonResponse([]))
      }
      return Promise.reject(new Error(`unexpected fetch ${url}`))
    })
    vi.stubGlobal('fetch', fetchMock)

    renderShell(['/app/dashboard'])
    expect(
      await screen.findByRole('heading', { name: '创建或加入家庭账本' }),
    ).toBeTruthy()
    fireEvent.change(screen.getByLabelText('加入家庭账本'), {
      target: { value: '  abcdef1234567890abcdef12  ' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加入' }))

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: '创建或加入家庭账本' })).toBeNull()
    })
    expect(window.localStorage.getItem(STORAGE_KEYS.household)).toBe(joined.id)
    expect(window.localStorage.getItem(STORAGE_KEYS.householdName)).toBe('娘家')
    expect(document.querySelector('.app-sidebar-footer')?.textContent).toBe('家庭 娘家')
    const posts = fetchMock.mock.calls.filter(([url, init]) =>
      String(url) === '/api/v2/households/join' && (init as RequestInit | undefined)?.method === 'POST')
    expect(posts).toHaveLength(1)
    expect(JSON.parse(String((posts[0][1] as RequestInit).body))).toEqual({
      code: 'abcdef1234567890abcdef12',
    })
  })

  it('discards a joined household selection when the account changes before the response', async () => {
    const joined = {
      ...HOUSEHOLD,
      id: '22222222-2222-3333-4444-555555555555',
      name: '娘家',
      role: 'member',
    }
    setTokens(tokenForSub('user-a'), 'refresh-a')
    let resolveJoin!: (response: Response) => void
    const joinResponse = new Promise<Response>((resolve) => {
      resolveJoin = resolve
    })
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/v2/households/join' && init?.method === 'POST') return joinResponse
      if (url === '/api/v2/households') return Promise.resolve(jsonResponse([]))
      return Promise.reject(new Error(`unexpected fetch ${url}`))
    })
    vi.stubGlobal('fetch', fetchMock)

    renderShell(['/app/dashboard'])
    expect(await screen.findByRole('heading', { name: '创建或加入家庭账本' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('加入家庭账本'), {
      target: { value: 'abcdef1234567890abcdef12' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加入' }))
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([url]) => String(url) === '/api/v2/households/join')).toBe(true)
    })

    act(() => {
      setTokens(tokenForSub('user-b'), 'refresh-b')
    })
    await act(async () => {
      resolveJoin(jsonResponse(joined))
      await joinResponse
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(window.localStorage.getItem(STORAGE_KEYS.household)).toBeNull()
    expect(window.localStorage.getItem(STORAGE_KEYS.householdName)).toBeNull()
  })

  it('blank input stays local and does not POST', async () => {
    setTokens('access-1', 'refresh-1')
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init as RequestInit | undefined)?.method === 'POST') {
        return Promise.resolve(jsonResponse(HOUSEHOLD, 201))
      }
      return Promise.resolve(jsonResponse([]))
    })
    vi.stubGlobal('fetch', fetchMock)

    renderShell(['/app/dashboard'])
    expect(await screen.findByRole('heading', { name: '创建或加入家庭账本' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('家庭账本名称'), { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: '创建家庭账本' }))

    expect(await screen.findByText('请输入家庭账本名称')).toBeTruthy()
    expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'POST')).toBe(false)
  })

  it('shows a retryable load error when households cannot be listed', async () => {
    setTokens('access-1', 'refresh-1')
    let failures = 1
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (String(input) !== '/api/v2/households') {
        return Promise.reject(new Error('unexpected fetch'))
      }
      if (failures > 0) {
        failures -= 1
        return Promise.reject(new Error('network down'))
      }
      return Promise.resolve(jsonResponse([HOUSEHOLD]))
    })
    vi.stubGlobal('fetch', fetchMock)

    renderShell(['/app/dashboard'])
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', '加载家庭信息失败')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull()
    })
    expect(screen.queryByRole('heading', { name: '创建或加入家庭账本' })).toBeNull()
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url) === '/api/v2/households').length,
    ).toBeGreaterThanOrEqual(2)
  })
})


describe('AppShell household selection propagation', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetAuthState()
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('updates sidebar and topbar household metadata when the user switches households', async () => {
    const first = {
      id: '11111111-2222-3333-4444-555555555555',
      name: '我们家',
      default_currency: 'CNY',
      timezone: 'Asia/Shanghai',
      locale: 'zh-CN',
      created_at: null,
      role: 'owner',
    }
    const second = {
      id: '22222222-2222-3333-4444-555555555555',
      name: '娘家',
      default_currency: 'VND',
      timezone: 'Asia/Ho_Chi_Minh',
      locale: 'vi',
      created_at: null,
      role: 'member',
    }
    setTokens('access-1', 'refresh-1')
    setStoredHouseholdId(first.id)
    setStoredHouseholdName(first.name)
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        if (String(input) === '/api/v2/households') {
          return Promise.resolve(new Response(JSON.stringify([first, second]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }))
        }
        return Promise.resolve(new Response('[]', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }))
      }),
    )

    renderShell(['/app/dashboard'])
    await waitFor(() => {
      expect(document.querySelector('.app-sidebar-footer')?.textContent).toBe('家庭 我们家')
    })
    expect(document.querySelector('.app-topbar')?.textContent).toContain('CNY')
    expect(document.querySelector('.app-topbar')?.textContent).toContain('Asia/Shanghai')

    act(() => {
      selectStoredHousehold(second)
    })

    expect(document.querySelector('.app-sidebar-footer')?.textContent).toBe('家庭 娘家')
    expect(document.querySelector('.app-topbar')?.textContent).toContain('VND')
    expect(document.querySelector('.app-topbar')?.textContent).toContain('Asia/Ho_Chi_Minh')
  })

  it('notifies household listeners when the server replaces a revoked stored household', async () => {
    const current = {
      id: '33333333-2222-3333-4444-555555555555',
      name: '我们家',
      default_currency: 'CNY',
      timezone: 'Asia/Shanghai',
      locale: 'zh-CN',
      created_at: null,
      role: 'owner',
    }
    const notificationHouseholds: string[] = []
    setTokens('access-1', 'refresh-1')
    setStoredHouseholdId('revoked-household')
    setStoredHouseholdName('Revoked Home')
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input)
        if (url === '/api/v2/households') {
          return Promise.resolve(new Response(JSON.stringify([current]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }))
        }
        if (url.startsWith('/api/v2/notifications?')) {
          const householdId = new URL(url, 'https://imsf.test').searchParams.get('household_id')
          if (householdId) notificationHouseholds.push(householdId)
          return Promise.resolve(new Response('[]', {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }))
        }
        return Promise.reject(new Error(`unexpected fetch ${url}`))
      }),
    )

    renderShell(['/app/dashboard'])

    await waitFor(() => {
      expect(notificationHouseholds).toContain(current.id)
    })
    expect(notificationHouseholds).toContain('revoked-household')
    expect(window.localStorage.getItem(STORAGE_KEYS.household)).toBe(current.id)
  })
})
