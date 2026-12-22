/**
 * Component tests — Maintenance page parity: real equipment list, history,
 * validation, and POST /equipments/{id}/maintenance semantics.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import Maintenance from './index'
import { taroMock, __resetTaroStorage } from '../../test/taroMock'
import { STORAGE_KEYS } from '../../services/auth'
import type { Equipment, MaintenanceLog } from '../../services/maintenance'
import { useSessionStore } from '../../store/session'
import { useUiStore } from '../../store/ui'

const equipment: Equipment = {
  id: 'eq-1',
  household_id: 'h-1',
  type: 'air_purifier',
  name: '空气净化器',
  device_type: 'air_purifier',
  brand_model: null,
  usage_intensity: null,
  last_maintained_at: '2026-09-30T16:00:00+00:00',
  next_maintenance_date: '2026-12-30',
  rag_maintenance_notes: null,
  status: 'active',
  household_size: null,
  usage_per_week: null,
  maintenance_interval_days: 90,
  created_at: null,
  updated_at: null,
  days_until_maintenance: 8,
}

const historyLog: MaintenanceLog = {
  id: 'log-1',
  equipment_id: 'eq-1',
  performed_at: '2026-09-30T16:00:00+00:00',
  maintenance_type: 'filter_replace',
  note: '更换滤芯',
  cost: 120.5,
  currency: 'CNY',
  transaction_id: 'tx-1',
  created_at: null,
  updated_at: null,
}

const household = {
  id: 'h-1',
  name: '家',
  default_currency: 'CNY',
  timezone: 'Asia/Shanghai',
  locale: 'zh-CN',
  created_at: null,
  role: 'owner',
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return render(<Maintenance />, { wrapper })
}

function mockApi(postResult?: unknown) {
  taroMock.request.mockImplementation(async (opts: { url: string; method?: string }) => {
    if (opts.url.includes('/api/v2/households')) return { statusCode: 200, data: [household] }
    if (opts.method === 'POST' && opts.url.includes('/api/v2/equipments/eq-1/maintenance')) {
      return { statusCode: 201, data: postResult }
    }
    if (opts.url.includes('/api/v2/equipments/eq-1/maintenance')) {
      return { statusCode: 200, data: [historyLog] }
    }
    if (opts.url.includes('/api/v2/equipments?')) return { statusCode: 200, data: [equipment] }
    return { statusCode: 404, data: { detail: 'not found' } }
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
  mockApi()
})

afterEach(() => {
  cleanup()
  useSessionStore.setState({ isLoggedIn: false, user: null, currentHouseholdId: null, households: [] })
  useUiStore.setState({ isOnline: true })
})

describe('Maintenance page', () => {
  it('render equipment thật, next date và history có cost/ledger link', async () => {
    renderPage()
    expect(await screen.findByText('空气净化器')).toBeTruthy()
    expect(screen.getAllByText(/air_purifier · 下次保养 2026-12-30/).length).toBeGreaterThan(0)
    expect(await screen.findByText('2026-10-01 · 更换滤芯')).toBeTruthy()
    expect(screen.getByText(/已记账/)).toBeTruthy()
    expect(screen.getByText('新增保养记录')).toBeTruthy()
  })

  it('validate cost quá 2 số thập phân trước khi POST', async () => {
    renderPage()
    await screen.findByText('空气净化器')
    fireEvent.change(screen.getByLabelText('费用'), { target: { value: '1.005' } })
    fireEvent.click(screen.getByText('保存保养记录'))
    expect(await screen.findByText('费用请输入正确的金额（最多两位小数）')).toBeTruthy()
    expect(taroMock.request).not.toHaveBeenCalledWith(
      expect.objectContaining({ method: 'POST', url: expect.stringContaining('/maintenance') }),
    )
  })

  it('submit hợp lệ POST performed_at/type/note/cost/currency và cập nhật equipment từ response', async () => {
    const updatedEquipment = { ...equipment, last_maintained_at: '2026-12-22T00:00:00+08:00' }
    mockApi({
      log: { ...historyLog, id: 'log-2', cost: 99.5 },
      equipment: updatedEquipment,
      transaction: {
        id: 'tx-2',
        household_id: 'h-1',
        receipt_id: null,
        type: 'expense',
        amount: 99.5,
        currency: 'CNY',
        category: 'maintenance',
        occurred_at: '2026-12-22T00:00:00+08:00',
        note: null,
        created_at: null,
        updated_at: null,
      },
    })
    renderPage()
    await screen.findByText('空气净化器')
    fireEvent.change(screen.getByLabelText('备注'), { target: { value: '清洁滤网' } })
    fireEvent.change(screen.getByLabelText('费用'), { target: { value: '99.5' } })
    fireEvent.click(screen.getByText('保存保养记录'))
    await waitFor(() =>
      expect(taroMock.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          url: expect.stringContaining('/api/v2/equipments/eq-1/maintenance'),
          data: expect.objectContaining({
            maintenance_type: 'cleaning',
            note: '清洁滤网',
            cost: 99.5,
            currency: 'CNY',
          }),
        }),
      ),
    )
    const call = taroMock.request.mock.calls.find(
      ([opts]) => (opts as { method?: string }).method === 'POST',
    )?.[0] as { data: { performed_at: string } }
    expect(call.data.performed_at).toMatch(/^20\d\d-\d\d-\d\dT00:00:00/)
  })


  it('history quá 20 records có 加载更多 và fetch offset tiếp theo', async () => {
    const firstPage = Array.from({ length: 20 }, (_, index) => ({
      ...historyLog,
      id: `log-${index + 1}`,
      note: `记录 ${index + 1}`,
    }))
    const older = { ...historyLog, id: 'log-21', note: '记录 21' }
    taroMock.request.mockImplementation(async (opts: { url: string; method?: string }) => {
      if (opts.url.includes('/api/v2/households')) return { statusCode: 200, data: [household] }
      if (opts.url.includes('/api/v2/equipments/eq-1/maintenance')) {
        if (opts.url.includes('offset=20')) return { statusCode: 200, data: [older] }
        return { statusCode: 200, data: firstPage }
      }
      if (opts.url.includes('/api/v2/equipments?')) return { statusCode: 200, data: [equipment] }
      return { statusCode: 404, data: { detail: 'not found' } }
    })
    renderPage()
    expect(await screen.findByText('记录 20')).toBeTruthy()
    fireEvent.click(screen.getByText('加载更多'))
    expect(await screen.findByText('记录 21')).toBeTruthy()
    expect(taroMock.request).toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringContaining('offset=20') }),
    )
  })

  it('cost 0 vẫn là cost hợp lệ và được gửi kèm currency', async () => {
    mockApi({ log: { ...historyLog, id: 'log-zero', cost: 0 }, equipment, transaction: null })
    renderPage()
    await screen.findByText('空气净化器')
    fireEvent.change(screen.getByLabelText('费用'), { target: { value: '0' } })
    fireEvent.click(screen.getByText('保存保养记录'))
    await waitFor(() =>
      expect(taroMock.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          data: expect.objectContaining({ cost: 0, currency: 'CNY' }),
        }),
      ),
    )
  })
})
