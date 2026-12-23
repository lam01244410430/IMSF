import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MinePage } from './Mine'
import {
  STORAGE_KEYS,
  resetAuthState,
  setStoredHouseholdId,
  setStoredUserName,
  setTokens,
} from '../../lib/auth'

const HOUSEHOLD = {
  id: '11111111-1111-1111-1111-111111111111',
  name: '我家',
  default_currency: 'CNY',
  timezone: 'Asia/Shanghai',
  locale: 'zh-CN',
  created_at: null,
  role: 'owner',
}

const SECOND_HOUSEHOLD = {
  id: '22222222-2222-2222-2222-222222222222',
  name: '娘家',
  default_currency: 'VND',
  timezone: 'Asia/Ho_Chi_Minh',
  locale: 'vi',
  created_at: null,
  role: 'member',
}

const OWNER_MEMBER = {
  user_id: 'owner-user',
  name: '户主',
  role: 'owner',
  joined_at: null,
  is_self: true,
}

const MEMBER_USER = {
  user_id: 'member-user',
  name: '小明',
  role: 'member',
  joined_at: null,
  is_self: false,
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('MinePage display name (Phase 4, F-06b)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetAuthState()
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.startsWith('/api/v2/households'))
          return Promise.resolve(jsonResponse([HOUSEHOLD]))
        return Promise.resolve(jsonResponse(null, 404))
      }),
    )
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function renderPage() {
    return render(
      <MemoryRouter>
        <MinePage />
      </MemoryRouter>,
    )
  }

  it('shows the stored display name, never the raw user id', async () => {
    const uuid = '11111111-2222-3333-4444-555555555555'
    const payload = btoa(JSON.stringify({ sub: uuid, exp: 9999999999 }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')
    setTokens(`header.${payload}.sig`, 'refresh-1')
    setStoredUserName('小明')
    renderPage()
    expect(await screen.findByText('小明')).toBeDefined()
    expect(document.body.textContent).not.toContain(uuid)
    expect(document.body.textContent).not.toContain('11111111')
  })

  it('admin link hidden when /admin/me is not an admin (404 stub)', async () => {
    setTokens('access-1', 'refresh-1')
    window.localStorage.setItem(STORAGE_KEYS.email, 'lam@example.com')
    renderPage()
    await screen.findByText('lam@example.com')
    expect(screen.queryByRole('link', { name: '管理后台' })).toBeNull()
  })

  it('missing name → email local part, never the full email or a UUID', async () => {
    setTokens('access-1', 'refresh-1')
    window.localStorage.setItem(STORAGE_KEYS.email, 'lam@example.com')
    renderPage()
    expect(await screen.findByText('lam')).toBeDefined()
    // The 用户 row shows the local part; the 邮箱 row still shows the
    // full address (that is its own field, not a leak).
    const values = Array.from(
      document.querySelectorAll('.mine-list dd'),
    ).map((el) => el.textContent)
    expect(values[0]).toBe('lam')
    expect(values[1]).toBe('lam@example.com')
  })
})

describe('MinePage admin link (Dashboard Phase C, contract §5)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetAuthState()
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function stubFetch(meStatus: number) {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.startsWith('/api/v2/households'))
          return Promise.resolve(jsonResponse([HOUSEHOLD]))
        if (url.startsWith('/api/v2/admin/me'))
          return Promise.resolve(
            jsonResponse(
              {
                user_id: 'u-1',
                name: 'Lam',
                email: 'lam@example.com',
                login_method: 'email',
                capabilities: ['users:read'],
              },
              meStatus,
            ),
          )
        return Promise.resolve(jsonResponse(null, 404))
      }),
    )
  }

  function renderPage() {
    return render(
      <MemoryRouter>
        <MinePage />
      </MemoryRouter>,
    )
  }

  it('admin → "管理后台" link to /admin is shown', async () => {
    stubFetch(200)
    setTokens('access-1', 'refresh-1')
    window.localStorage.setItem(STORAGE_KEYS.email, 'lam@example.com')
    renderPage()
    const link = await screen.findByRole('link', { name: '管理后台' })
    expect(link.getAttribute('href')).toBe('/admin')
  })

  it('non-admin (403) → no "管理后台" link', async () => {
    stubFetch(403)
    setTokens('access-1', 'refresh-1')
    window.localStorage.setItem(STORAGE_KEYS.email, 'lam@example.com')
    renderPage()
    await screen.findByText('lam@example.com')
    expect(screen.queryByRole('link', { name: '管理后台' })).toBeNull()
  })
})

describe('MinePage password change', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetAuthState()
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function renderPage() {
    return render(
      <MemoryRouter>
        <MinePage />
      </MemoryRouter>,
    )
  }

  function stubPasswordChange(response: () => Response) {
    const fetchMock = vi.fn((url: string, _options?: RequestInit) => {
      if (url.startsWith('/api/v2/households'))
        return Promise.resolve(jsonResponse([HOUSEHOLD]))
      if (url === '/api/v2/auth/email/change-password')
        return Promise.resolve(response())
      return Promise.resolve(jsonResponse(null, 404))
    })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  function fillValidForm() {
    fireEvent.change(screen.getByLabelText('当前密码'), {
      target: { value: 'Password123' },
    })
    fireEvent.change(screen.getByLabelText('新密码'), {
      target: { value: 'NewPassword123' },
    })
    fireEvent.change(screen.getByLabelText('确认新密码'), {
      target: { value: 'NewPassword123' },
    })
  }

  it('submits snake_case passwords and stores the rotated tokens', async () => {
    setTokens('access-old', 'refresh-old')
    window.localStorage.setItem(STORAGE_KEYS.email, 'lam@example.com')
    const fetchMock = stubPasswordChange(() =>
      jsonResponse({
        access_token: 'access-new',
        refresh_token: 'refresh-new',
        user: { id: 'u-1', email: 'lam@example.com', name: 'Lam' },
        households: [{ id: HOUSEHOLD.id, name: HOUSEHOLD.name }],
      }),
    )
    renderPage()
    fillValidForm()
    fireEvent.click(screen.getByRole('button', { name: '保存新密码' }))

    expect(
      await screen.findByText('密码已修改。其他设备需要重新登录。'),
    ).toBeDefined()
    const call = fetchMock.mock.calls.find(
      ([url]) => url === '/api/v2/auth/email/change-password',
    )
    expect(call).toBeDefined()
    const init = call?.[1] as RequestInit
    expect(init.method).toBe('POST')
    expect(init.body).toBe(
      JSON.stringify({
        current_password: 'Password123',
        new_password: 'NewPassword123',
      }),
    )
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer access-old',
    )
    expect(window.localStorage.getItem(STORAGE_KEYS.access)).toBe('access-new')
    expect(window.localStorage.getItem(STORAGE_KEYS.refresh)).toBe('refresh-new')
  })

  it('validates confirmation locally without posting', () => {
    setTokens('access-old', 'refresh-old')
    const fetchMock = stubPasswordChange(() => jsonResponse({}, 500))
    renderPage()
    fireEvent.change(screen.getByLabelText('当前密码'), {
      target: { value: 'Password123' },
    })
    fireEvent.change(screen.getByLabelText('新密码'), {
      target: { value: 'NewPassword123' },
    })
    fireEvent.change(screen.getByLabelText('确认新密码'), {
      target: { value: 'Different123' },
    })
    fireEvent.click(screen.getByRole('button', { name: '保存新密码' }))

    expect(screen.getByText('两次输入的密码不一致')).toBeDefined()
    expect(
      fetchMock.mock.calls.some(
        ([url]) => url === '/api/v2/auth/email/change-password',
      ),
    ).toBe(false)
  })

  it('maps a wrong current password to the friendly error', async () => {
    setTokens('access-old', 'refresh-old')
    stubPasswordChange(() =>
      jsonResponse({ detail: 'Current password is incorrect' }, 403),
    )
    renderPage()
    fillValidForm()
    fireEvent.click(screen.getByRole('button', { name: '保存新密码' }))

    expect(await screen.findByText('当前密码不正确')).toBeDefined()
  })
})


describe('MinePage display-name editing', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetAuthState()
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function renderPage() {
    return render(
      <MemoryRouter>
        <MinePage />
      </MemoryRouter>,
    )
  }

  function stubProfilePatch(response: () => Response) {
    const fetchMock = vi.fn((url: string, _options?: RequestInit) => {
      if (url.startsWith('/api/v2/households'))
        return Promise.resolve(jsonResponse([HOUSEHOLD]))
      if (url === '/api/v2/auth/profile')
        return Promise.resolve(response())
      return Promise.resolve(jsonResponse(null, 404))
    })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  it('trims and saves the display name, then updates local state and storage', async () => {
    setTokens('access-1', 'refresh-1')
    setStoredUserName('Old Name')
    window.localStorage.setItem(STORAGE_KEYS.email, 'lam@example.com')
    const fetchMock = stubProfilePatch(() =>
      jsonResponse({ id: 'u-1', email: 'lam@example.com', name: 'New Name' }),
    )
    renderPage()

    fireEvent.change(screen.getByLabelText('显示名称'), {
      target: { value: '  New Name  ' },
    })
    const save = screen.getByRole('button', { name: '保存名称' })
    fireEvent.click(save)
    fireEvent.click(save)

    expect(await screen.findByText('显示名称已更新。')).toBeDefined()
    const posts = fetchMock.mock.calls.filter(([url]) => url === '/api/v2/auth/profile')
    expect(posts).toHaveLength(1)
    const init = posts[0][1] as RequestInit
    expect(init.method).toBe('PATCH')
    expect(init.body).toBe(JSON.stringify({ name: 'New Name' }))
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer access-1')
    expect(window.localStorage.getItem(STORAGE_KEYS.userName)).toBe('New Name')
    const values = Array.from(document.querySelectorAll('.mine-list dd')).map((el) => el.textContent)
    expect(values[0]).toBe('New Name')
  })

  it('blank display name stays local and does not PATCH', () => {
    setTokens('access-1', 'refresh-1')
    setStoredUserName('Old Name')
    const fetchMock = stubProfilePatch(() => jsonResponse({}, 500))
    renderPage()
    fireEvent.change(screen.getByLabelText('显示名称'), {
      target: { value: '   ' },
    })
    fireEvent.click(screen.getByRole('button', { name: '保存名称' }))

    expect(screen.getByText('请输入显示名称')).toBeDefined()
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/v2/auth/profile')).toBe(false)
  })

  it('server failure shows the friendly error and keeps the old name', async () => {
    setTokens('access-1', 'refresh-1')
    setStoredUserName('Old Name')
    stubProfilePatch(() => jsonResponse({ detail: 'database down' }, 500))
    renderPage()
    fireEvent.change(screen.getByLabelText('显示名称'), {
      target: { value: 'New Name' },
    })
    fireEvent.click(screen.getByRole('button', { name: '保存名称' }))

    expect(await screen.findByText('更新显示名称失败，请稍后重试。')).toBeDefined()
    expect(window.localStorage.getItem(STORAGE_KEYS.userName)).toBe('Old Name')
    const values = Array.from(document.querySelectorAll('.mine-list dd')).map((el) => el.textContent)
    expect(values[0]).toBe('Old Name')
  })
})


describe('MinePage household switching', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetAuthState()
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('stores the explicitly selected household and updates the select value', async () => {
    setTokens('access-1', 'refresh-1')
    setStoredHouseholdId(HOUSEHOLD.id)
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.startsWith('/api/v2/households'))
          return Promise.resolve(jsonResponse([HOUSEHOLD, SECOND_HOUSEHOLD]))
        return Promise.resolve(jsonResponse(null, 404))
      }),
    )
    render(
      <MemoryRouter>
        <MinePage />
      </MemoryRouter>,
    )

    const select = await screen.findByLabelText('切换家庭账本')
    expect((select as HTMLSelectElement).value).toBe(HOUSEHOLD.id)
    fireEvent.change(select, { target: { value: SECOND_HOUSEHOLD.id } })

    expect(window.localStorage.getItem(STORAGE_KEYS.household)).toBe(SECOND_HOUSEHOLD.id)
    expect(window.localStorage.getItem(STORAGE_KEYS.householdName)).toBe('娘家')
    expect((select as HTMLSelectElement).value).toBe(SECOND_HOUSEHOLD.id)
  })
})

describe('MinePage household invitations', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetAuthState()
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function renderPage() {
    return render(
      <MemoryRouter>
        <MinePage />
      </MemoryRouter>,
    )
  }

  function stubHouseholdApi(options?: {
    joinResponse?: () => Response
    initialHouseholds?: typeof HOUSEHOLD[]
    activeInvites?: unknown[]
    members?: unknown[]
    deleteMemberResponse?: () => Promise<Response>
  }) {
    const invite = {
      id: 'invite-1',
      household_id: HOUSEHOLD.id,
      code: '0123456789abcdef01234567',
      expires_at: '2026-12-30T00:00:00+00:00',
    }
    const fetchMock = vi.fn((url: string, _options?: RequestInit) => {
      if (url === `/api/v2/households/${HOUSEHOLD.id}/invites`) {
        if ((_options?.method ?? 'GET') === 'POST') return Promise.resolve(jsonResponse(invite, 201))
        return Promise.resolve(jsonResponse(options?.activeInvites ?? []))
      }
      if (url.startsWith(`/api/v2/households/${HOUSEHOLD.id}/invites/`)) {
        return Promise.resolve(new Response(null, { status: 204 }))
      }
      if (url === `/api/v2/households/${HOUSEHOLD.id}/members`
        || url === `/api/v2/households/${SECOND_HOUSEHOLD.id}/members`) {
        return Promise.resolve(jsonResponse(options?.members ?? [OWNER_MEMBER, MEMBER_USER]))
      }
      if (url.startsWith(`/api/v2/households/${HOUSEHOLD.id}/members/`)
        || url.startsWith(`/api/v2/households/${SECOND_HOUSEHOLD.id}/members/`)) {
        return options?.deleteMemberResponse?.() ?? Promise.resolve(new Response(null, { status: 204 }))
      }
      if (url === '/api/v2/households/join') {
        return Promise.resolve(options?.joinResponse?.() ?? jsonResponse({ detail: 'invalid' }, 404))
      }
      if (url === '/api/v2/households') {
        return Promise.resolve(jsonResponse(options?.initialHouseholds ?? [HOUSEHOLD]))
      }
      return Promise.resolve(jsonResponse(null, 404))
    })
    vi.stubGlobal('fetch', fetchMock)
    return { fetchMock, invite }
  }

  it('owner generates a plaintext invite code for the active household', async () => {
    setTokens('access-1', 'refresh-1')
    setStoredHouseholdId(HOUSEHOLD.id)
    const { fetchMock, invite } = stubHouseholdApi()
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: '生成邀请码' }))

    expect(await screen.findByText(invite.code)).toBeDefined()
    const call = fetchMock.mock.calls.find(
      ([url, init]) => url === `/api/v2/households/${HOUSEHOLD.id}/invites`
        && (init as RequestInit | undefined)?.method === 'POST',
    )
    expect(call).toBeDefined()
    expect((call?.[1] as RequestInit).method).toBe('POST')
  })

  it('member households do not show the owner invite generator', async () => {
    setTokens('access-1', 'refresh-1')
    setStoredHouseholdId(SECOND_HOUSEHOLD.id)
    stubHouseholdApi({ initialHouseholds: [SECOND_HOUSEHOLD] })
    renderPage()

    expect(await screen.findByLabelText('加入家庭账本')).toBeDefined()
    expect(screen.queryByRole('button', { name: '生成邀请码' })).toBeNull()
  })

  it('joining with a code adds and selects the joined household', async () => {
    setTokens('access-1', 'refresh-1')
    setStoredHouseholdId(HOUSEHOLD.id)
    const { fetchMock } = stubHouseholdApi({
      joinResponse: () => jsonResponse(SECOND_HOUSEHOLD),
    })
    renderPage()

    fireEvent.change(await screen.findByLabelText('加入家庭账本'), {
      target: { value: ' 0123456789abcdef01234567 ' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加入' }))

    expect(await screen.findByText('已加入家庭账本。')).toBeDefined()
    const call = fetchMock.mock.calls.find(([url]) => url === '/api/v2/households/join')
    expect(JSON.parse((call?.[1] as RequestInit).body as string)).toEqual({
      code: '0123456789abcdef01234567',
    })
    expect((await screen.findAllByText('娘家')).length).toBeGreaterThan(0)
    expect(window.localStorage.getItem(STORAGE_KEYS.household)).toBe(SECOND_HOUSEHOLD.id)
    expect(window.localStorage.getItem(STORAGE_KEYS.householdName)).toBe('娘家')
  })

  it('invalid or expired invite codes show the localized failure', async () => {
    setTokens('access-1', 'refresh-1')
    setStoredHouseholdId(HOUSEHOLD.id)
    stubHouseholdApi()
    renderPage()

    fireEvent.change(await screen.findByLabelText('加入家庭账本'), {
      target: { value: '0123456789abcdef01234567' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加入' }))

    expect(await screen.findByText('加入失败，请检查邀请码后重试。')).toBeDefined()
    expect(window.localStorage.getItem(STORAGE_KEYS.household)).toBe(HOUSEHOLD.id)
  })

  it('owner can remove a non-owner member after confirmation', async () => {
    setTokens('access-1', 'refresh-1')
    setStoredHouseholdId(HOUSEHOLD.id)
    const confirmMock = vi.fn(() => true)
    vi.stubGlobal('confirm', confirmMock)
    const { fetchMock } = stubHouseholdApi()
    renderPage()

    expect(await screen.findByText('户主')).toBeDefined()
    expect(screen.getByText('小明')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: '移除' }))

    expect(confirmMock).toHaveBeenCalledWith('确定移除该成员吗？其访问权限会立即停止；尚未使用的邀请需单独撤销。')
    await waitFor(() => expect(screen.queryByText('小明')).toBeNull())
    const call = fetchMock.mock.calls.find(
      ([url, init]) => url === `/api/v2/households/${HOUSEHOLD.id}/members/member-user`
        && (init as RequestInit | undefined)?.method === 'DELETE',
    )
    expect(call).toBeDefined()
  })


  it('member can leave the active household and selection moves to the next household', async () => {
    setTokens('access-1', 'refresh-1')
    setStoredHouseholdId(SECOND_HOUSEHOLD.id)
    const confirmMock = vi.fn(() => true)
    vi.stubGlobal('confirm', confirmMock)
    const { fetchMock } = stubHouseholdApi({
      initialHouseholds: [SECOND_HOUSEHOLD, HOUSEHOLD],
      members: [
        { ...OWNER_MEMBER, is_self: false },
        { ...MEMBER_USER, is_self: true },
      ],
    })
    renderPage()

    expect(await screen.findByText('户主')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: '退出' }))

    expect(confirmMock).toHaveBeenCalledWith('确定退出该家庭账本吗？你将立即失去访问权限；你之前添加的数据会保留在该账本中。')
    await waitFor(() => expect(window.localStorage.getItem(STORAGE_KEYS.household)).toBe(HOUSEHOLD.id))
    expect(window.localStorage.getItem(STORAGE_KEYS.householdName)).toBe('我家')
    const call = fetchMock.mock.calls.find(
      ([url, init]) => url === `/api/v2/households/${SECOND_HOUSEHOLD.id}/members/member-user`
        && (init as RequestInit | undefined)?.method === 'DELETE',
    )
    expect(call).toBeDefined()
  })


  it('refreshes sharing data when the replacement household was selected during the leave request', async () => {
    setTokens('access-1', 'refresh-1')
    setStoredHouseholdId(SECOND_HOUSEHOLD.id)
    vi.stubGlobal('confirm', vi.fn(() => true))
    let resolveDelete: ((response: Response) => void) | undefined
    const { fetchMock } = stubHouseholdApi({
      initialHouseholds: [SECOND_HOUSEHOLD, HOUSEHOLD],
      members: [
        { ...OWNER_MEMBER, is_self: false },
        { ...MEMBER_USER, is_self: true },
      ],
      deleteMemberResponse: () => new Promise<Response>((resolve) => {
        resolveDelete = resolve
      }),
    })
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: '退出' }))
    await waitFor(() => expect(resolveDelete).toBeDefined())
    fireEvent.change(screen.getByLabelText('切换家庭账本'), {
      target: { value: HOUSEHOLD.id },
    })
    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([url, init]) =>
        url === `/api/v2/households/${HOUSEHOLD.id}/members`
          && (init as RequestInit | undefined)?.method !== 'DELETE',
      )).toHaveLength(1)
    })

    resolveDelete?.(new Response(null, { status: 204 }))

    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([url, init]) =>
        url === `/api/v2/households/${HOUSEHOLD.id}/members`
          && (init as RequestInit | undefined)?.method !== 'DELETE',
      )).toHaveLength(2)
    })
    expect(window.localStorage.getItem(STORAGE_KEYS.household)).toBe(HOUSEHOLD.id)
  })

  it('leaving the last household clears the stored selection', async () => {
    setTokens('access-1', 'refresh-1')
    setStoredHouseholdId(SECOND_HOUSEHOLD.id)
    vi.stubGlobal('confirm', vi.fn(() => true))
    stubHouseholdApi({
      initialHouseholds: [SECOND_HOUSEHOLD],
      members: [
        { ...OWNER_MEMBER, is_self: false },
        { ...MEMBER_USER, is_self: true },
      ],
    })
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: '退出' }))

    await waitFor(() => expect(window.localStorage.getItem(STORAGE_KEYS.household)).toBeNull())
    expect(window.localStorage.getItem(STORAGE_KEYS.householdName)).toBeNull()
    expect(await screen.findByText('暂无家庭')).toBeDefined()
  })

  it('owner sees active invite metadata without plaintext and can revoke it', async () => {
    setTokens('access-1', 'refresh-1')
    setStoredHouseholdId(HOUSEHOLD.id)
    const activeInvite = {
      id: 'invite-active',
      household_id: HOUSEHOLD.id,
      created_at: '2026-12-23T00:00:00+00:00',
      expires_at: '2026-12-30T00:00:00+00:00',
    }
    const { fetchMock } = stubHouseholdApi({ activeInvites: [activeInvite] })
    renderPage()

    expect(await screen.findByText('有效邀请')).toBeDefined()
    expect(document.body.textContent).not.toContain('0123456789abcdef01234567')
    fireEvent.click(screen.getByRole('button', { name: '撤销' }))

    await waitFor(() => expect(screen.queryByRole('button', { name: '撤销' })).toBeNull())
    const call = fetchMock.mock.calls.find(
      ([url, init]) => url === `/api/v2/households/${HOUSEHOLD.id}/invites/invite-active`
        && (init as RequestInit | undefined)?.method === 'DELETE',
    )
    expect(call).toBeDefined()
    expect(screen.queryByRole('button', { name: '撤销' })).toBeNull()
  })
})
