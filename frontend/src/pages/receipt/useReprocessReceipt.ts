/**
 * useReprocessReceipt — confirm + POST reprocess + refetch detail.
 *
 * Reprocess là thao tác phá hủy draft/OCR lines hiện tại: luôn hỏi xác
 * nhận trước. Backend chỉ chấp nhận failed/needs_review và queue lại cùng
 * ảnh gốc; completed/pending/processing trả 409.
 */
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { confirmDialog } from '../../ui/primitives/Dialog'
import { showToast } from '../../ui/primitives/Toast'
import { ApiError } from '../../services/errors'
import { reprocessReceipt } from '../../services/receipts'
import { useReviewDraftStore } from '../../store/reviewDraft'

export function useReprocessReceipt(receiptId: string, refetch: () => void) {
  const [reprocessing, setReprocessing] = useState(false)
  const queryClient = useQueryClient()

  const requestReprocess = async () => {
    const ok = await confirmDialog({
      title: '重新识别这张小票？',
      content: '将使用原图片重新识别；当前识别明细和未提交的修改都会被清除。',
      confirmText: '重新识别',
      cancelText: '取消',
    })
    if (!ok) return
    setReprocessing(true)
    try {
      await reprocessReceipt(receiptId)
      void queryClient.invalidateQueries({ queryKey: ['receipts'] })
      if (useReviewDraftStore.getState().receiptId === receiptId) {
        // Giữ receiptId để effect init không hồi sinh line set cũ trong
        // khoảng chờ refetch; unmount ReviewForm vẫn clear như trước.
        useReviewDraftStore.setState({
          lines: [], baseLineIds: [], lastRemoved: null,
        })
      }
      showToast('已提交重新识别', 'success')
      refetch()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        refetch()
        showToast('小票状态已更新，请查看最新结果', 'info')
      } else if (e instanceof ApiError) {
        showToast(e.messageZh, 'error')
      } else {
        showToast('网络异常，请检查网络后重试', 'error')
      }
    } finally {
      setReprocessing(false)
    }
  }

  return { reprocessing, requestReprocess }
}
