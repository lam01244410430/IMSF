/**
 * 冰箱 — inventory thật từ Phase 2 API. Backend đã sắp xếp theo
 * auto_expiry_date ASC NULLS LAST; page giữ nguyên thứ tự đó.
 * Lazy Tracking 1-tap: 已用完 (consume) / 再放三天 (extend {days:3}),
 * không confirmation vì đây là hai câu trả lời được thiết kế cho reminder.
 */
import { Text, View } from '@tarojs/components'
import Taro, { useDidShow, usePullDownRefresh } from '@tarojs/taro'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import PageHeader from '../../components/PageHeader/PageHeader'
import OfflineBanner from '../../components/OfflineBanner/OfflineBanner'
import EmptyState from '../../components/EmptyState/EmptyState'
import TabBarHost from '../../components/TabBarHost'
import Button from '../../ui/primitives/Button'
import Icon, { type IconName } from '../../ui/primitives/Icon'
import Skeleton from '../../ui/primitives/Skeleton'
import { showToast } from '../../ui/primitives/Toast'
import { tokens } from '../../ui/tokens'
import { useTabBarSelected } from '../../hooks/useTabBarSelected'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { goLogin, goUpload } from '../../config/routes'
import { ApiError } from '../../services/errors'
import {
  consumeFridgeItem,
  expiryLabel,
  expiryTone,
  extendFridgeItem,
  fridgeDisplayName,
  listFridge,
  sortFridgeItems,
  storageZoneLabel,
  type ExpiryTone,
  type FridgeItem,
} from '../../services/fridge'
import { useSessionStore } from '../../store/session'
import { useUiStore } from '../../store/ui'
import { formatAmount, resolveCurrency, round2 } from '../../utils/format'

const TONE_STYLE: Record<ExpiryTone, { bg: string; text: string; icon: IconName }> = {
  expired: { bg: tokens.color.errorContainer, text: tokens.color.error, icon: 'error' },
  urgent: { bg: tokens.color.warningContainer, text: tokens.color.warning, icon: 'warning' },
  fresh: { bg: tokens.color.successContainer, text: tokens.color.onSuccessContainer, icon: 'check' },
  unknown: { bg: tokens.color.surfaceVariant, text: tokens.color.onSurfaceVariant, icon: 'clock' },
}

const GROUP_ORDER: readonly ExpiryTone[] = ['expired', 'urgent', 'fresh', 'unknown']
const GROUP_LABELS: Record<ExpiryTone, string> = {
  expired: '已过期',
  urgent: '快过期（3 天内）',
  fresh: '新鲜',
  unknown: '无保质期',
}

function quantityText(quantity: number): string {
  return String(round2(quantity))
}

function itemMeta(item: FridgeItem): string {
  const parts = [
    `${quantityText(item.quantity)} ${item.unit}`,
    storageZoneLabel(item.storage_zone),
  ]
  if (item.price !== null) parts.push(formatAmount(item.price, resolveCurrency(item.currency)))
  if (item.auto_expiry_date) parts.push(`到期 ${item.auto_expiry_date}`)
  return parts.join(' · ')
}

interface FridgeRowProps {
  item: FridgeItem
  disabled: boolean
  busy: boolean
  onConsume: (item: FridgeItem) => void
  onExtend: (item: FridgeItem) => void
}

function FridgeRow({ item, disabled, busy, onConsume, onExtend }: FridgeRowProps) {
  const tone = TONE_STYLE[expiryTone(item)]
  return (
    <View
      style={{
        backgroundColor: tokens.color.surface,
        borderRadius: tokens.shape.card,
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      <View style={{ display: 'flex', flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: tokens.color.accentContainer,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Text style={{ fontSize: 18, fontWeight: 600, color: tokens.color.accent }}>
            {fridgeDisplayName(item).trim().charAt(0) || '食'}
          </Text>
        </View>
        <View style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Text style={{ fontSize: 16, fontWeight: 600, color: tokens.color.onSurface }}>
            {fridgeDisplayName(item)}
          </Text>
          <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>{itemMeta(item)}</Text>
        </View>
        <View
          style={{
            backgroundColor: tone.bg,
            borderRadius: tokens.shape.chip,
            paddingTop: 4,
            paddingBottom: 4,
            paddingLeft: 8,
            paddingRight: 8,
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <Icon name={tone.icon} size={14} color={tone.text} />
          <Text style={{ fontSize: 12, fontWeight: 500, color: tone.text }}>{expiryLabel(item)}</Text>
        </View>
      </View>
      <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
        <Button
          variant='outline'
          disabled={disabled || busy}
          ariaLabel={`已用完 ${fridgeDisplayName(item)}`}
          onClick={() => onConsume(item)}
        >
          已用完
        </Button>
        <Button
          variant='primary'
          disabled={disabled || busy}
          ariaLabel={`再放三天 ${fridgeDisplayName(item)}`}
          onClick={() => onExtend(item)}
        >
          再放三天
        </Button>
      </View>
    </View>
  )
}

export default function Fridge() {
  useTabBarSelected(1)
  const isDesktop = useIsDesktop()
  const isLoggedIn = useSessionStore((s) => s.isLoggedIn)
  const householdId = useSessionStore((s) => s.currentHouseholdId)
  const isOnline = useUiStore((s) => s.isOnline)
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: ['fridge', householdId],
    queryFn: () => listFridge(householdId as string, { limit: 100 }),
    enabled: Boolean(householdId),
  })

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

  const consumeMutation = useMutation({
    mutationFn: (itemId: string) => consumeFridgeItem(itemId),
    onSuccess: (updated) => {
      queryClient.setQueryData<FridgeItem[]>(['fridge', householdId], (old) =>
        (old ?? []).filter((item) => item.id !== updated.id),
      )
      showToast('已标记用完', 'success')
    },
    onError: (error: unknown) => {
      showToast(error instanceof ApiError ? error.messageZh : '操作失败，请稍后重试', 'error')
    },
  })

  const extendMutation = useMutation({
    mutationFn: (itemId: string) => extendFridgeItem(itemId, 3),
    onSuccess: (updated) => {
      queryClient.setQueryData<FridgeItem[]>(['fridge', householdId], (old) =>
        sortFridgeItems((old ?? []).map((item) => (item.id === updated.id ? updated : item))),
      )
      showToast('已延长三天', 'success')
    },
    onError: (error: unknown) => {
      showToast(error instanceof ApiError ? error.messageZh : '操作失败，请稍后重试', 'error')
    },
  })

  const items = query.data ?? []
  const isAuthorizationError =
    query.error instanceof ApiError && (query.error.status === 401 || query.error.status === 403)
  const hasVisibleCachedData = query.data !== undefined && !isAuthorizationError
  const visibleItems = hasVisibleCachedData ? items : []
  const urgentCount = visibleItems.filter((item) => item.days_left !== null && item.days_left <= 3).length
  const groupedItems = GROUP_ORDER.map((tone) => ({
    tone,
    items: visibleItems.filter((item) => expiryTone(item) === tone),
  })).filter((group) => group.items.length > 0)

  function busyFor(itemId: string): boolean {
    return (
      (consumeMutation.isPending && consumeMutation.variables === itemId) ||
      (extendMutation.isPending && extendMutation.variables === itemId)
    )
  }

  return (
    <View style={{ paddingBottom: isDesktop ? 16 : tokens.size.navHeight + 16 }}>
      <PageHeader title='冰箱' subtitle='按到期时间优先处理食材' />
      <OfflineBanner />
      <View
        style={{
          padding: 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        {!isLoggedIn ? (
          <View
            style={{
              backgroundColor: tokens.color.surface,
              borderRadius: tokens.shape.base,
              padding: 16,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 14, color: tokens.color.onSurface }}>请先登录</Text>
            <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>登录后即可查看家庭冰箱</Text>
            <Button variant='primary' onClick={() => void goLogin()}>
              去登录
            </Button>
          </View>
        ) : !householdId ? (
          <View
            style={{
              backgroundColor: tokens.color.surface,
              borderRadius: tokens.shape.base,
              padding: 16,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 14, color: tokens.color.onSurface }}>当前账号还没有家庭账本</Text>
            <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>
              食材按家庭账本共享；加入或创建家庭账本后即可查看冰箱。
            </Text>
          </View>
        ) : query.isLoading && showSkeleton ? (
          <Skeleton rows={5} />
        ) : query.isError && !hasVisibleCachedData ? (
          <View
            style={{
              backgroundColor: tokens.color.surface,
              borderRadius: tokens.shape.card,
              padding: 24,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <Text style={{ fontSize: 14, color: tokens.color.onSurfaceVariant, textAlign: 'center' }}>
              加载冰箱失败，请检查网络后重试
            </Text>
            <Button variant='outline' onClick={() => void query.refetch()}>
              重试
            </Button>
          </View>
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
                <Text style={{ fontSize: 14, color: tokens.color.error }}>
                  刷新失败，当前显示的是上次加载的数据
                </Text>
              </View>
            ) : null}
            {visibleItems.length === 0 ? (
              <EmptyState
                icon='image'
                title='冰箱还是空的'
                body='拍一张小票，确认后食材会自动入库。'
                actionLabel='去上传小票'
                onAction={() => void goUpload()}
              />
            ) : (
              <>
                {urgentCount > 0 ? (
                  <View
                    style={{
                      backgroundColor: tokens.color.warningContainer,
                      borderRadius: tokens.shape.card,
                      padding: 12,
                      display: 'flex',
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <Icon name='warning' size={20} color={tokens.color.warning} />
                    <Text style={{ fontSize: 14, color: tokens.color.warning }}>
                      有 {urgentCount} 件食材即将或已经过期
                    </Text>
                  </View>
                ) : null}
                {groupedItems.map((group) => (
                  <View key={group.tone} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <Text style={{ fontSize: 14, fontWeight: 600, color: tokens.color.onSurfaceVariant }}>
                      {GROUP_LABELS[group.tone]}（{group.items.length}）
                    </Text>
                    {group.items.map((item) => (
                      <FridgeRow
                        key={item.id}
                        item={item}
                        disabled={!isOnline}
                        busy={busyFor(item.id)}
                        onConsume={(target) => consumeMutation.mutate(target.id)}
                        onExtend={(target) => extendMutation.mutate(target.id)}
                      />
                    ))}
                  </View>
                ))}
              </>
            )}
          </>
        )}
      </View>
      <TabBarHost />
    </View>
  )
}
