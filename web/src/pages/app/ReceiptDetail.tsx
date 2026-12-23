/**
 * Receipt detail (/app/receipts/:id) — processing state + review/confirm.
 *
 * Honest states, no fake progress:
 * - pending / processing: the worker may still be processing the image,
 *   so the page polls until a terminal state instead of showing a fake
 *   percentage. A dead queue simply remains pending; no progress is
 *   invented.
 * - failed: shows the backend error_message when present.
 * - needs_review: line editor + summary + confirm action.
 * - completed: read-only lines + how many items went to the fridge.
 *
 * D-F2: failed/needs_review expose 重新识别 behind an explicit browser
 * confirmation because it discards unsubmitted edits. Server-side OCR lines
 * remain visible as the last known-good evidence until a fresh parse replaces
 * them atomically.
 * D-F3 is closed: review submits the full corrected line set — existing
 * lines update, omitted lines delete, and added lines submit line_id=null
 * with raw_name. canonical_name can map a line to a master ingredient.
 */
import { useCallback, useEffect, useState } from 'react'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { Link, useParams } from 'react-router'
import {
  confirmReceipt,
  getReceipt,
  reprocessReceipt,
  RECEIPT_STATUS_LABELS,
  type ConfirmLineInput,
  type ReceiptDetail,
} from '../../lib/api'
import { formatMoney, lineTotal, reconciliationDiff, resolveCurrency, round2, unitPriceFromLine } from '../../lib/format'
import { StatusChip, type ChipTone } from '../../components/StatusChip'
import { useLanguage } from '../../lib/i18n'

function receiptTone(status: ReceiptDetail['status']): ChipTone {
  switch (status) {
    case 'failed':
      return 'error'
    case 'needs_review':
      return 'warning'
    case 'completed':
      return 'success'
    case 'processing':
      return 'accent'
    case 'pending':
    default:
      return 'neutral'
  }
}

interface LineDraft {
  client_key: string
  line_id: string | null
  raw_name: string
  canonical_name: string
  quantity: string
  unit: string
  unitPrice: string
  is_stock_item: boolean
}

function toDraft(line: ReceiptDetail['lines'][number]): LineDraft {
  return {
    client_key: line.id,
    line_id: line.id,
    raw_name: line.raw_name,
    canonical_name: line.canonical_name ?? '',
    quantity: String(line.quantity),
    unit: line.unit,
    unitPrice: String(unitPriceFromLine(line.price, line.quantity)),
    is_stock_item: line.is_stock_item,
  }
}

const INITIAL_RECEIPT_POLL_DELAY_MS = 2000
const MAX_RECEIPT_POLL_DELAY_MS = 10000

export function nextReceiptPollDelay(currentDelay: number): number {
  return Math.min(MAX_RECEIPT_POLL_DELAY_MS, Math.round(currentDelay * 1.5))
}

let addedLineCounter = 0

function emptyDraft(): LineDraft {
  addedLineCounter += 1
  return {
    client_key: `new-${addedLineCounter}`,
    line_id: null,
    raw_name: '',
    canonical_name: '',
    quantity: '1',
    unit: '个',
    unitPrice: '0',
    is_stock_item: true,
  }
}

function draftPrice(d: LineDraft): number {
  const q = Number(d.quantity)
  const p = Number(d.unitPrice)
  if (Number.isNaN(q) || Number.isNaN(p)) return NaN
  return lineTotal(q, p)
}

export function ReceiptDetailPage() {
  const { t } = useLanguage()
  const { id } = useParams<{ id: string }>()
  const [detail, setDetail] = useState<ReceiptDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<LineDraft[]>([])
  const [confirming, setConfirming] = useState(false)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState<{ inventory_created: number; sum: number } | null>(null)
  const [reprocessing, setReprocessing] = useState(false)
  const [reprocessError, setReprocessError] = useState<string | null>(null)

  const load = useCallback(() => {
    if (!id) return
    setLoading(true)
    setError(null)
    getReceipt(id)
      .then((d) => {
        setDetail(d)
        setDrafts(d.lines.map(toDraft))
        setConfirmed(null)
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : '加载小票失败')
      })
      .finally(() => setLoading(false))
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!detail) return
    if (detail.status !== 'pending' && detail.status !== 'processing') return
    const currentStatus = detail.status
    let cancelled = false
    let timer: number | undefined
    let delay = INITIAL_RECEIPT_POLL_DELAY_MS

    const schedulePoll = () => {
      timer = window.setTimeout(() => {
        getReceipt(detail.id)
          .then((fresh) => {
            if (cancelled) return
            if (fresh.status !== currentStatus) {
              setDetail(fresh)
              if (fresh.status !== 'pending' && fresh.status !== 'processing') {
                setDrafts(fresh.lines.map(toDraft))
                setConfirmed(null)
              }
              return
            }
            delay = nextReceiptPollDelay(delay)
            schedulePoll()
          })
          .catch(() => {
            // A transient network error must not replace the receipt with a
            // page-level error while recognition is still in progress.
            if (!cancelled) {
              delay = nextReceiptPollDelay(delay)
              schedulePoll()
            }
          })
      }, delay)
    }

    schedulePoll()
    return () => {
      cancelled = true
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [detail])

  const updateDraft = (index: number, patch: Partial<LineDraft>) => {
    setDrafts((prev) => prev.map((d, i) => (i === index ? { ...d, ...patch } : d)))
  }

  const addDraft = () => {
    setConfirmError(null)
    setDrafts((prev) => [...prev, emptyDraft()])
  }

  const removeDraft = (index: number) => {
    setConfirmError(null)
    if (drafts.length <= 1) {
      setConfirmError('至少保留一行明细')
      return
    }
    setDrafts((prev) => prev.filter((_, i) => i !== index))
  }

  const adoptReturnedLineIds = (res: ReceiptDetail) => {
    setDrafts((prev) => {
      if (prev.length !== res.lines.length) return prev
      return prev.map((d, i) => {
        if (d.line_id) return d
        const returned = res.lines[i]
        return {
          ...d,
          client_key: returned.id,
          line_id: returned.id,
          canonical_name: d.canonical_name || returned.canonical_name || '',
        }
      })
    })
  }

  const handleConfirm = async () => {
    if (!detail) return
    setConfirmError(null)
    const lines: ConfirmLineInput[] = []
    for (const d of drafts) {
      const q = Number(d.quantity)
      const price = draftPrice(d)
      if (!d.unit.trim()) {
        setConfirmError('请填写每一行的单位')
        return
      }
      if (!d.raw_name.trim()) {
        setConfirmError('请填写每一行的商品名称')
        return
      }
      if (!(q > 0) || Number.isNaN(price) || (price < 0 && d.is_stock_item)) {
        setConfirmError('请检查每一行的数量与单价（数量须大于 0；负数仅限不入库的优惠/费用行）')
        return
      }
      lines.push({
        line_id: d.line_id,
        quantity: round2(q),
        unit: d.unit.trim(),
        price,
        is_stock_item: d.is_stock_item,
        raw_name: d.raw_name.trim(),
        canonical_name: d.canonical_name.trim() || null,
      })
    }
    if (lines.length === 0) {
      setConfirmError('没有可确认的行')
      return
    }
    setConfirming(true)
    try {
      const res = await confirmReceipt(
        detail.id,
        lines,
        detail.lines.map((line) => line.id),
      )
      const sum = round2(lines.reduce((acc, l) => acc + l.price, 0))
      setDetail(res)
      if (res.status === 'completed') {
        setConfirmed({ inventory_created: res.inventory_created, sum })
      } else {
        adoptReturnedLineIds(res)
        setConfirmError('仍有差额或信息需要核对，请继续检查后重新提交。')
      }
    } catch (err) {
      const status = (err as Error & { status?: number }).status
      if (status === 409) {
        const message = err instanceof Error ? err.message : ''
        setConfirmError(
          message.includes('receipt lines changed')
            ? '明细已在其他页面或会话中更新，请刷新后再试。'
            : '这张小票已不在待核对状态，请刷新后查看。',
        )
      } else if (status === 422) {
        setConfirmError('提交被拒绝，请检查各行的数量、单位与金额。')
      } else {
        setConfirmError(err instanceof Error ? err.message : '确认失败')
      }
    } finally {
      setConfirming(false)
    }
  }

  const handleReprocess = async () => {
    if (!detail || reprocessing) return
    const ok = window.confirm(
      '重新识别将放弃当前未提交的修改，并使用原图片重新处理；识别成功后会替换当前明细。确定继续吗？',
    )
    if (!ok) return
    setReprocessing(true)
    setReprocessError(null)
    try {
      await reprocessReceipt(detail.id)
      // Leave the editing surface before the refetch lands, but keep the
      // server-side lines visible: reprocess preserves them as the last
      // known-good evidence until a fresh parse succeeds.
      setDetail({ ...detail, status: 'pending', error_message: null, inventory_created: 0 })
      setDrafts([])
      setConfirmed(null)
      load()
    } catch (err) {
      const status = (err as Error & { status?: number }).status
      if (status === 409) {
        const message = err instanceof Error ? err.message : ''
        if (message.includes('image file is missing')) {
          // The backend rolled the reset back in this case: keep the user's
          // unsubmitted edits instead of refetching over them.
          setReprocessError('找不到原始图片，请重新上传这张小票。')
        } else if (message.includes('inventory or ledger entries')) {
          setReprocessError('这张小票已生成库存或记账记录，无法重新识别。')
        } else {
          setReprocessError('小票状态已更新，请查看最新结果。')
          load()
        }
      } else {
        setReprocessError(err instanceof Error ? err.message : '重新识别失败')
      }
    } finally {
      setReprocessing(false)
    }
  }

  if (loading) {
    return (
      <div className="page">
        <h1 className="page-title">小票</h1>
        <LoadingSkeleton label="加载中…" />
      </div>
    )
  }

  if (error || !detail) {
    return (
      <div className="page">
        <h1 className="page-title">小票</h1>
        <p className="page-error">{error ?? '找不到这张小票'}</p>
        <p>
          <Link to="/app/receipts">← 返回小票列表</Link>
        </p>
      </div>
    )
  }

  const canReprocess = detail.status === 'failed' || detail.status === 'needs_review'
  const currency = resolveCurrency(detail.currency)
  const linesSum = round2(drafts.reduce((acc, d) => acc + (draftPrice(d) || 0), 0))
  const machineTotalMissing = detail.total_amount <= 0 && detail.total_amount_present === false
  const machineTotalZero = detail.total_amount === 0 && detail.total_amount_present === true
  // When OCR/structuring could not read any total, the backend treats the
  // user-corrected line sum as the human-approved total at confirm time.
  // Use that same effective total for the client-side gate. An explicitly
  // machine-read zero total remains impossible to confirm as an expense.
  const reconciliationTotal = machineTotalMissing ? linesSum : detail.total_amount
  const recon = reconciliationDiff(reconciliationTotal, linesSum)
  const isReview = detail.status === 'needs_review' && !confirmed
  const stuck = detail.status === 'pending' || detail.status === 'processing'

  return (
    <div className="page">
      <h1 className="page-title">{detail.store_name ?? '未命名商店'}</h1>
      <p className="receipt-head">
        <StatusChip tone={receiptTone(detail.status)} label={RECEIPT_STATUS_LABELS[detail.status]} />
        <span>
          总计 {formatMoney(detail.total_amount, currency)}
          {detail.purchased_at ? ` · 购买于 ${detail.purchased_at.slice(0, 10)}` : ''}
        </span>
      </p>

      {confirmed && (
        <div className="notice notice-success" role="status">
          已确认：{confirmed.inventory_created} 件食材已记入冰箱，记账{' '}
          {formatMoney(confirmed.sum, currency)}。
        </div>
      )}

      {reprocessError && (
        <p className="page-error" role="alert">
          {reprocessError}
        </p>
      )}

      {stuck && (
        <div className="notice notice-neutral" role="status">
          {t['receipt.recognitionProcessing']}
        </div>
      )}

      {detail.status === 'failed' && (
        <div className="notice notice-error" role="status">
          <strong>识别失败。</strong>
          {detail.error_message ? `原因：${detail.error_message}` : '暂无失败原因。'}
          <p>
            <button
              type="button"
              className="btn btn-sm"
              disabled={reprocessing}
              onClick={() => void handleReprocess()}
            >
              {reprocessing ? '提交中…' : '重新识别'}
            </button>
          </p>
        </div>
      )}

      {detail.status === 'completed' && (
        <p className="page-note">已确认入库：{detail.inventory_created} 件食材已记入冰箱。</p>
      )}

      {detail.lines.length === 0 && !stuck && (
        <p className="page-empty">这张小票没有明细行。</p>
      )}

      {(detail.lines.length > 0 || isReview) && (
        <section aria-label="小票明细">
          <h2>明细</h2>
          {isReview ? (
            <>
              <p className="page-note">
                请核对每一行：数量、单位、单价与是否入库。金额为行小计（数量 ×
                单价），提交时将与小票总计核对（误差须在 2% 以内）。
              </p>
              <p className="page-note">
                可以新增或删除明细行；提交的是核对后的完整明细。标准名称可留空，填写时需匹配已有食材。
              </p>
              <ul className="review-lines">
                {drafts.map((d, i) => {
                  const price = draftPrice(d)
                  return (
                    <li key={d.client_key} className="review-line">
                      {d.line_id ? (
                        <span className="review-line-name">{d.raw_name}</span>
                      ) : (
                        <label className="review-field review-field-wide">
                          商品名称
                          <input
                            type="text"
                            value={d.raw_name}
                            onChange={(e) => updateDraft(i, { raw_name: e.target.value })}
                          />
                        </label>
                      )}
                      <label className="review-field review-field-wide">
                        标准名称（可选）
                        <input
                          type="text"
                          value={d.canonical_name}
                          onChange={(e) => updateDraft(i, { canonical_name: e.target.value })}
                        />
                      </label>
                      <label className="review-field">
                        数量
                        <input
                          type="number"
                          min="0"
                          step="any"
                          inputMode="decimal"
                          value={d.quantity}
                          onChange={(e) => updateDraft(i, { quantity: e.target.value })}
                        />
                      </label>
                      <label className="review-field">
                        单位
                        <input
                          type="text"
                          value={d.unit}
                          onChange={(e) => updateDraft(i, { unit: e.target.value })}
                        />
                      </label>
                      <label className="review-field">
                        单价
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          inputMode="decimal"
                          value={d.unitPrice}
                          onChange={(e) => updateDraft(i, { unitPrice: e.target.value })}
                        />
                      </label>
                      <span className="review-line-subtotal">
                        小计 {Number.isNaN(price) ? '—' : formatMoney(price, currency)}
                      </span>
                      <label className="review-stock">
                        <input
                          type="checkbox"
                          checked={d.is_stock_item}
                          onChange={(e) => updateDraft(i, { is_stock_item: e.target.checked })}
                        />
                        入库
                      </label>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => removeDraft(i)}
                      >
                        删除
                      </button>
                    </li>
                  )
                })}
              </ul>
              <p>
                <button type="button" className="btn btn-sm" onClick={addDraft}>
                  ＋ 添加一行
                </button>
              </p>
              <div className="review-summary" aria-label="核对汇总">
                <span>
                  行小计合计 {formatMoney(linesSum, currency)}
                </span>
                <span>
                  小票总计 {machineTotalMissing ? '未识别' : formatMoney(detail.total_amount, currency)}
                </span>
                <span>
                  {machineTotalMissing
                    ? `差异 未识别总计，将按行小计合计 ${formatMoney(linesSum, currency)} 确认`
                    : machineTotalZero
                      ? `差异 ${formatMoney(recon.diff, currency)}；机器识别总计为 0，无法确认支出`
                      : `差异 ${formatMoney(recon.diff, currency)}（${recon.pct}%）${recon.withinThreshold ? ' · 在 2% 以内' : ' · 超出 2%，请核对'}`}
                </span>
              </div>
              {confirmError && (
                <p className="page-error" role="alert">
                  {confirmError}
                </p>
              )}
              {canReprocess && (
                <p>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={reprocessing}
                    onClick={() => void handleReprocess()}
                  >
                    {reprocessing ? '提交中…' : '重新识别'}
                  </button>
                </p>
              )}
              <button
                type="button"
                className="btn btn-primary btn-lg"
                disabled={confirming || reprocessing || !recon.withinThreshold}
                aria-busy={confirming}
                onClick={() => void handleConfirm()}
              >
                {confirming ? '确认中…' : '确认入库记账'}
              </button>
              {!recon.withinThreshold && (
                <p className="page-note">
                  {machineTotalMissing
                    ? '请至少填写一行有效金额后才能确认。'
                    : machineTotalZero
                      ? '机器识别总计为 0 时无法确认支出，请重新识别或核对原图。'
                      : '差异超出 2% 时无法确认，请先核对各行金额。'}
                </p>
              )}
            </>
          ) : (
            <ul className="receipt-lines">
              {detail.lines.map((l) => (
                <li key={l.id} className="receipt-line-row">
                  <span className="receipt-line-name">
                    {l.canonical_name ?? l.raw_name}
                    {l.canonical_name && l.canonical_name !== l.raw_name ? (
                      <span className="receipt-line-raw">（{l.raw_name}）</span>
                    ) : null}
                  </span>
                  <span>
                    {l.quantity} {l.unit}
                  </span>
                  <span>{formatMoney(l.price, resolveCurrency(l.currency))}</span>
                  <span>{l.is_stock_item ? '入库' : '不入库'}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <p>
        <Link to="/app/receipts">← 返回小票列表</Link>
      </p>
    </div>
  )
}
