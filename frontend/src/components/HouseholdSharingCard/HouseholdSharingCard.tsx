/**
 * HouseholdSharingCard — family sharing cho Mini Program.
 * Join bằng single-use invite code; owner tạo/thu hồi invite, xem member và
 * xoá non-owner member. Plaintext invite chỉ tồn tại trong state phiên hiện
 * tại; danh sách invite từ backend không bao giờ chứa code/hash.
 */
import Taro from '@tarojs/taro'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Text, View } from '@tarojs/components'
import Button from '../../ui/primitives/Button'
import TextField from '../../ui/primitives/TextField'
import { confirmDialog } from '../../ui/primitives/Dialog'
import { showToast } from '../../ui/primitives/Toast'
import { tokens } from '../../ui/tokens'
import { ApiError } from '../../services/errors'
import {
  createHouseholdInvite,
  joinHousehold,
  listHouseholdInvites,
  listHouseholdMembers,
  removeHouseholdMember,
  revokeHouseholdInvite,
  type Household,
  type HouseholdInvite,
  type HouseholdMember,
} from '../../services/households'
import { useSessionStore } from '../../store/session'
import { formatRelativeDate } from '../../utils/format'

export interface HouseholdSharingCardProps {
  household: Household | null
}

function roleLabel(role: string): string {
  return role === 'owner' ? '所有者' : '成员'
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.messageZh : fallback
}

export default function HouseholdSharingCard({ household }: HouseholdSharingCardProps) {
  const queryClient = useQueryClient()
  const householdId = household?.id ?? null
  const isOwner = household?.role === 'owner'
  const [joinCode, setJoinCode] = useState('')
  const [joinError, setJoinError] = useState<string | null>(null)
  const [created, setCreated] = useState<{ householdId: string; invite: HouseholdInvite } | null>(null)

  const membersQuery = useQuery({
    queryKey: ['household-members', householdId],
    queryFn: () => listHouseholdMembers(householdId!),
    enabled: householdId !== null,
  })
  const invitesQuery = useQuery({
    queryKey: ['household-invites', householdId],
    queryFn: () => listHouseholdInvites(householdId!),
    enabled: householdId !== null && isOwner,
  })

  const joinMutation = useMutation({
    mutationFn: async ({ code }: { code: string; startingUserId: string | null }) => {
      // A pre-join household-list response can still be in flight. Cancel it
      // so it cannot overwrite the newly joined household in the shared cache.
      await queryClient.cancelQueries({ queryKey: ['households'] })
      return joinHousehold(code)
    },
    onSuccess: (joined, variables) => {
      // Logout/account switch cannot cancel the accepted POST, but it must
      // cancel the client-side selection update. startingUserId is mutation
      // context carried through `variables`, not part of the API payload.
      const session = useSessionStore.getState()
      if (!session.isLoggedIn || (session.user?.id ?? null) !== variables.startingUserId) return
      queryClient.setQueryData<Household[]>(['households'], (old) => [
        ...(old ?? []).filter((item) => item.id !== joined.id),
        joined,
      ])
      useSessionStore.getState().addHousehold(joined)
      setJoinCode('')
      setJoinError(null)
      showToast('已加入家庭账本', 'success')
    },
    onError: (err: unknown) => {
      setJoinError(err instanceof ApiError && err.status === 404
        ? '邀请码无效或已过期'
        : errorText(err, '加入失败，请稍后重试'))
    },
  })

  const inviteMutation = useMutation({
    mutationFn: () => createHouseholdInvite(householdId!),
    onSuccess: (invite) => {
      setCreated({ householdId: householdId!, invite })
      void queryClient.invalidateQueries({ queryKey: ['household-invites', householdId] })
      showToast('邀请码已生成', 'success')
    },
    onError: (err: unknown) => {
      showToast(err instanceof ApiError && err.status === 409
        ? '有效邀请过多，请先撤销一个邀请'
        : errorText(err, '生成邀请码失败，请稍后重试'), 'error')
    },
  })

  const revokeMutation = useMutation({
    mutationFn: (inviteId: string) => revokeHouseholdInvite(householdId!, inviteId),
    onSuccess: (_result, inviteId) => {
      setCreated((current) => (current?.invite.id === inviteId ? null : current))
      void queryClient.invalidateQueries({ queryKey: ['household-invites', householdId] })
      showToast('邀请已撤销', 'success')
    },
    onError: (err: unknown) => {
      showToast(err instanceof ApiError && err.status === 404
        ? '邀请不存在或已被使用'
        : errorText(err, '撤销邀请失败，请稍后重试'), 'error')
    },
  })

  const removeMutation = useMutation({
    mutationFn: ({ member }: { member: HouseholdMember; startingUserId: string | null }) =>
      removeHouseholdMember(householdId!, member.user_id),
    onSuccess: (_result, variables) => {
      // Logout/account switch cannot cancel the accepted DELETE, but it must
      // cancel client-side selection changes. startingUserId is mutation
      // context carried through `variables`, not part of the API payload.
      const session = useSessionStore.getState()
      if (!session.isLoggedIn || (session.user?.id ?? null) !== variables.startingUserId) return
      const member = variables.member
      if (!member.is_self) {
        void queryClient.invalidateQueries({ queryKey: ['household-members', householdId] })
        showToast('成员已移除', 'success')
        return
      }
      queryClient.setQueryData<Household[]>(['households'], (old) =>
        (old ?? []).filter((item) => item.id !== householdId))
      queryClient.removeQueries({ queryKey: ['household-members', householdId] })
      queryClient.removeQueries({ queryKey: ['household-invites', householdId] })
      useSessionStore.getState().removeHousehold(
        householdId!,
        queryClient.getQueryData<Household[]>(['households']) ?? [],
      )
      void queryClient.invalidateQueries({ queryKey: ['households'] })
      showToast('已退出家庭账本', 'success')
    },
    onError: (err: unknown, variables) => {
      const session = useSessionStore.getState()
      if (!session.isLoggedIn || (session.user?.id ?? null) !== variables.startingUserId) return
      const fallback = variables.member.is_self ? '退出家庭账本失败，请稍后重试' : '移除成员失败，请稍后重试'
      showToast(err instanceof ApiError && err.status === 409
        ? '家庭所有者不能退出或被移除'
        : errorText(err, fallback), 'error')
    },
  })

  const visibleCreated = created?.householdId === householdId ? created.invite : null
  const members = membersQuery.data ?? []
  const activeInvites = invitesQuery.data ?? []
  const currentUserId = useSessionStore((state) => state.user?.id ?? null)

  const handleJoin = () => {
    const code = joinCode.trim()
    if (!code) {
      setJoinError('请输入邀请码')
      return
    }
    setJoinError(null)
    joinMutation.mutate({
      code,
      startingUserId: useSessionStore.getState().user?.id ?? null,
    })
  }

  const handleCopyInvite = () => {
    if (!visibleCreated) return
    Taro.setClipboardData({ data: visibleCreated.code })
      .then(() => showToast('邀请码已复制', 'success'))
      .catch(() => showToast('复制失败，请手动复制', 'error'))
  }

  const handleRemoveMember = async (member: HouseholdMember) => {
    const effectiveIsSelf = member.is_self ||
      member.user_id === useSessionStore.getState().user?.id
    const effectiveMember = effectiveIsSelf === member.is_self
      ? member
      : { ...member, is_self: effectiveIsSelf }
    const ok = await confirmDialog(effectiveMember.is_self ? {
      title: '退出家庭账本',
      content: '确定退出该家庭账本吗？你将立即失去访问权限；你之前添加的数据会保留在该账本中。',
      confirmText: '退出',
    } : {
      title: '移除成员',
      content: '确定移除该成员吗？其访问权限会立即停止；尚未使用的邀请需单独撤销。',
      confirmText: '移除',
    })
    if (ok) {
      removeMutation.mutate({
        member: effectiveMember,
        startingUserId: useSessionStore.getState().user?.id ?? null,
      })
    }
  }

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
      <Text style={{ fontSize: 16, fontWeight: 600, color: tokens.color.onSurface }}>家庭共享</Text>
      <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>
        邀请码只能使用一次，生成后请立即发给家人。
      </Text>

      {householdId ? (
        <>
          <View style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Text style={{ fontSize: 14, fontWeight: 600, color: tokens.color.onSurface }}>成员</Text>
            {membersQuery.isPending ? (
              <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>正在加载成员…</Text>
            ) : membersQuery.isError ? (
              <Text style={{ fontSize: 13, color: tokens.color.error }}>成员列表加载失败，请稍后重试</Text>
            ) : (
              members.map((member) => {
                const isSelf = member.is_self || member.user_id === currentUserId
                const canRemove = member.role !== 'owner' && (isSelf || isOwner)
                return (
                  <View
                    key={member.user_id}
                    style={{
                      display: 'flex',
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <View style={{ minWidth: 0 }}>
                      <Text style={{ fontSize: 14, color: tokens.color.onSurface }}>
                        {member.name}{isSelf ? '（我）' : ''}
                      </Text>
                      <Text style={{ fontSize: 12, color: tokens.color.onSurfaceVariant }}>
                        {roleLabel(member.role)}
                      </Text>
                    </View>
                    {canRemove ? (
                      <Button
                        variant='outline'
                        size='small'
                        loading={removeMutation.isPending && removeMutation.variables?.member.user_id === member.user_id}
                        disabled={removeMutation.isPending}
                        onClick={() => void handleRemoveMember(member)}
                      >
                        {isSelf ? '退出' : '移除'}
                      </Button>
                    ) : null}
                  </View>
                )
              })
            )}
          </View>

          {isOwner ? (
            <View style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Button
                variant='primary'
                block
                loading={inviteMutation.isPending}
                disabled={!householdId}
                onClick={() => inviteMutation.mutate()}
              >
                生成邀请码
              </Button>
              {visibleCreated ? (
                <View
                  style={{
                    borderWidth: 1,
                    borderColor: tokens.color.outline,
                    borderRadius: tokens.shape.base,
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <Text selectable style={{ fontSize: 18, fontWeight: 600, color: tokens.color.onSurface }}>
                    {visibleCreated.code}
                  </Text>
                  <Text style={{ fontSize: 12, color: tokens.color.onSurfaceVariant }}>
                    此邀请码只显示在本次会话中；过期时间{' '}
                    {formatRelativeDate(visibleCreated.expires_at, household?.timezone ?? 'Asia/Shanghai')}
                  </Text>
                  <Button variant='outline' size='small' onClick={handleCopyInvite}>
                    复制邀请码
                  </Button>
                </View>
              ) : null}

              <Text style={{ fontSize: 14, fontWeight: 600, color: tokens.color.onSurface }}>有效邀请</Text>
              {invitesQuery.isPending ? (
                <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>正在加载邀请…</Text>
              ) : invitesQuery.isError ? (
                <Text style={{ fontSize: 13, color: tokens.color.error }}>邀请列表加载失败，请稍后重试</Text>
              ) : activeInvites.length === 0 ? (
                <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>暂无有效邀请</Text>
              ) : (
                activeInvites.map((invite) => (
                  <View
                    key={invite.id}
                    style={{
                      display: 'flex',
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>
                      过期时间{' '}
                      {invite.expires_at
                        ? formatRelativeDate(invite.expires_at, household?.timezone ?? 'Asia/Shanghai')
                        : '—'}
                    </Text>
                    <Button
                      variant='outline'
                      size='small'
                      loading={revokeMutation.isPending && revokeMutation.variables === invite.id}
                      disabled={revokeMutation.isPending}
                      onClick={() => revokeMutation.mutate(invite.id)}
                    >
                      撤销
                    </Button>
                  </View>
                ))
              )}
            </View>
          ) : null}
        </>
      ) : null}

      <View style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <Text style={{ fontSize: 14, fontWeight: 600, color: tokens.color.onSurface }}>加入家庭账本</Text>
        <TextField
          label='邀请码'
          value={joinCode}
          onChange={setJoinCode}
          placeholder='输入家人分享的邀请码'
          error={joinError ?? undefined}
          disabled={joinMutation.isPending}
          maxLength={64}
        />
        <Button variant='primary' block loading={joinMutation.isPending} onClick={handleJoin}>
          加入家庭账本
        </Button>
      </View>
    </View>
  )
}
