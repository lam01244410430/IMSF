/**
 * Upload page (/app/upload) — receipt capture.
 *
 * The backend receipt pipeline is real: image upload returns 202 and the
 * worker moves the receipt through pending/processing into completed,
 * needs_review, or failed. This page therefore uploads the selected image
 * immediately and navigates to the real receipt detail; it never simulates
 * recognition progress client-side. The same idempotency key is reused for
 * a retry of the same picked image, while a new pick gets a new key.
 */
import { useEffect, useRef, useState } from 'react'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { Link, useNavigate } from 'react-router'
import { listReceipts, uploadReceipt, type Receipt } from '../../lib/api'
import { useCurrentHousehold } from '../../lib/household'
import { formatMoney, formatRelativeDate, resolveCurrency } from '../../lib/format'
import { StatusChip } from '../../components/StatusChip'
import { RECEIPT_STATUS_LABELS } from '../../lib/api'

const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const ALLOWED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp'])

function receiptTone(status: Receipt['status']): 'error' | 'warning' | 'success' | 'accent' | 'neutral' {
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

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : ''
}

function validateImage(file: File): 'type' | 'size' | null {
  if (!ALLOWED_EXTENSIONS.has(extensionOf(file.name))) return 'type'
  if (file.size > MAX_IMAGE_BYTES) return 'size'
  return null
}

function uuidv4(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function UploadPage() {
  const navigate = useNavigate()
  const { household, loading: householdLoading, error: householdError } = useCurrentHousehold()
  const [receipts, setReceipts] = useState<Receipt[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const cameraInputRef = useRef<HTMLInputElement | null>(null)
  const albumInputRef = useRef<HTMLInputElement | null>(null)
  const previewUrlRef = useRef<string | null>(null)

  useEffect(() => {
    if (!household) return
    let cancelled = false
    setLoading(true)
    listReceipts(household.id, { limit: 5 })
      .then((list) => {
        if (!cancelled) setReceipts(list)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '加载小票失败')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [household])

  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
  }, [])

  const clearPreview = () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    previewUrlRef.current = null
    setPreviewUrl(null)
  }

  const replacePreview = (file: File) => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    const url = URL.createObjectURL(file)
    previewUrlRef.current = url
    setPreviewUrl(url)
  }

  const startUpload = async (file: File, key: string) => {
    if (!household) return
    setUploading(true)
    setUploadError(null)
    try {
      const receipt = await uploadReceipt(household.id, file, key)
      navigate(`/app/receipts/${receipt.id}`)
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : '上传失败，请重试')
    } finally {
      setUploading(false)
    }
  }

  const handleFilePicked = (input: HTMLInputElement) => {
    const file = input.files?.[0]
    // Clearing the input lets picking the same file twice still fire change.
    input.value = ''
    if (!file) return
    const invalid = validateImage(file)
    if (invalid === 'type' || invalid === 'size') {
      // Do not leave a previous valid pick behind an error for the new,
      // rejected pick; retry would otherwise upload the wrong image.
      setSelectedFile(null)
      setIdempotencyKey(null)
      clearPreview()
      setUploadError(invalid === 'type'
        ? '仅支持 JPG、PNG、WebP 图片'
        : '图片超过 10 MB，请重新拍摄或压缩后上传')
      return
    }
    const key = uuidv4()
    setSelectedFile(file)
    setIdempotencyKey(key)
    replacePreview(file)
    void startUpload(file, key)
  }

  const retryUpload = () => {
    if (!selectedFile || !idempotencyKey) return
    void startUpload(selectedFile, idempotencyKey)
  }

  const actionsDisabled = uploading || householdLoading || !household

  return (
    <div className="page">
      <h1 className="page-title">拍照</h1>

      <div className="upload-layout">
        <section className="upload-capture" aria-label="拍摄小票">
          <div className="upload-capture-frame">
            {previewUrl ? (
              <img className="upload-preview-image" src={previewUrl} alt="已选择的小票照片" />
            ) : (
              <>
                <span className="upload-capture-glyph" aria-hidden="true">▣</span>
                <span>小票照片将显示在这里</span>
              </>
            )}
          </div>
          <input
            ref={cameraInputRef}
            type="file"
            hidden
            aria-label="拍摄小票照片"
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            capture="environment"
            onChange={(event) => handleFilePicked(event.currentTarget)}
          />
          <input
            ref={albumInputRef}
            type="file"
            hidden
            aria-label="从相册选择小票照片"
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            onChange={(event) => handleFilePicked(event.currentTarget)}
          />
          <p className="upload-scan-notice" role="status">
            {uploading ? '上传中…' : '支持 JPG、PNG、WebP，大小不超过 10 MB。'}
          </p>
          {uploadError && (
            <div className="upload-error-row" role="alert">
              <span>{uploadError}</span>
              {selectedFile && idempotencyKey && !uploading && (
                <button type="button" className="btn btn-outline" onClick={retryUpload}>
                  重新上传
                </button>
              )}
            </div>
          )}
          <div className="upload-actions">
            <button
              type="button"
              className="btn btn-primary btn-lg upload-action"
              disabled={actionsDisabled}
              onClick={() => cameraInputRef.current?.click()}
            >
              拍照
            </button>
            <button
              type="button"
              className="btn btn-outline btn-lg upload-action"
              disabled={actionsDisabled}
              onClick={() => albumInputRef.current?.click()}
            >
              从相册选择
            </button>
          </div>
        </section>

        <section className="upload-detail" aria-label="拍摄说明">
          <h2>如何使用</h2>
          <ol className="upload-steps">
            <li>买菜回来，拍一张小票。</li>
            <li>系统识别商品并核对总价，确认后食材进冰箱、支出进账本。</li>
            <li>食材快过期时，看看菜谱推荐，做一道菜，不浪费。</li>
          </ol>
          <p className="upload-detail-note">
            上传成功后会打开这张小票；识别完成前请稍候，识别结果可在详情页核对。
          </p>
          <p>
            <Link className="btn btn-outline" to="/app/receipts">
              查看全部小票
            </Link>
          </p>
        </section>
      </div>

      <section className="recent-receipts" aria-label="最近小票">
        <h2>最近小票</h2>
        {householdLoading && <LoadingSkeleton label="加载中…" />}
        {householdError && <p className="page-error">{householdError}</p>}
        {error && <p className="page-error">{error}</p>}
        {!householdLoading && !householdError && !loading && receipts.length === 0 && (
          <p className="page-empty">还没有小票</p>
        )}
        {loading && <LoadingSkeleton label="加载中…" />}
        <ul className="receipt-list">
          {receipts.map((r) => (
            <li key={r.id} className="receipt-row">
              <Link to={`/app/receipts/${r.id}`} className="receipt-row-link">
                <span className="receipt-store">{r.store_name ?? '未命名商店'}</span>
                <span className="receipt-meta">
                  {formatRelativeDate(r.created_at, household?.timezone)}
                  {' · '}
                  {formatMoney(r.total_amount, resolveCurrency(r.currency))}
                </span>
                <StatusChip tone={receiptTone(r.status)} label={RECEIPT_STATUS_LABELS[r.status]} />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
