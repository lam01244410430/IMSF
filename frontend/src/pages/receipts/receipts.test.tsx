/**
 * Component test — Receipts list parity with web: status filters query the
 * backend instead of filtering only the first client-side page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import Receipts from './index'
import { listReceipts, type Receipt } from '../../services/receipts'
import { useSessionStore } from '../../store/session'

vi.mock('../../services/receipts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/receipts')>()
  return { ...actual, listReceipts: vi.fn() }
})

const mockList = vi.mocked(listReceipts)

function receipt(
  id: string,
  store: string,
  status: Receipt['status'],
  createdAt: string,
): Receipt {
  return {
    id,
    household_id: 'hh-1',
    uploaded_by_user_id: 'u-1',
    image_url: 'https://x/1.jpg',
    store_name: store,
    purchased_at: createdAt,
    total_amount: 12.3,
    currency: 'CNY',
    status,
    ocr_raw_text: null,
    error_message: null,
    processed_at: null,
    created_at: createdAt,
    updated_at: createdAt,
  }
}

function renderReceipts() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return render(<Receipts />, { wrapper })
}

beforeEach(() => {
  vi.clearAllMocks()
  useSessionStore.setState({
    user: { id: 'u-1', wechat_openid: 'o-1' },
    households: [{ id: 'hh-1', name: '家' }],
    isLoggedIn: true,
    currentHouseholdId: 'hh-1',
  })
  mockList.mockResolvedValue([])
})

afterEach(() => {
  cleanup()
  useSessionStore.getState().clearSession()
})

describe('Receipts page — server-side status filtering', () => {
  it('all receipts dùng limit 50 phía server thay vì chỉ trang 20 client', async () => {
    mockList.mockResolvedValue([receipt('r-1', '沃尔玛', 'completed', '2026-12-20T10:00:00Z')])
    renderReceipts()
    expect(await screen.findByText('沃尔玛')).toBeTruthy()
    expect(mockList).toHaveBeenCalledWith('hh-1', { limit: 50 })
  })

  it('chip 处理中 hỏi riêng pending + processing và merge newest-first', async () => {
    mockList.mockImplementation(async (_householdId, opts) => {
      if (opts?.status === 'pending') {
        return [receipt('r-pending', '待处理店', 'pending', '2026-12-20T12:00:00Z')]
      }
      if (opts?.status === 'processing') {
        return [receipt('r-processing', '处理中店', 'processing', '2026-12-20T11:00:00Z')]
      }
      return []
    })
    renderReceipts()
    await waitFor(() => expect(mockList).toHaveBeenCalledWith('hh-1', { limit: 50 }))

    fireEvent.click(screen.getByText('处理中'))
    expect(await screen.findByText('待处理店')).toBeTruthy()
    expect(screen.getByText('处理中店')).toBeTruthy()
    expect(mockList).toHaveBeenCalledWith('hh-1', { status: 'pending', limit: 50 })
    expect(mockList).toHaveBeenCalledWith('hh-1', { status: 'processing', limit: 50 })

    const pendingRow = screen.getByText('待处理店')
    const processingRow = screen.getByText('处理中店')
    expect(pendingRow.compareDocumentPosition(processingRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('chip trạng thái đơn lẻ truyền status trực tiếp lên backend', async () => {
    mockList.mockImplementation(async (_householdId, opts) => (
      opts?.status === 'failed'
        ? [receipt('r-failed', '失败店', 'failed', '2026-12-20T10:00:00Z')]
        : []
    ))
    renderReceipts()
    await waitFor(() => expect(mockList).toHaveBeenCalledWith('hh-1', { limit: 50 }))
    fireEvent.click(screen.getByText('识别失败'))
    expect(await screen.findByText('失败店')).toBeTruthy()
    expect(mockList).toHaveBeenLastCalledWith('hh-1', { status: 'failed', limit: 50 })
  })
})
