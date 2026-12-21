/**
 * 购物清单 — client Mini Program cho Phase 2 shopping-list API.
 * Một nhà tối đa một open list: thêm/tick/sửa số lượng-đơn vị/xóa item,
 * complete terminal; done lists chỉ đọc. Generation từ recipe diễn ra ở
 * recipe detail, còn đây là nơi cả nhà dùng list khi đi chợ/siêu thị.
 */
import { Text, View } from '@tarojs/components'
import Taro, { useDidShow, usePullDownRefresh } from '@tarojs/taro'
import { useEffect, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import PageHeader from '../../components/PageHeader/PageHeader'
import OfflineBanner from '../../components/OfflineBanner/OfflineBanner'
import EmptyState from '../../components/EmptyState/EmptyState'
import Button from '../../ui/primitives/Button'
import Dialog from '../../ui/primitives/Dialog'
import Icon from '../../ui/primitives/Icon'
import Skeleton from '../../ui/primitives/Skeleton'
import Switch from '../../ui/primitives/Switch'
import TextField from '../../ui/primitives/TextField'
import { showToast } from '../../ui/primitives/Toast'
import { tokens } from '../../ui/tokens'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { goBack, goLogin, goRecipe } from '../../config/routes'
import { ApiError } from '../../services/errors'
import {
  addShoppingListItem,
  completeShoppingList,
  createShoppingList,
  deleteShoppingListItem,
  formatCompletedDate,
  listShoppingLists,
  parseShoppingAmountText,
  patchShoppingListItem,
  shoppingAmountErrorText,
  shoppingItemQuantityText,
  type ShoppingList,
  type ShoppingListItem,
  type ShoppingListItemPatchInput,
} from '../../services/shopping'
import { useSessionStore } from '../../store/session'
import { useUiStore } from '../../store/ui'

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.messageZh : '操作失败，请稍后重试'
}

function conflictText(error: unknown): string {
  return error instanceof ApiError && error.status === 409 ? '已有进行中的购物清单' : errorText(error)
}

function shoppingActionErrorText(error: unknown): string {
  return error instanceof ApiError && error.status === 409 ? '购物清单状态已更新，请刷新后重试' : errorText(error)
}

function replaceItem(lists: ShoppingList[] | undefined, updated: ShoppingListItem): ShoppingList[] {
  return (lists ?? []).map((list) =>
    list.id === updated.shopping_list_id
      ? { ...list, items: list.items.map((item) => (item.id === updated.id ? updated : item)) }
      : list,
  )
}

function replaceList(lists: ShoppingList[] | undefined, updated: ShoppingList): ShoppingList[] {
  return (lists ?? []).map((list) => (list.id === updated.id ? updated : list))
}

interface RowProps {
  item: ShoppingListItem
  disabled: boolean
  busy: boolean
  onToggle: (item: ShoppingListItem) => void
  onEdit: (item: ShoppingListItem) => void
  onDelete: (item: ShoppingListItem) => void
}

function ShoppingRow({ item, disabled, busy, onToggle, onEdit, onDelete }: RowProps) {
  const quantity = shoppingItemQuantityText(item)
  return (
    <View
      style={{
        backgroundColor: tokens.color.surface,
        borderRadius: tokens.shape.card,
        padding: 14,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Switch
          checked={item.checked}
          disabled={disabled || busy}
          ariaLabel={`${item.checked ? '取消勾选' : '勾选'} ${item.raw_name}`}
          onChange={() => onToggle(item)}
        />
        <View style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
          <Text
            style={{
              fontSize: 16,
              fontWeight: 600,
              color: item.checked ? tokens.color.onSurfaceVariant : tokens.color.onSurface,
              textDecoration: item.checked ? 'line-through' : 'none',
            }}
          >
            {item.raw_name}
          </Text>
          {quantity ? (
            <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>{quantity}</Text>
          ) : null}
        </View>
      </View>
      <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
        <Button size='small' variant='outline' disabled={disabled || busy} onClick={() => onEdit(item)}>
          编辑
        </Button>
        <Button size='small' variant='ghost' disabled={disabled || busy} onClick={() => onDelete(item)}>
          删除
        </Button>
      </View>
    </View>
  )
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

export default function Shopping() {
  const isDesktop = useIsDesktop()
  const isLoggedIn = useSessionStore((s) => s.isLoggedIn)
  const householdId = useSessionStore((s) => s.currentHouseholdId)
  const isOnline = useUiStore((s) => s.isOnline)
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: ['shopping-lists', householdId],
    queryFn: () => listShoppingLists(householdId as string),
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

  const [newName, setNewName] = useState('')
  const [newAmount, setNewAmount] = useState('')
  const [newUnit, setNewUnit] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [editing, setEditing] = useState<ShoppingListItem | null>(null)
  const [editAmount, setEditAmount] = useState('')
  const [editUnit, setEditUnit] = useState('')
  const [editError, setEditError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<ShoppingListItem | null>(null)
  const [completeTargetId, setCompleteTargetId] = useState<string | null>(null)

  const lists = query.data ?? []
  const openList = lists.find((list) => list.status === 'open') ?? null
  const doneLists = lists.filter((list) => list.status === 'done')
  const isAuthorizationError =
    query.error instanceof ApiError && (query.error.status === 401 || query.error.status === 403)
  const hasVisibleCachedData = query.data !== undefined && !isAuthorizationError
  const visibleOpenList = hasVisibleCachedData ? openList : null
  const visibleDoneLists = hasVisibleCachedData ? doneLists : []

  function setListsData(updater: (old: ShoppingList[] | undefined) => ShoppingList[]) {
    queryClient.setQueryData<ShoppingList[]>(['shopping-lists', householdId], updater)
  }

  function notifyActionError(error: unknown, notify: (message: string) => void) {
    if (error instanceof ApiError && error.status === 409) {
      // Complete là terminal và có thể xảy ra trên thiết bị của member khác;
      // refetch để UI chuyển sang read-only thay vì giữ action chết.
      void queryClient.invalidateQueries({ queryKey: ['shopping-lists', householdId] })
    }
    notify(shoppingActionErrorText(error))
  }

  const createMutation = useMutation({
    mutationFn: () => createShoppingList(householdId as string),
    onSuccess: (created) => {
      setListsData((old) => [created, ...(old ?? [])])
      showToast('已创建购物清单', 'success')
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        // Cache/lookup có thể stale hơn server (member khác vừa tạo list).
        // Refetch để empty state tự chữa thành open list thật thay vì để user
        // bấm tạo lặp lại và nhận 409 mãi.
        void queryClient.invalidateQueries({ queryKey: ['shopping-lists', householdId] })
      }
      showToast(conflictText(error), 'error')
    },
  })

  const addMutation = useMutation({
    mutationFn: (input: { raw_name: string; amount?: number; unit?: string }) =>
      addShoppingListItem((openList as ShoppingList).id, input),
    onSuccess: (created) => {
      setListsData((old) =>
        (old ?? []).map((list) =>
          list.id === created.shopping_list_id ? { ...list, items: [...list.items, created] } : list,
        ),
      )
      setNewName('')
      setNewAmount('')
      setNewUnit('')
      setFormError(null)
      showToast('已添加', 'success')
    },
    onError: (error) => notifyActionError(error, setFormError),
  })

  const toggleMutation = useMutation({
    mutationFn: (item: ShoppingListItem) =>
      patchShoppingListItem(item.shopping_list_id, item.id, { checked: !item.checked }),
    onSuccess: (updated) => {
      setListsData((old) => replaceItem(old, updated))
    },
    onError: (error) => notifyActionError(error, (message) => showToast(message, 'error')),
  })

  const editMutation = useMutation({
    mutationFn: (input: { item: ShoppingListItem; patch: ShoppingListItemPatchInput }) =>
      patchShoppingListItem(input.item.shopping_list_id, input.item.id, input.patch),
    onSuccess: (updated) => {
      setListsData((old) => replaceItem(old, updated))
      setEditing(null)
      setEditError(null)
      showToast('已保存', 'success')
    },
    onError: (error) => notifyActionError(error, setEditError),
  })

  const deleteMutation = useMutation({
    mutationFn: (item: ShoppingListItem) => deleteShoppingListItem(item.shopping_list_id, item.id),
    onSuccess: (_result, item) => {
      setListsData((old) =>
        (old ?? []).map((list) =>
          list.id === item.shopping_list_id
            ? { ...list, items: list.items.filter((entry) => entry.id !== item.id) }
            : list,
        ),
      )
      setDeleting(null)
      showToast('已删除', 'success')
    },
    onError: (error) => notifyActionError(error, (message) => showToast(message, 'error')),
  })

  const completeMutation = useMutation({
    mutationFn: (listId: string) => completeShoppingList(listId),
    onSuccess: (updated) => {
      setListsData((old) => replaceList(old, updated))
      setCompleteTargetId(null)
      showToast('购物清单已完成', 'success')
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        // Target đã done từ thiết bị khác: dialog confirm không còn hành động
        // hợp lệ nào, đóng luôn thay vì để user bấm lại vào ngõ cụt.
        setCompleteTargetId(null)
      }
      notifyActionError(error, (message) => showToast(message, 'error'))
    },
  })

  const anyBusy =
    createMutation.isPending ||
    addMutation.isPending ||
    toggleMutation.isPending ||
    editMutation.isPending ||
    deleteMutation.isPending ||
    completeMutation.isPending
  const actionsDisabled = !isOnline || anyBusy

  function validateAmountUnit(amountText: string, unitText: string): { amount?: number; unit?: string; error?: string } {
    const parsed = parseShoppingAmountText(amountText)
    if (parsed.error) return { error: shoppingAmountErrorText(parsed.error) }
    const unit = unitText.trim()
    if (unit.length > 20) return { error: '单位最多 20 个字符' }
    return {
      ...(parsed.amount !== null ? { amount: parsed.amount } : {}),
      ...(unit ? { unit } : {}),
    }
  }

  function handleAdd() {
    if (addMutation.isPending) return
    const rawName = newName.trim()
    if (!rawName) {
      setFormError('请输入食材名称')
      return
    }
    const validated = validateAmountUnit(newAmount, newUnit)
    if (validated.error) {
      setFormError(validated.error)
      return
    }
    setFormError(null)
    addMutation.mutate({ raw_name: rawName, amount: validated.amount, unit: validated.unit })
  }

  function openEdit(item: ShoppingListItem) {
    setEditing(item)
    setEditAmount(item.amount === null ? '' : String(item.amount))
    setEditUnit(item.unit ?? '')
    setEditError(null)
  }

  function handleSaveEdit() {
    if (!editing || editMutation.isPending) return
    const validated = validateAmountUnit(editAmount, editUnit)
    if (validated.error) {
      setEditError(validated.error)
      return
    }
    const patch: ShoppingListItemPatchInput = {}
    const nextAmount = validated.amount ?? null
    const nextUnit = validated.unit ?? null
    if (nextAmount !== editing.amount) patch.amount = nextAmount
    if (nextUnit !== editing.unit) patch.unit = nextUnit
    if (Object.keys(patch).length === 0) {
      setEditing(null)
      return
    }
    editMutation.mutate({ item: editing, patch })
  }

  return (
    <View style={{ paddingBottom: isDesktop ? 16 : 24 }}>
      <PageHeader title='购物清单' subtitle='一家人共用一张采购清单' showBack onBack={() => void goBack()} />
      <OfflineBanner />
      <View style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {!isLoggedIn ? (
          <SectionCard>
            <Text style={{ fontSize: 14, color: tokens.color.onSurface }}>请先登录</Text>
            <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>登录后即可查看家庭购物清单</Text>
            <Button variant='primary' onClick={() => void goLogin()}>
              去登录
            </Button>
          </SectionCard>
        ) : !householdId ? (
          <SectionCard>
            <Text style={{ fontSize: 14, color: tokens.color.onSurface }}>当前账号还没有家庭账本</Text>
            <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>
              购物清单按家庭账本共享；加入或创建家庭账本后即可使用。
            </Text>
          </SectionCard>
        ) : query.isLoading && showSkeleton ? (
          <Skeleton rows={5} />
        ) : query.isError && !hasVisibleCachedData ? (
          <SectionCard>
            <Text style={{ fontSize: 14, color: tokens.color.onSurfaceVariant, textAlign: 'center' }}>
              加载购物清单失败，请检查网络后重试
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

            {!visibleOpenList ? (
              <EmptyState
                icon='plus'
                title='还没有进行中的购物清单'
                body='可以从菜谱一键生成，也可以先创建一张空清单手动添加。'
                actionLabel='创建购物清单'
                actionDisabled={actionsDisabled}
                actionLoading={createMutation.isPending}
                onAction={() => {
                  if (!createMutation.isPending) createMutation.mutate()
                }}
              />
            ) : (
              <>
                <SectionCard>
                  <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                    <View style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <Text style={{ fontSize: 16, fontWeight: 600, color: tokens.color.onSurface }}>进行中</Text>
                      <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>
                        {visibleOpenList.items.length} 项
                      </Text>
                      {visibleOpenList.source_recipe_id ? (
                        <Button variant='ghost' size='small' onClick={() => void goRecipe(visibleOpenList.source_recipe_id as string)}>
                          查看来源菜谱
                        </Button>
                      ) : null}
                    </View>
                    <Button
                      variant='primary'
                      size='small'
                      disabled={actionsDisabled}
                      loading={completeMutation.isPending}
                      onClick={() => setCompleteTargetId(visibleOpenList.id)}
                    >
                      完成清单
                    </Button>
                  </View>
                </SectionCard>

                <SectionCard>
                  <Text style={{ fontSize: 16, fontWeight: 600, color: tokens.color.onSurface }}>添加食材</Text>
                  <TextField label='名称' value={newName} onChange={setNewName} placeholder='比如：鸡蛋' maxLength={100} />
                  <TextField
                    label='数量'
                    value={newAmount}
                    onChange={setNewAmount}
                    type='number'
                    inputMode='decimal'
                    placeholder='可选'
                  />
                  <TextField label='单位' value={newUnit} onChange={setNewUnit} placeholder='个 / kg / L' maxLength={20} />
                  {formError ? (
                    <Text style={{ fontSize: 13, color: tokens.color.error }}>{formError}</Text>
                  ) : null}
                  <Button
                    variant='outline'
                    disabled={actionsDisabled}
                    loading={addMutation.isPending}
                    onClick={handleAdd}
                  >
                    添加
                  </Button>
                </SectionCard>

                {visibleOpenList.items.length === 0 ? (
                  <EmptyState icon='plus' title='清单还是空的' body='添加要买的食材，或在菜谱详情一键生成。' />
                ) : (
                  <View style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {visibleOpenList.items.map((item) => (
                      <ShoppingRow
                        key={item.id}
                        item={item}
                        disabled={actionsDisabled}
                        busy={
                          (toggleMutation.isPending && toggleMutation.variables?.id === item.id) ||
                          (deleteMutation.isPending && deleteMutation.variables?.id === item.id)
                        }
                        onToggle={(target) => toggleMutation.mutate(target)}
                        onEdit={openEdit}
                        onDelete={(target) => setDeleting(target)}
                      />
                    ))}
                  </View>
                )}
              </>
            )}

            {visibleDoneLists.length > 0 ? (
              <View style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: 600, color: tokens.color.onSurfaceVariant }}>
                  已完成（{visibleDoneLists.length}）
                </Text>
                {visibleDoneLists.map((list) => (
                  <SectionCard key={list.id}>
                    <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                      <Text style={{ fontSize: 15, fontWeight: 600, color: tokens.color.onSurface }}>
                        {formatCompletedDate(list.completed_at)} · {list.items.length} 项
                      </Text>
                      {list.source_recipe_id ? (
                        <Button variant='ghost' size='small' onClick={() => void goRecipe(list.source_recipe_id as string)}>
                          查看菜谱
                        </Button>
                      ) : null}
                    </View>
                    {list.items.map((item) => (
                      <View key={item.id} style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                        <Text
                          style={{
                            fontSize: 14,
                            color: item.checked ? tokens.color.onSurfaceVariant : tokens.color.onSurface,
                            textDecoration: item.checked ? 'line-through' : 'none',
                          }}
                        >
                          {item.raw_name}
                        </Text>
                        <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>
                          {shoppingItemQuantityText(item)}
                        </Text>
                      </View>
                    ))}
                  </SectionCard>
                ))}
              </View>
            ) : null}
          </>
        )}
      </View>

      <Dialog
        open={editing !== null}
        title='编辑食材'
        content={
          <View style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: isDesktop ? 360 : 260 }}>
            <Text style={{ fontSize: 15, fontWeight: 600, color: tokens.color.onSurface }}>{editing?.raw_name}</Text>
            <TextField
              label='数量'
              value={editAmount}
              onChange={setEditAmount}
              type='number'
              inputMode='decimal'
              placeholder='留空表示不填数量'
            />
            <TextField label='单位' value={editUnit} onChange={setEditUnit} placeholder='个 / kg / L' maxLength={20} />
            {editError ? <Text style={{ fontSize: 13, color: tokens.color.error }}>{editError}</Text> : null}
          </View>
        }
        confirmText='保存'
        cancelText='取消'
        onConfirm={handleSaveEdit}
        onCancel={() => setEditing(null)}
      />

      <Dialog
        open={deleting !== null}
        title='删除这项食材？'
        content={`删除后无法恢复：${deleting?.raw_name ?? ''}`}
        confirmText='删除'
        cancelText='取消'
        onConfirm={() => {
          if (deleting && !deleteMutation.isPending) deleteMutation.mutate(deleting)
        }}
        onCancel={() => setDeleting(null)}
      />

      <Dialog
        open={completeTargetId !== null}
        title='完成购物清单？'
        content='完成后清单会变为只读，并保留在完成记录中。'
        confirmText='完成'
        cancelText='取消'
        onConfirm={() => {
          if (completeTargetId && !completeMutation.isPending) completeMutation.mutate(completeTargetId)
        }}
        onCancel={() => setCompleteTargetId(null)}
      />
    </View>
  )
}
