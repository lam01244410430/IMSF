/**
 * Notifications bell in the app topbar (plan §5.3 — NOT a separate
 * route). Dropdown panel: list from GET /api/v2/notifications, and the
 * Lazy Tracking respond actions (已用完 / 再放三天) inline for open
 * lazy_tracking items.
 *
 * Read state is server-side: opening the panel marks the visible
 * sent/delivered rows read through POST /notifications/read, so badges and
 * dashboard unread counts stay in sync across devices. read rows remain
 * open/actionable until the Lazy Tracking respond endpoint closes them.
 */
import { useAnimatedList } from '../lib/use-animated-list'
import { useCallback, useEffect, useRef, useState } from 'react'
import { getStoredHouseholdId, HOUSEHOLD_CHANGED_EVENT } from '../lib/auth'
import {
  isOpenNotification,
  isUnreadNotification,
  listHouseholds,
  listNotifications,
  markNotificationsRead,
  notificationText,
  respondNotification,
  type AppNotification,
} from '../lib/api'
import { formatRelativeDate } from '../lib/format'
import { LoadingSkeleton } from './LoadingSkeleton'
import { OverlayMotion, OverlayPresence } from './OverlayMotion'

const TYPE_LABELS: Record<AppNotification['type'], string> = {
  expiry_reminder: '过期提醒',
  lazy_tracking: '快过期',
  maintenance_reminder: '保养提醒',
  system: '系统',
}

const OPEN_STATUS_ORDER: Partial<Record<AppNotification['status'], number>> = {
  sent: 0,
  delivered: 1,
  read: 2,
}

function mergeNotificationRows(
  freshRows: AppNotification[],
  previousRows: AppNotification[],
): AppNotification[] {
  const previousById = new Map(previousRows.map((row) => [row.id, row]))
  return freshRows.map((fresh) => {
    const previous = previousById.get(fresh.id)
    if (!previous || !isOpenNotification(fresh)) return fresh
    const freshOrder = OPEN_STATUS_ORDER[fresh.status] ?? -1
    const previousOrder = OPEN_STATUS_ORDER[previous.status] ?? 99
    if (previousOrder <= freshOrder) return fresh
    return {
      ...fresh,
      status: previous.status,
      response: previous.response,
      read_at: previous.read_at,
      responded_at: previous.responded_at,
    }
  })
}

export function NotificationsBell() {
  const animateRows = useAnimatedList<HTMLUListElement>()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<AppNotification[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actingId, setActingId] = useState<string | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const openRef = useRef(false)
  const readPendingRef = useRef(new Set<string>())
  const readSyncedRef = useRef(new Set<string>())
  const loadVersionRef = useRef(0)

  const closePanel = useCallback(() => {
    openRef.current = false
    setOpen(false)
  }, [])

  const load = useCallback(async (showLoading = true): Promise<AppNotification[]> => {
    const version = ++loadVersionRef.current
    if (showLoading) {
      setLoading(true)
      setError(null)
    }
    try {
      const stored = getStoredHouseholdId()
      let householdId = stored
      if (!householdId) {
        const list = await listHouseholds()
        householdId = list[0]?.id ?? null
      }
      if (!householdId) {
        if (version === loadVersionRef.current) setItems([])
        return []
      }
      const rows = await listNotifications(householdId, 20)
      // A household switch starts a newer load; never let the old household's
      // slower response overwrite it or mark the wrong rows read.
      if (version !== loadVersionRef.current) return []
      setItems((prev) => mergeNotificationRows(rows, prev))
      return rows
    } catch (err) {
      if (version === loadVersionRef.current) {
        setError(err instanceof Error ? err.message : '加载通知失败')
      }
      return []
    } finally {
      if (version === loadVersionRef.current) setLoading(false)
    }
  }, [])

  const markVisibleRead = useCallback(async (rows: AppNotification[]) => {
    const ids = rows
      .filter(isUnreadNotification)
      .map((n) => n.id)
      .filter((id) => !readPendingRef.current.has(id) && !readSyncedRef.current.has(id))
    if (!ids.length) return
    ids.forEach((id) => readPendingRef.current.add(id))
    try {
      const updated = await markNotificationsRead(ids)
      ids.forEach((id) => readSyncedRef.current.add(id))
      const byId = new Map(updated.map((n) => [n.id, n]))
      setItems((prev) => prev.map((n) => {
        const fresh = byId.get(n.id)
        return fresh ? mergeNotificationRows([fresh], [n])[0] : n
      }))
      // Let the dashboard refresh its server-side unread count in this tab.
      window.dispatchEvent(new Event('imsf:notifications-seen'))
    } catch {
      setError('已读状态同步失败，请稍后重试')
    } finally {
      ids.forEach((id) => readPendingRef.current.delete(id))
    }
  }, [])

  // Load once before the first open so the badge reflects server unread
  // state instead of staying empty until the user already opened the panel.
  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void load(false)
    })
    return () => {
      active = false
    }
  }, [load])

  useEffect(() => {
    const onHouseholdChanged = () => {
      setItems([])
      setError(null)
      void load(false)
    }
    window.addEventListener(HOUSEHOLD_CHANGED_EVENT, onHouseholdChanged)
    return () => window.removeEventListener(HOUSEHOLD_CHANGED_EVENT, onHouseholdChanged)
  }, [load])

  const toggle = () => {
    if (!open) {
      openRef.current = true
      setOpen(true)
      void markVisibleRead(items)
      void load().then((rows) => {
        if (openRef.current) void markVisibleRead(rows)
      })
    } else {
      closePanel()
    }
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePanel()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, closePanel])

  const unread = items.filter(isUnreadNotification).length

  const respond = async (n: AppNotification, response: 'used_up' | 'extended') => {
    setActingId(n.id)
    try {
      const updated = await respondNotification(n.id, response, 3)
      setItems((prev) => prev.map((x) => (x.id === n.id ? updated : x)))
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败')
    } finally {
      setActingId(null)
    }
  }

  return (
    <div className="notif-bell" ref={panelRef}>
      <button
        type="button"
        className="notif-bell-btn"
        aria-label={unread > 0 ? `通知（${unread} 条未读）` : '通知'}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={toggle}
      >
        <svg className="notif-bell-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M13.7 21a2 2 0 0 1-3.4 0"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {unread > 0 && (
          <span className="notif-bell-badge" aria-hidden="true">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      <OverlayPresence>{open && (
        <>
          <button
            type="button"
            className="notif-backdrop"
            aria-label="关闭通知"
            onClick={closePanel}
          />
          <OverlayMotion className="notif-panel" role="dialog" aria-label="通知">
            <div className="notif-panel-head">
              <h2>通知</h2>
            </div>
            {loading && !items.length && <LoadingSkeleton label="加载中…" />}
            {error && <p className="notif-error">{error}</p>}
            {!loading && !error && items.length === 0 && (
              <p className="notif-empty">暂无通知</p>
            )}
            <ul ref={animateRows} className="notif-list">
              {items.map((n) => {
                const canRespond = n.type === 'lazy_tracking' && isOpenNotification(n)
                const responded = n.status === 'responded'
                return (
                  <li key={n.id} className="notif-item">
                    <div className="notif-item-top">
                      <span className="notif-type">{TYPE_LABELS[n.type]}</span>
                      <span className="notif-time">
                        {formatRelativeDate(n.sent_at ?? n.created_at)}
                      </span>
                    </div>
                    <p className="notif-text">{notificationText(n)}</p>
                    {responded && (
                      <p className="notif-responded">
                        已回复：{n.response === 'used_up' ? '已用完' : '再放三天'}
                      </p>
                    )}
                    {canRespond && (
                      <div className="notif-actions">
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={actingId === n.id}
                          aria-busy={actingId === n.id}
                          onClick={() => void respond(n, 'used_up')}
                        >
                          已用完
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={actingId === n.id}
                          aria-busy={actingId === n.id}
                          onClick={() => void respond(n, 'extended')}
                        >
                          再放三天
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </OverlayMotion>
        </>
      )}</OverlayPresence>
    </div>
  )
}
