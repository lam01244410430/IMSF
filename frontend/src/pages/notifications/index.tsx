/**
 * 通知 — in-app notification channel thật của Mini Program.
 *
 * Backend expose list + batch mark-read + respond Lazy Tracking. Khi page
 * hiển thị, các row sent/delivered đang tải được mark-read trên server để
 * đồng bộ giữa thiết bị; read vẫn open/actionable.
 * Mọi lazy_tracking còn open có hai one-tap action 已用完 / 再放三天. Respond
 * thành công invalidate fridge vì backend đồng thời consume/extend inventory
 * trong cùng transaction.
 */
import { Text, View } from '@tarojs/components'
import Taro, { useDidShow, usePullDownRefresh } from '@tarojs/taro'
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import EmptyState from '../../components/EmptyState/EmptyState'
import OfflineBanner from '../../components/OfflineBanner/OfflineBanner'
import PageHeader from '../../components/PageHeader/PageHeader'
import { goBack, goLogin } from '../../config/routes'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { ApiError } from '../../services/errors'
import {
  canRespondNotification,
  isOpenNotification,
  isUnreadNotification,
  listNotifications,
  markNotificationsRead,
  notificationStatusText,
  notificationText,
  NOTIFICATION_TYPE_LABELS,
  respondNotification,
  type AppNotification,
  type NotificationResponse,
} from '../../services/notifications'
import { useSessionStore } from '../../store/session'
import { useUiStore } from '../../store/ui'
import Button from '../../ui/primitives/Button'
import Icon from '../../ui/primitives/Icon'
import Skeleton from '../../ui/primitives/Skeleton'
import { showToast } from '../../ui/primitives/Toast'
import { tokens } from '../../ui/tokens'
import { formatRelativeDate } from '../../utils/format'

const PAGE_SIZE = 20

function isAlreadyConsumedConflict(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 409) return false
  const detail = (error.data as { detail?: unknown } | undefined)?.detail
  return detail === 'Linked inventory item is already consumed'
}

function actionErrorText(error: unknown, response: NotificationResponse): string {
  if (error instanceof ApiError) {
    if (isAlreadyConsumedConflict(error) && response === 'extended') {
      return '食材已用完，不能再延期'
    }
    if (error.status === 409) return '这条提醒已处理，列表已刷新'
    return error.messageZh
  }
  return '操作失败，请稍后重试'
}

function replaceNotification(
  old: InfiniteData<AppNotification[], number> | undefined,
  updated: AppNotification,
): InfiniteData<AppNotification[], number> | undefined {
  if (!old) return old
  return {
    ...old,
    pages: old.pages.map((page) =>
      page.map((entry) => {
        if (entry.id !== updated.id) return entry
        // A mark-read response can be older than a just-completed respond
        // action in another request; never resurrect a terminal row as open.
        return entry.status === 'responded' && isOpenNotification(updated) ? entry : updated
      }),
    ),
  }
}

function SectionCard({ children }: { children: ReactNode }) {
  return (
    <View
      style={{
        backgroundColor: tokens.color.surface,
        borderRadius: tokens.shape.base,
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      {children}
    </View>
  )
}

function statusColors(notification: AppNotification): { backgroundColor: string; color: string } {
  if (notification.status === 'responded') {
    return { backgroundColor: tokens.color.successContainer, color: tokens.color.onSuccessContainer }
  }
  if (notification.status === 'failed') {
    return { backgroundColor: tokens.color.errorContainer, color: tokens.color.error }
  }
  if (notification.status === 'read') {
    return { backgroundColor: tokens.color.surfaceVariant, color: tokens.color.onSurfaceVariant }
  }
  return { backgroundColor: tokens.color.accentContainer, color: tokens.color.onAccentContainer }
}

function typeIcon(notification: AppNotification): 'warning' | 'clock' | 'info' {
  if (notification.type === 'maintenance_reminder') return 'clock'
  if (notification.type === 'system') return 'info'
  return 'warning'
}

interface NotificationCardProps {
  notification: AppNotification
  disabled: boolean
  pendingResponse: NotificationResponse | null
  onRespond: (notification: AppNotification, response: NotificationResponse) => void
}

function NotificationCard({ notification, disabled, pendingResponse, onRespond }: NotificationCardProps) {
  const chip = statusColors(notification)
  const actionable = canRespondNotification(notification)
  const unread = isUnreadNotification(notification)
  return (
    <View
      style={{
        backgroundColor: tokens.color.surface,
        borderRadius: tokens.shape.card,
        borderWidth: 1,
        borderStyle: 'solid',
        borderColor: unread ? tokens.color.accentContainer : tokens.color.divider,
        padding: 14,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name={typeIcon(notification)} size={20} color={unread ? tokens.color.warning : tokens.color.onSurfaceVariant} />
        <Text style={{ flex: 1, fontSize: 14, fontWeight: 600, color: tokens.color.onSurface }}>
          {NOTIFICATION_TYPE_LABELS[notification.type]}
        </Text>
        <View
          style={{
            backgroundColor: chip.backgroundColor,
            borderRadius: tokens.shape.chip,
            paddingTop: 4,
            paddingBottom: 4,
            paddingLeft: 8,
            paddingRight: 8,
          }}
        >
          <Text style={{ fontSize: 12, color: chip.color }}>{notificationStatusText(notification)}</Text>
        </View>
      </View>

      <Text style={{ fontSize: 15, lineHeight: '22px', color: tokens.color.onSurface }}>{notificationText(notification)}</Text>
      <Text style={{ fontSize: 12, color: tokens.color.onSurfaceVariant }}>
        {formatRelativeDate(notification.sent_at ?? notification.created_at)}
      </Text>

      {actionable ? (
        <View style={{ display: 'flex', flexDirection: 'row', gap: 8 }}>
          <Button
            variant='outline'
            size='small'
            disabled={disabled}
            loading={pendingResponse === 'used_up'}
            onClick={() => onRespond(notification, 'used_up')}
          >
            已用完
          </Button>
          <Button
            variant='primary'
            size='small'
            disabled={disabled}
            loading={pendingResponse === 'extended'}
            onClick={() => onRespond(notification, 'extended')}
          >
            再放三天
          </Button>
        </View>
      ) : null}
    </View>
  )
}

export default function Notifications() {
  const isDesktop = useIsDesktop()
  const isLoggedIn = useSessionStore((s) => s.isLoggedIn)
  const householdId = useSessionStore((s) => s.currentHouseholdId)
  const isOnline = useUiStore((s) => s.isOnline)
  const queryClient = useQueryClient()

  const query = useInfiniteQuery({
    queryKey: ['notifications', householdId],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => listNotifications(householdId as string, { limit: PAGE_SIZE, offset: pageParam }),
    getNextPageParam: (lastPage, allPages) => {
      if (lastPage.length < PAGE_SIZE) return undefined
      return allPages.reduce((sum, page) => sum + page.length, 0)
    },
    enabled: Boolean(householdId),
  })

  const items = useMemo(() => query.data?.pages.flatMap((page) => page) ?? [], [query.data])
  const readSyncing = useRef(new Set<string>())

  useEffect(() => {
    if (!householdId || !isOnline) return
    const ids = items
      .filter(isUnreadNotification)
      .map((notification) => notification.id)
      .filter((id) => !readSyncing.current.has(id))
    if (!ids.length) return
    ids.forEach((id) => readSyncing.current.add(id))
    void markNotificationsRead(ids)
      .then((updatedRows) => {
        queryClient.setQueryData<InfiniteData<AppNotification[], number>>(
          ['notifications', householdId],
          (old) => {
            let next = old
            for (const updated of updatedRows) {
              next = replaceNotification(next, updated)
            }
            return next
          },
        )
      })
      .catch(() => {
        showToast('已读状态同步失败，请稍后重试', 'error')
      })
      .finally(() => {
        ids.forEach((id) => readSyncing.current.delete(id))
      })
  }, [householdId, isOnline, items, queryClient])

  const [showSkeleton, setShowSkeleton] = useState(false)
  useEffect(() => {
    if (!query.isLoading) {
      setShowSkeleton(false)
      return
    }
    const timer = setTimeout(() => setShowSkeleton(true), 300)
    return () => clearTimeout(timer)
  }, [query.isLoading])

  useDidShow(() => {
    if (householdId) void query.refetch()
  })

  usePullDownRefresh(async () => {
    if (householdId) await query.refetch()
    Taro.stopPullDownRefresh()
  })

  const respondMutation = useMutation({
    mutationFn: (input: { notification: AppNotification; response: NotificationResponse }) =>
      respondNotification(input.notification.id, input.response, 3),
    onSuccess: (updated, input) => {
      queryClient.setQueryData<InfiniteData<AppNotification[], number>>(
        ['notifications', householdId],
        (old) => replaceNotification(old, updated),
      )
      // Respond transaction cũng consume/extend inventory item liên kết.
      void queryClient.invalidateQueries({ queryKey: ['fridge', householdId] })
      showToast(input.response === 'used_up' ? '已标记为用完' : '已延长 3 天', 'success')
    },
    onError: (error, input) => {
      if (error instanceof ApiError && error.status === 409) {
        // Member/thiết bị khác có thể đã respond, hoặc item đã consumed khiến
        // extended không còn hợp lệ; refetch cả notifications và fridge để UI
        // theo trạng thái server mới nhất.
        void queryClient.invalidateQueries({ queryKey: ['notifications', householdId] })
        void queryClient.invalidateQueries({ queryKey: ['fridge', householdId] })
      }
      showToast(actionErrorText(error, input.response), 'error')
    },
  })

  const isAuthorizationError =
    query.error instanceof ApiError && (query.error.status === 401 || query.error.status === 403)
  const hasVisibleCachedData = query.data !== undefined && !isAuthorizationError
  const visibleItems = hasVisibleCachedData ? items : []
  const actionsDisabled = !isOnline || respondMutation.isPending

  function handleRespond(notification: AppNotification, response: NotificationResponse) {
    if (respondMutation.isPending) return
    respondMutation.mutate({ notification, response })
  }

  return (
    <View style={{ paddingBottom: isDesktop ? 16 : 24 }}>
      <PageHeader title='通知' subtitle='过期与保养提醒都会在这里处理' showBack onBack={() => void goBack()} />
      <OfflineBanner />
      <View style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {!isLoggedIn ? (
          <SectionCard>
            <Text style={{ fontSize: 14, color: tokens.color.onSurface }}>请先登录</Text>
            <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>登录后即可查看家庭提醒</Text>
            <Button variant='primary' onClick={() => void goLogin()}>
              去登录
            </Button>
          </SectionCard>
        ) : !householdId ? (
          <SectionCard>
            <Text style={{ fontSize: 14, color: tokens.color.onSurface }}>当前账号还没有家庭账本</Text>
            <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>
              提醒按家庭账本共享；加入或创建家庭账本后即可查看。
            </Text>
          </SectionCard>
        ) : query.isLoading && showSkeleton ? (
          <Skeleton rows={5} />
        ) : query.isError && !hasVisibleCachedData ? (
          <SectionCard>
            <Text style={{ fontSize: 14, color: tokens.color.onSurfaceVariant, textAlign: 'center' }}>
              加载通知失败，请检查网络后重试
            </Text>
            <Button variant='outline' onClick={() => void query.refetch()}>
              重试
            </Button>
          </SectionCard>
        ) : (
          <>
            {query.isError ? (
              <View
                style={{
                  backgroundColor: tokens.color.errorContainer,
                  borderRadius: tokens.shape.card,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <Icon name='error' size={20} color={tokens.color.error} />
                <Text style={{ fontSize: 14, color: tokens.color.error }}>刷新失败，当前显示的是上次加载的数据</Text>
              </View>
            ) : null}

            {visibleItems.length === 0 ? (
              <EmptyState
                icon='warning'
                title='暂时没有通知'
                body='食材快过期或设备到保养周期时，会在这里提醒你。'
              />
            ) : (
              <>
                {visibleItems.map((notification) => {
                  const pendingResponse =
                    respondMutation.isPending && respondMutation.variables?.notification.id === notification.id
                      ? respondMutation.variables.response
                      : null
                  return (
                    <NotificationCard
                      key={notification.id}
                      notification={notification}
                      disabled={actionsDisabled}
                      pendingResponse={pendingResponse}
                      onRespond={handleRespond}
                    />
                  )
                })}
                {query.hasNextPage ? (
                  <Button
                    variant='outline'
                    loading={query.isFetchingNextPage}
                    disabled={query.isFetchingNextPage}
                    onClick={() => void query.fetchNextPage()}
                  >
                    加载更多
                  </Button>
                ) : null}
              </>
            )}
          </>
        )}
      </View>
    </View>
  )
}
