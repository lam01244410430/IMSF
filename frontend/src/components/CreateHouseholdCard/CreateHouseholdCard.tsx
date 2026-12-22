/**
 * CreateHouseholdCard — onboarding cho tài khoản WeChat chưa có household.
 * Backend đã hỗ trợ POST /households; không có flow nào khác để tài khoản
 * Mini Program mới rời trạng thái mọi tab đều trống.
 */
import { useState } from 'react'
import { Text, View } from '@tarojs/components'
import Button from '../../ui/primitives/Button'
import TextField from '../../ui/primitives/TextField'
import { showToast } from '../../ui/primitives/Toast'
import { tokens } from '../../ui/tokens'
import { ApiError } from '../../services/errors'
import { createHousehold, type Household } from '../../services/households'
import { useSessionStore } from '../../store/session'

export interface CreateHouseholdCardProps {
  onCreated?: (household: Household) => void
}

export default function CreateHouseholdCard({ onCreated }: CreateHouseholdCardProps) {
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const handleCreate = async () => {
    const trimmed = name.trim()
    if (!trimmed) {
      setError('请输入家庭账本名称')
      return
    }
    setError(null)
    setLoading(true)
    try {
      const household = await createHousehold(trimmed)
      useSessionStore.getState().addHousehold(household)
      showToast('家庭账本已创建', 'success')
      onCreated?.(household)
    } catch (err) {
      setError(err instanceof ApiError ? err.messageZh : '创建失败，请稍后重试')
    } finally {
      setLoading(false)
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
      <Text style={{ fontSize: 16, fontWeight: 600, color: tokens.color.onSurface }}>创建家庭账本</Text>
      <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>
        食材、购物清单、通知和支出都按家庭账本共享。
      </Text>
      <TextField
        label='家庭账本名称'
        value={name}
        onChange={setName}
        placeholder='比如：我们家'
        error={error ?? undefined}
        maxLength={50}
        disabled={loading}
      />
      <Button variant='primary' block loading={loading} onClick={() => void handleCreate()}>
        创建家庭账本
      </Button>
    </View>
  )
}
