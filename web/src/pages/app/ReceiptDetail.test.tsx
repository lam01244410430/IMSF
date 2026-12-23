import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextReceiptPollDelay, ReceiptDetailPage } from './ReceiptDetail'
import type { ReceiptDetail as ReceiptDetailType, ReceiptLine } from '../../lib/api'
import { LanguageProvider } from '../../lib/LanguageProvider'

const LINE: ReceiptLine = {
  id: 'l-1',
  line_no: 1,
  raw_name: '大米 5kg',
  quantity: 1,
  unit: '袋',
  price: 95,
  currency: 'CNY',
  canonical_ingredient_id: 'm-1',
  canonical_name: 'Gạo',
  is_stock_item: true,
}

const LINE_TWO: ReceiptLine = {
  ...LINE,
  id: 'l-2',
  line_no: 2,
  raw_name: '食盐',
  unit: '袋',
  price: 0,
  canonical_ingredient_id: null,
  canonical_name: null,
}

function detail(over: Partial<ReceiptDetailType> = {}): ReceiptDetailType {
  return {
    id: 'r-1',
    household_id: 'h-1',
    uploaded_by_user_id: 'u-1',
    image_url: '/api/v2/receipts/r-1/image',
    store_name: '永辉超市',
    purchased_at: null,
    total_amount: 100,
    currency: 'CNY',
    status: 'needs_review',
    ocr_raw_text: null,
    error_message: 'tổng dòng lệch 5.00% so với tổng hóa đơn',
    processed_at: null,
    created_at: null,
    updated_at: null,
    lines: [LINE],
    inventory_created: 0,
    ...over,
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function renderPage() {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={['/app/receipts/r-1']}>
        <Routes>
          <Route path="/app/receipts/:id" element={<ReceiptDetailPage />} />
        </Routes>
      </MemoryRouter>
    </LanguageProvider>,
  )
}

describe('receipt polling backoff', () => {
  it('increases unchanged-status polls toward a ten-second ceiling', () => {
    expect(nextReceiptPollDelay(2000)).toBe(3000)
    expect(nextReceiptPollDelay(3000)).toBe(4500)
    expect(nextReceiptPollDelay(9000)).toBe(10000)
    expect(nextReceiptPollDelay(10000)).toBe(10000)
  })
})

describe('ReceiptDetailPage review editing', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  let confirmBodies: Array<{
    lines: Array<Record<string, unknown>>
    base_line_ids?: string[]
  }>
  let confirmResponse: ReceiptDetailType
  let confirmStatus: number
  let confirmErrorBody: unknown
  let initialDetail: ReceiptDetailType
  let reprocessCalls: RequestInit[]
  let reprocessStatus: number
  let reprocessErrorBody: unknown

  beforeEach(() => {
    confirmBodies = []
    confirmResponse = detail({ status: 'completed', inventory_created: 2 })
    confirmStatus = 200
    confirmErrorBody = null
    initialDetail = detail()
    reprocessCalls = []
    reprocessStatus = 202
    reprocessErrorBody = null
    fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.includes('/reprocess')) {
        reprocessCalls.push(init ?? {})
        if (reprocessStatus !== 202) {
          return Promise.resolve(jsonResponse(reprocessErrorBody, reprocessStatus))
        }
        initialDetail = detail({
          status: 'pending', error_message: null,
        })
        return Promise.resolve(jsonResponse({ id: 'r-1', status: 'pending' }, 202))
      }
      if (url.includes('/confirm')) {
        confirmBodies.push(JSON.parse(String(init?.body)))
        if (confirmStatus !== 200) {
          return Promise.resolve(jsonResponse(confirmErrorBody, confirmStatus))
        }
        return Promise.resolve(jsonResponse(confirmResponse))
      }
      if (url.includes('/api/v2/receipts/r-1')) {
        return Promise.resolve(jsonResponse(initialDetail))
      }
      return Promise.resolve(jsonResponse({}, 404))
    })
    vi.stubGlobal('fetch', fetchMock)
    window.localStorage.clear()
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('does not reprocess when the confirmation is cancelled', async () => {
    initialDetail = detail({ status: 'failed', error_message: '图片模糊' })
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: '重新识别' }))
    expect(window.confirm).toHaveBeenCalledWith(
      '重新识别将放弃当前未提交的修改，并使用原图片重新处理；识别成功后会替换当前明细。确定继续吗？',
    )
    expect(reprocessCalls).toHaveLength(0)
  })

  it('reprocesses a failed receipt after confirmation and shows the pending state', async () => {
    initialDetail = detail({ status: 'failed', error_message: '图片模糊' })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: '重新识别' }))
    await waitFor(() => expect(reprocessCalls).toHaveLength(1))
    expect(reprocessCalls[0].method).toBe('POST')
    expect(reprocessCalls[0].body).toBeUndefined()
    expect(await screen.findByText('小票仍处于待识别状态；状态更新后页面会自动刷新。')).toBeDefined()
    expect(screen.getByText('Gạo')).toBeDefined()
  })

  it('keeps unsubmitted edits and explains the cause when the original image is missing', async () => {
    reprocessStatus = 409
    reprocessErrorBody = { detail: 'Receipt image file is missing; upload the receipt again' }
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderPage()
    expect(await screen.findByText('大米 5kg')).toBeDefined()

    const unitPrice = screen.getByLabelText('单价') as HTMLInputElement
    fireEvent.change(unitPrice, { target: { value: '80' } })
    fireEvent.click(screen.getByRole('button', { name: '重新识别' }))

    expect(await screen.findByText('找不到原始图片，请重新上传这张小票。')).toBeDefined()
    expect((screen.getByLabelText('单价') as HTMLInputElement).value).toBe('80')
    expect(screen.queryByText('小票状态已更新，请查看最新结果。')).toBeNull()
  })

  it('shows reprocess in review and surfaces a 409 without dropping the receipt', async () => {
    reprocessStatus = 409
    reprocessErrorBody = { detail: "Cannot reprocess a receipt with status 'completed'" }
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: '重新识别' }))
    await waitFor(() => expect(reprocessCalls).toHaveLength(1))
    expect(await screen.findByText('小票状态已更新，请查看最新结果。')).toBeDefined()
    expect(screen.getByText('大米 5kg')).toBeDefined()
  })

  it.each([
    ['zh-CN', '小票仍处于待识别状态；状态更新后页面会自动刷新。'],
    ['vi', 'Hóa đơn vẫn đang chờ nhận diện; trang sẽ tự cập nhật khi trạng thái thay đổi.'],
    ['en', 'This receipt is still awaiting recognition; the page will update when its status changes.'],
  ])('shows a truthful processing notice for pending receipts in %s', async (lang, message) => {
    initialDetail = detail({ status: 'pending', lines: [] })
    window.localStorage.setItem('imsf.lang', lang)
    renderPage()
    expect(await screen.findByText(message)).toBeDefined()
    expect(screen.queryByText(/GPU|虚假的识别进度/)).toBeNull()
  })

  it('polls a pending receipt until recognition reaches review', async () => {
    initialDetail = detail({ status: 'pending', lines: [] })
    renderPage()
    expect(await screen.findByText('小票仍处于待识别状态；状态更新后页面会自动刷新。')).toBeDefined()

    initialDetail = detail()
    expect(await screen.findByText('大米 5kg', {}, { timeout: 3500 })).toBeDefined()
    expect(screen.queryByText('小票仍处于待识别状态；状态更新后页面会自动刷新。')).toBeNull()
  })

  it('adds a line with line_id null plus raw/canonical names in the confirm payload', async () => {
    renderPage()
    expect(await screen.findByText('大米 5kg')).toBeDefined()
    expect(screen.queryByText(/暂不支持新增行/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '＋ 添加一行' }))
    fireEvent.change(screen.getByLabelText('商品名称'), {
      target: { value: '鲜鸡蛋 10枚' },
    })
    fireEvent.change(screen.getAllByLabelText(/标准名称/)[1], {
      target: { value: '鸡蛋' },
    })
    fireEvent.change(screen.getAllByLabelText('单价')[1], {
      target: { value: '5' },
    })
    fireEvent.click(screen.getByRole('button', { name: '确认入库记账' }))

    await waitFor(() => expect(confirmBodies).toHaveLength(1))
    expect(confirmBodies[0].base_line_ids).toEqual(['l-1'])
    expect(confirmBodies[0].lines).toHaveLength(2)
    expect(confirmBodies[0].lines[0]).toMatchObject({
      line_id: 'l-1', raw_name: '大米 5kg', canonical_name: 'Gạo',
    })
    expect(confirmBodies[0].lines[1]).toEqual({
      line_id: null,
      quantity: 1,
      unit: '个',
      price: 5,
      is_stock_item: true,
      raw_name: '鲜鸡蛋 10枚',
      canonical_name: '鸡蛋',
    })
  })

  it('lets the user add the first line when recognition found no items', async () => {
    initialDetail = detail({ lines: [] })
    renderPage()
    expect(await screen.findByText('这张小票没有明细行。')).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: '＋ 添加一行' }))
    fireEvent.change(screen.getByLabelText('商品名称'), {
      target: { value: '鲜鸡蛋 10枚' },
    })
    fireEvent.change(screen.getByLabelText('单价'), { target: { value: '100' } })
    fireEvent.click(screen.getByRole('button', { name: '确认入库记账' }))

    await waitFor(() => expect(confirmBodies).toHaveLength(1))
    expect(confirmBodies[0].lines).toHaveLength(1)
    expect(confirmBodies[0].lines[0]).toMatchObject({
      line_id: null,
      raw_name: '鲜鸡蛋 10枚',
      price: 100,
    })
  })

  it('omits a deleted existing line from the confirm payload', async () => {
    initialDetail = detail({ lines: [LINE, LINE_TWO] })
    renderPage()
    expect(await screen.findByText('大米 5kg')).toBeDefined()

    fireEvent.click(screen.getAllByRole('button', { name: '删除' })[0])
    expect(screen.queryByText('大米 5kg')).toBeNull()
    fireEvent.change(screen.getByLabelText('单价'), { target: { value: '100' } })
    fireEvent.click(screen.getByRole('button', { name: '确认入库记账' }))

    await waitFor(() => expect(confirmBodies).toHaveLength(1))
    expect(confirmBodies[0].lines).toHaveLength(1)
    expect(confirmBodies[0].lines[0].line_id).toBe('l-2')
  })

  it('shows a stale-line-set message for concurrency 409s', async () => {
    initialDetail = detail({ lines: [{ ...LINE, price: 100 }] })
    confirmStatus = 409
    confirmErrorBody = {
      detail: 'receipt lines changed since this review draft was opened; refresh and retry',
    }
    renderPage()
    expect(await screen.findByText('大米 5kg')).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: '确认入库记账' }))
    expect(await screen.findByText('明细已在其他页面或会话中更新，请刷新后再试。')).toBeDefined()
    expect(screen.queryByText('这张小票已不在待核对状态，请刷新后查看。')).toBeNull()
  })

  it('allows confirm from the corrected line sum when the machine total is missing', async () => {
    initialDetail = detail({ total_amount: 0, total_amount_present: false })
    renderPage()
    expect(await screen.findByText('大米 5kg')).toBeDefined()
    expect(screen.getByText(/未识别总计/)).toBeDefined()

    const button = screen.getByRole('button', { name: '确认入库记账' }) as HTMLButtonElement
    expect(button.disabled).toBe(false)
    fireEvent.click(button)

    await waitFor(() => expect(confirmBodies).toHaveLength(1))
    expect(confirmBodies[0].lines[0]).toMatchObject({ line_id: 'l-1', price: 95 })
  })

  it('keeps confirm disabled for an explicitly machine-read zero total', async () => {
    initialDetail = detail({ total_amount: 0, total_amount_present: true })
    renderPage()
    expect(await screen.findByText('大米 5kg')).toBeDefined()

    expect(screen.getByText(/机器识别总计为 0，无法确认支出/)).toBeDefined()
    expect(screen.getByText('机器识别总计为 0 时无法确认支出，请重新识别或核对原图。')).toBeDefined()
    const button = screen.getByRole('button', { name: '确认入库记账' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    fireEvent.click(button)
    expect(confirmBodies).toHaveLength(0)
  })

  it('keeps confirm disabled for a missing-total receipt on an older backend contract', async () => {
    initialDetail = detail({ total_amount: 0 })
    renderPage()
    expect(await screen.findByText('大米 5kg')).toBeDefined()

    const button = screen.getByRole('button', { name: '确认入库记账' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    fireEvent.click(button)
    expect(confirmBodies).toHaveLength(0)
  })

  it('adopts the returned id for an added line before a second confirm', async () => {
    const addedLine: ReceiptLine = {
      ...LINE,
      id: 'l-new',
      line_no: 2,
      raw_name: '鲜鸡蛋 10枚',
      price: 5,
      canonical_ingredient_id: null,
      canonical_name: null,
    }
    confirmResponse = detail({ lines: [LINE, addedLine] })
    renderPage()
    expect(await screen.findByText('大米 5kg')).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: '＋ 添加一行' }))
    fireEvent.change(screen.getByLabelText('商品名称'), {
      target: { value: '鲜鸡蛋 10枚' },
    })
    fireEvent.change(screen.getAllByLabelText('单价')[1], {
      target: { value: '5' },
    })
    fireEvent.click(screen.getByRole('button', { name: '确认入库记账' }))
    await waitFor(() => expect(confirmBodies).toHaveLength(1))
    expect(confirmBodies[0].lines[1].line_id).toBeNull()
    expect(confirmBodies[0].base_line_ids).toEqual(['l-1'])

    fireEvent.click(screen.getByRole('button', { name: '确认入库记账' }))
    await waitFor(() => expect(confirmBodies).toHaveLength(2))
    expect(confirmBodies[1].lines[1].line_id).toBe('l-new')
    expect(confirmBodies[1].base_line_ids).toEqual(['l-1', 'l-new'])
  })
})
