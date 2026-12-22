/**
 * 设备保养 — parity with the existing web maintenance flow: household
 * equipment list, per-equipment history, and one maintenance-log form.
 * Positive cost creates a ledger transaction server-side; zero cost is a
 * valid maintenance cost but intentionally has no ledger row.
 */
import { useEffect, useMemo, useState } from 'react'
import { Picker as TaroPicker, Text, View } from '@tarojs/components'
import Taro, { usePullDownRefresh } from '@tarojs/taro'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import PageHeader from '../../components/PageHeader/PageHeader'
import OfflineBanner from '../../components/OfflineBanner/OfflineBanner'
import EmptyState from '../../components/EmptyState/EmptyState'
import Button from '../../ui/primitives/Button'
import Icon from '../../ui/primitives/Icon'
import SelectPicker from '../../ui/primitives/Picker'
import Skeleton from '../../ui/primitives/Skeleton'
import TextField from '../../ui/primitives/TextField'
import { showToast } from '../../ui/primitives/Toast'
import { tokens } from '../../ui/tokens'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { goBack, goLogin } from '../../config/routes'
import { ApiError } from '../../services/errors'
import { listHouseholds } from '../../services/households'
import {
  equipmentDisplayName,
  getMaintenanceHistory,
  listEquipments,
  logMaintenance,
  MAINTENANCE_TYPE_LABELS,
  MAINTENANCE_TYPES,
  validateMaintenanceCostText,
  type Equipment,
  type MaintenanceType,
} from '../../services/maintenance'
import { CURRENCY_LABELS, TRANSACTION_CURRENCIES } from '../../services/transactions'
import { useSessionStore } from '../../store/session'
import {
  CURRENCY_SYMBOL,
  dateToOccurredAt,
  formatAmount,
  normalizeAmountInput,
  occurredAtToDate,
  resolveCurrency,
  todayDate,
  type Currency,
} from '../../utils/format'

const HISTORY_PAGE_SIZE = 20

function maintenanceSummary(eq: Equipment): string {
  if (!eq.next_maintenance_date) return '未设置保养周期'
  if (eq.days_until_maintenance !== null && eq.days_until_maintenance < 0) {
    return `保养已过期 ${-eq.days_until_maintenance} 天`
  }
  return `下次保养 ${eq.next_maintenance_date.slice(0, 10)}`
}

function SelectRow({
  label,
  value,
  error,
  onClick,
}: {
  label: string
  value: string
  error?: string
  onClick: () => void
}) {
  return (
    <View style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <Text style={{ fontSize: 14, color: tokens.color.onSurfaceVariant }}>{label}</Text>
      <View
        style={{
          minHeight: tokens.size.textFieldHeight,
          borderWidth: 1,
          borderStyle: 'solid',
          borderColor: error ? tokens.color.error : tokens.color.outline,
          borderRadius: tokens.shape.textField,
          paddingLeft: 16,
          paddingRight: 16,
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: tokens.color.surface,
        }}
        onClick={onClick}
      >
        <Text style={{ fontSize: 16, color: tokens.color.onSurface }}>{value}</Text>
        <Icon name='chevron-down' size={16} color={tokens.color.onSurfaceVariant} />
      </View>
      {error ? <Text style={{ fontSize: 12, color: tokens.color.error }}>{error}</Text> : null}
    </View>
  )
}

export default function Maintenance() {
  const isDesktop = useIsDesktop()
  const isLoggedIn = useSessionStore((s) => s.isLoggedIn)
  const householdId = useSessionStore((s) => s.currentHouseholdId)
  const queryClient = useQueryClient()

  const householdsQuery = useQuery({
    queryKey: ['households'],
    queryFn: () => listHouseholds(),
    enabled: isLoggedIn,
  })
  const currentHousehold = householdsQuery.data?.find((h) => h.id === householdId)
  const defaultCurrency = resolveCurrency(currentHousehold?.default_currency)
  const timezone = currentHousehold?.timezone ?? 'Asia/Shanghai'

  const equipmentsQuery = useQuery({
    queryKey: ['equipments', householdId],
    queryFn: () => listEquipments(householdId as string),
    enabled: Boolean(householdId),
  })
  const equipments = useMemo(() => equipmentsQuery.data ?? [], [equipmentsQuery.data])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  useEffect(() => {
    if (!selectedId && equipments.length > 0) setSelectedId(equipments[0].id)
    if (selectedId && equipments.length > 0 && !equipments.some((eq) => eq.id === selectedId)) {
      setSelectedId(equipments[0].id)
    }
  }, [equipments, selectedId])
  const selected = equipments.find((eq) => eq.id === selectedId) ?? null

  const historyQuery = useInfiniteQuery({
    queryKey: ['maintenance-history', selectedId],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      getMaintenanceHistory(selectedId as string, { limit: HISTORY_PAGE_SIZE, offset: pageParam }),
    getNextPageParam: (lastPage, _pages, lastPageParam) =>
      lastPage.length === HISTORY_PAGE_SIZE ? lastPageParam + HISTORY_PAGE_SIZE : undefined,
    enabled: Boolean(selectedId),
  })
  const history = historyQuery.data?.pages.flatMap((page) => page) ?? []

  const [date, setDate] = useState(todayDate(timezone))
  const [maintenanceType, setMaintenanceType] = useState<MaintenanceType>('cleaning')
  const [note, setNote] = useState('')
  const [costText, setCostText] = useState('')
  const [currency, setCurrency] = useState<Currency>(defaultCurrency)
  const [currencyTouched, setCurrencyTouched] = useState(false)
  const [dateError, setDateError] = useState<string | undefined>()
  const [costError, setCostError] = useState<string | undefined>()
  const [typePickerVisible, setTypePickerVisible] = useState(false)
  const [currencyPickerVisible, setCurrencyPickerVisible] = useState(false)

  useEffect(() => {
    if (!currencyTouched) setCurrency(defaultCurrency)
  }, [defaultCurrency, currencyTouched])

  useEffect(() => {
    setDate((current) => current || todayDate(timezone))
  }, [timezone])

  const logMutation = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error('missing selected equipment')
      const trimmedCost = costText.trim()
      const cost = trimmedCost ? Number(normalizeAmountInput(trimmedCost)) : null
      return logMaintenance(selected.id, {
        performed_at: dateToOccurredAt(date, timezone),
        maintenance_type: maintenanceType,
        note: note.trim() || null,
        cost,
        currency: cost !== null ? currency : null,
      })
    },
    onSuccess: (result) => {
      queryClient.setQueryData<Equipment[]>(['equipments', householdId], (old) =>
        (old ?? []).map((eq) => (eq.id === result.equipment.id ? result.equipment : eq)),
      )
      void queryClient.invalidateQueries({ queryKey: ['maintenance-history', result.equipment.id] })
      void queryClient.invalidateQueries({ queryKey: ['transactions', householdId] })
      void queryClient.invalidateQueries({ queryKey: ['spending-summary', householdId] })
      showToast(result.transaction ? '已记录，并已记账' : '已记录', 'success')
      setNote('')
      setCostText('')
      setCostError(undefined)
      setDateError(undefined)
    },
    onError: (error: unknown) => {
      showToast(error instanceof ApiError ? error.messageZh : '记录失败，请稍后重试', 'error')
    },
  })

  function submit() {
    const nextDateError = date ? undefined : '请选择保养日期'
    const nextCostError = validateMaintenanceCostText(costText) ?? undefined
    setDateError(nextDateError)
    setCostError(nextCostError)
    if (nextDateError || nextCostError || !selected || logMutation.isPending) return
    logMutation.mutate()
  }

  const [showSkeleton, setShowSkeleton] = useState(false)
  useEffect(() => {
    if (!equipmentsQuery.isLoading) {
      setShowSkeleton(false)
      return
    }
    const timer = setTimeout(() => setShowSkeleton(true), 300)
    return () => clearTimeout(timer)
  }, [equipmentsQuery.isLoading])

  usePullDownRefresh(async () => {
    await Promise.all([
      householdId ? equipmentsQuery.refetch() : Promise.resolve(),
      selectedId ? historyQuery.refetch() : Promise.resolve(),
    ])
    Taro.stopPullDownRefresh()
  })

  const typeOptions = useMemo(
    () => MAINTENANCE_TYPES.map((type) => ({ label: MAINTENANCE_TYPE_LABELS[type], value: type })),
    [],
  )
  const currencyOptions = useMemo(
    () =>
      TRANSACTION_CURRENCIES.map((item) => ({
        label: `${CURRENCY_LABELS[item]} ${CURRENCY_SYMBOL[item]}`,
        value: item,
      })),
    [],
  )

  const isAuthorizationError =
    equipmentsQuery.error instanceof ApiError &&
    (equipmentsQuery.error.status === 401 || equipmentsQuery.error.status === 403)

  return (
    <View style={{ paddingBottom: isDesktop ? 16 : 32 }}>
      <PageHeader title='设备保养' subtitle='按设备记录清洁、滤芯、维修与检查' showBack onBack={() => void goBack()} />
      <OfflineBanner />
      <View style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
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
            <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>登录后即可查看设备保养</Text>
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
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 14, color: tokens.color.onSurface }}>当前账号还没有家庭账本</Text>
            <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>
              设备保养按家庭账本共享；加入或创建家庭账本后即可查看。
            </Text>
          </View>
        ) : equipmentsQuery.isLoading && showSkeleton ? (
          <Skeleton rows={5} />
        ) : equipmentsQuery.isError && equipments.length === 0 ? (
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
            <Text style={{ fontSize: 14, color: tokens.color.error }}>
              {isAuthorizationError ? '请先登录后再查看设备保养' : '设备列表加载失败'}
            </Text>
            <Button variant='outline' onClick={() => void equipmentsQuery.refetch()}>
              重试
            </Button>
          </View>
        ) : equipments.length === 0 ? (
          <EmptyState icon='clock' title='暂无设备' body='家庭设备会显示在这里，保养记录按设备保存。' />
        ) : (
          <>
            <View style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Text style={{ fontSize: 18, fontWeight: 600, color: tokens.color.onSurface }}>设备</Text>
              {equipments.map((eq) => {
                const active = eq.id === selectedId
                return (
                  <View
                    key={eq.id}
                    style={{
                      minHeight: 64,
                      backgroundColor: active ? tokens.color.accentContainer : tokens.color.surface,
                      borderRadius: tokens.shape.base,
                      borderWidth: 1,
                      borderStyle: 'solid',
                      borderColor: active ? tokens.color.accent : tokens.color.divider,
                      padding: 12,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'center',
                      gap: 4,
                    }}
                    onClick={() => setSelectedId(eq.id)}
                  >
                    <Text style={{ fontSize: 16, fontWeight: 600, color: tokens.color.onSurface }}>
                      {equipmentDisplayName(eq)}
                    </Text>
                    <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>
                      {eq.type} · {maintenanceSummary(eq)}
                    </Text>
                  </View>
                )
              })}
            </View>

            {selected ? (
              <>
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
                  <Text style={{ fontSize: 18, fontWeight: 600, color: tokens.color.onSurface }}>
                    {equipmentDisplayName(selected)} — 保养记录
                  </Text>
                  <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>
                    上次保养：{selected.last_maintained_at ? occurredAtToDate(selected.last_maintained_at, timezone) : '暂无记录'}
                    {selected.maintenance_interval_days ? ` · 周期 ${selected.maintenance_interval_days} 天` : ''}
                  </Text>
                  {historyQuery.isLoading ? <Skeleton rows={3} /> : null}
                  {historyQuery.isError ? (
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={{ fontSize: 13, color: tokens.color.error }}>保养记录加载失败</Text>
                      <Button variant='outline' size='small' onClick={() => void historyQuery.refetch()}>
                        重试
                      </Button>
                    </View>
                  ) : null}
                  {!historyQuery.isLoading && !historyQuery.isError && history.length === 0 ? (
                    <Text style={{ fontSize: 14, color: tokens.color.onSurfaceVariant }}>暂无保养记录</Text>
                  ) : null}
                  {history.map((log) => (
                    <View
                      key={log.id}
                      style={{
                        borderTopWidth: 1,
                        borderTopStyle: 'solid',
                        borderTopColor: tokens.color.divider,
                        paddingTop: 10,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <Text style={{ fontSize: 14, fontWeight: 500, color: tokens.color.onSurface }}>
                        {log.performed_at ? occurredAtToDate(log.performed_at, timezone) : '—'} · {MAINTENANCE_TYPE_LABELS[log.maintenance_type]}
                      </Text>
                      <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>
                        {log.cost !== null ? formatAmount(log.cost, resolveCurrency(log.currency)) : '无费用'}
                        {log.transaction_id ? ' · 已记账' : ''}
                      </Text>
                      {log.note ? (
                        <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>{log.note}</Text>
                      ) : null}
                    </View>
                  ))}
                  {historyQuery.hasNextPage ? (
                    <Button
                      variant='outline'
                      block
                      loading={historyQuery.isFetchingNextPage}
                      onClick={() => void historyQuery.fetchNextPage()}
                    >
                      加载更多
                    </Button>
                  ) : null}
                </View>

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
                  <Text style={{ fontSize: 18, fontWeight: 600, color: tokens.color.onSurface }}>新增保养记录</Text>
                  <View style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <Text style={{ fontSize: 14, color: tokens.color.onSurfaceVariant }}>保养日期</Text>
                    <TaroPicker mode='date' value={date} onChange={(e) => setDate(String(e.detail.value))}>
                      <View
                        style={{
                          minHeight: tokens.size.textFieldHeight,
                          borderWidth: 1,
                          borderStyle: 'solid',
                          borderColor: dateError ? tokens.color.error : tokens.color.outline,
                          borderRadius: tokens.shape.textField,
                          paddingLeft: 16,
                          paddingRight: 16,
                          display: 'flex',
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          backgroundColor: tokens.color.surface,
                        }}
                      >
                        <Text style={{ fontSize: 16, color: tokens.color.onSurface }}>{date || '请选择日期'}</Text>
                        <Icon name='chevron-down' size={16} color={tokens.color.onSurfaceVariant} />
                      </View>
                    </TaroPicker>
                    {dateError ? <Text style={{ fontSize: 12, color: tokens.color.error }}>{dateError}</Text> : null}
                  </View>
                  <SelectRow
                    label='保养类型'
                    value={MAINTENANCE_TYPE_LABELS[maintenanceType]}
                    onClick={() => setTypePickerVisible(true)}
                  />
                  <TextField label='备注' value={note} onChange={setNote} placeholder='可选' maxLength={100} />
                  <TextField
                    label='费用'
                    value={costText}
                    onChange={(value) => {
                      setCostText(value)
                      if (costError) setCostError(undefined)
                    }}
                    type='number'
                    inputMode='decimal'
                    placeholder='可选'
                    error={costError}
                  />
                  {costText.trim() ? (
                    <SelectRow
                      label='货币'
                      value={`${CURRENCY_LABELS[currency]} ${CURRENCY_SYMBOL[currency]}`}
                      onClick={() => setCurrencyPickerVisible(true)}
                    />
                  ) : null}
                  <Button variant='primary' block loading={logMutation.isPending} onClick={submit}>
                    保存保养记录
                  </Button>
                </View>
              </>
            ) : null}
          </>
        )}
      </View>
      <SelectPicker
        visible={typePickerVisible}
        title='选择保养类型'
        options={typeOptions}
        value={maintenanceType}
        onConfirm={(value) => {
          setMaintenanceType(value as MaintenanceType)
          setTypePickerVisible(false)
        }}
        onCancel={() => setTypePickerVisible(false)}
      />
      <SelectPicker
        visible={currencyPickerVisible}
        title='选择货币'
        options={currencyOptions}
        value={currency}
        onConfirm={(value) => {
          setCurrency(value as Currency)
          setCurrencyTouched(true)
          setCurrencyPickerVisible(false)
        }}
        onCancel={() => setCurrencyPickerVisible(false)}
      />
    </View>
  )
}
