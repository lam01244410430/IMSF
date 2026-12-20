/**
 * Recipe detail — public detail từ Phase 3 API. Posting/comments deferred;
 * like/save là hai action auth-aware duy nhất.
 */
import { Image, Text, View } from '@tarojs/components'
import { useDidShow, useRouter } from '@tarojs/taro'
import { useEffect, useReducer, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import PageHeader from '../../components/PageHeader/PageHeader'
import OfflineBanner from '../../components/OfflineBanner/OfflineBanner'
import Button from '../../ui/primitives/Button'
import Icon from '../../ui/primitives/Icon'
import Skeleton from '../../ui/primitives/Skeleton'
import { showToast } from '../../ui/primitives/Toast'
import { tokens } from '../../ui/tokens'
import { goBackOrRecipes, goLogin, goShopping } from '../../config/routes'
import { ApiError } from '../../services/errors'
import { isLoggedIn as hasStoredAccessToken } from '../../services/auth'
import {
  getRecipe,
  ingredientText,
  likeRecipe,
  recipeAttributes,
  recipeCredit,
  recipeMeta,
  saveRecipe,
  unlikeRecipe,
  unsaveRecipe,
  type RecipeDetail,
} from '../../services/recipes'
import { createShoppingListFromRecipe } from '../../services/shopping'
import { useSessionStore } from '../../store/session'

function actionErrorMessage(error: unknown): string {
  return error instanceof ApiError ? error.messageZh : '操作失败，请稍后重试'
}

function StepImage({ src }: { src: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) return null
  return (
    <Image
      src={src}
      mode='aspectFill'
      style={{ width: '100%', height: 180, borderRadius: 8 }}
      onError={() => setFailed(true)}
    />
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View
      style={{
        backgroundColor: tokens.color.surface,
        borderRadius: tokens.shape.base,
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <Text style={{ fontSize: 16, fontWeight: 600, color: tokens.color.onSurface }}>{title}</Text>
      {children}
    </View>
  )
}

export default function RecipeDetailPage() {
  const { params } = useRouter()
  const id = typeof params.id === 'string' ? params.id : ''
  const [, refreshSessionState] = useReducer((version: number) => version + 1, 0)
  // Đọc trực tiếp mỗi render: publicGet có thể clear credential trong chính
  // query này, nên state snapshot lúc mount sẽ hiển thị action chết sau khi
  // session đã hết hạn. Reducer chỉ force render khi quay lại từ login.
  const isLoggedIn = hasStoredAccessToken()
  const householdId = useSessionStore((s) => s.currentHouseholdId)
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: ['recipe', id],
    queryFn: () => getRecipe(id),
    enabled: Boolean(id),
  })

  useDidShow(() => {
    // Session store không bootstrap sau cold launch; quyền action của trang
    // public này phụ thuộc token thật trong storage. Khi quay lại từ login,
    // force render + refetch để backend trả liked/saved của user mới.
    refreshSessionState()
    void query.refetch()
  })

  const likeMutation = useMutation({
    mutationFn: (currentlyLiked: boolean) => (currentlyLiked ? unlikeRecipe(id) : likeRecipe(id)),
    onSuccess: (result) => {
      queryClient.setQueryData<RecipeDetail>(['recipe', id], (old) =>
        old ? { ...old, likes_count: result.likes_count, liked: result.liked } : old,
      )
      void queryClient.invalidateQueries({ queryKey: ['recipes'] })
    },
    onError: (error) => showToast(actionErrorMessage(error), 'error'),
  })

  const saveMutation = useMutation({
    mutationFn: (currentlySaved: boolean) => (currentlySaved ? unsaveRecipe(id) : saveRecipe(id)),
    onSuccess: (result) => {
      queryClient.setQueryData<RecipeDetail>(['recipe', id], (old) =>
        old ? { ...old, saved: result.saved } : old,
      )
      // Save response không trả saved_count; invalidate detail để count quay
      // về số thật của backend thay vì tự cộng trừ khi cache đã stale.
      void queryClient.invalidateQueries({ queryKey: ['recipe', id] })
      void queryClient.invalidateQueries({ queryKey: ['recipes'] })
    },
    onError: (error) => showToast(actionErrorMessage(error), 'error'),
  })

  const shoppingMutation = useMutation({
    mutationFn: () => createShoppingListFromRecipe(householdId as string, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['shopping-lists', householdId] })
      showToast('已生成购物清单', 'success')
      void goShopping()
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        // Backend chỉ cho một open list/household. Không để nút one-tap thành
        // ngõ cụt: đưa user tới list đang mở để xem/chỉnh tiếp.
        void queryClient.invalidateQueries({ queryKey: ['shopping-lists', householdId] })
        showToast('已有进行中的购物清单', 'info')
        void goShopping()
        return
      }
      showToast(actionErrorMessage(error), 'error')
    },
  })

  const [imageFailed, setImageFailed] = useState(false)
  useEffect(() => setImageFailed(false), [id])

  const recipe = query.data
  const credit = recipe ? recipeCredit(recipe) : null
  const attributes = recipe ? recipeAttributes(recipe) : ''
  const isNotFound = query.error instanceof ApiError && query.error.status === 404

  return (
    <View>
      <PageHeader title='菜谱详情' showBack onBack={() => void goBackOrRecipes()} />
      <OfflineBanner />
      {!id ? (
        <View style={{ padding: 32, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <Text style={{ fontSize: 14, color: tokens.color.onSurfaceVariant }}>该内容已不存在</Text>
          <Button variant='outline' onClick={() => void goBackOrRecipes()}>
            返回菜谱
          </Button>
        </View>
      ) : query.isLoading ? (
        <View style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Skeleton variant='block' width='100%' height={240} />
          <Skeleton variant='block' width='70%' height={18} />
          <Skeleton variant='block' width='45%' height={14} />
          <Skeleton variant='block' width='100%' height={140} />
        </View>
      ) : query.isError || !recipe ? (
        <View
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 12,
            paddingTop: 48,
            paddingLeft: 24,
            paddingRight: 24,
          }}
        >
          <Text style={{ fontSize: 14, color: tokens.color.onSurfaceVariant, textAlign: 'center' }}>
            {isNotFound ? '该内容已不存在' : '加载菜谱失败，请检查网络后重试'}
          </Text>
          {isNotFound ? (
            <Button variant='outline' onClick={() => void goBackOrRecipes()}>
              返回菜谱
            </Button>
          ) : (
            <Button variant='outline' onClick={() => void query.refetch()}>
              重试
            </Button>
          )}
        </View>
      ) : (
        <View style={{ paddingBottom: 24 }}>
          {recipe.cover_image && !imageFailed ? (
            <Image
              src={recipe.cover_image}
              mode='aspectFill'
              style={{ width: '100%', height: 240, display: 'block' }}
              onError={() => setImageFailed(true)}
            />
          ) : (
            <View
              style={{
                width: '100%',
                height: 180,
                backgroundColor: tokens.color.background,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name='image' size={48} color={tokens.color.onSurfaceVariant} />
            </View>
          )}
          <View style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <View style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <Text style={{ fontSize: 22, fontWeight: 700, color: tokens.color.onSurface }}>{recipe.title}</Text>
              <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>
                {recipeMeta(recipe)} · 点赞 {recipe.likes_count} · 收藏 {recipe.saved_count}
              </Text>
              {credit ? (
                <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>
                  {recipe.author ? `${credit} · ${recipe.author_recipe_count} 篇菜谱` : `来源 ${credit}`}
                </Text>
              ) : null}
              {attributes ? (
                <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>{attributes}</Text>
              ) : null}
            </View>

            {isLoggedIn ? (
              <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Button
                  variant={recipe.liked ? 'primary' : 'outline'}
                  loading={likeMutation.isPending}
                  disabled={likeMutation.isPending || saveMutation.isPending || shoppingMutation.isPending}
                  ariaLabel={recipe.liked ? `取消点赞 ${recipe.title}` : `点赞 ${recipe.title}`}
                  onClick={() => likeMutation.mutate(Boolean(recipe.liked))}
                >
                  {recipe.liked ? '已点赞' : '点赞'}
                </Button>
                <Button
                  variant={recipe.saved ? 'primary' : 'outline'}
                  loading={saveMutation.isPending}
                  disabled={likeMutation.isPending || saveMutation.isPending || shoppingMutation.isPending}
                  ariaLabel={recipe.saved ? `取消收藏 ${recipe.title}` : `收藏 ${recipe.title}`}
                  onClick={() => saveMutation.mutate(Boolean(recipe.saved))}
                >
                  {recipe.saved ? '已收藏' : '收藏'}
                </Button>
                {householdId ? (
                  <Button
                    variant='outline'
                    loading={shoppingMutation.isPending}
                    disabled={likeMutation.isPending || saveMutation.isPending || shoppingMutation.isPending}
                    ariaLabel={`生成购物清单 ${recipe.title}`}
                    onClick={() => {
                      if (!shoppingMutation.isPending) shoppingMutation.mutate()
                    }}
                  >
                    生成购物清单
                  </Button>
                ) : null}
              </View>
            ) : (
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
                <Text style={{ fontSize: 14, color: tokens.color.onSurface }}>登录后可点赞和收藏</Text>
                <Button variant='primary' onClick={() => void goLogin()}>
                  去登录
                </Button>
              </View>
            )}

            {recipe.description ? (
              <Section title='简介'>
                <Text style={{ fontSize: 14, color: tokens.color.onSurface, lineHeight: '22px' }}>
                  {recipe.description}
                </Text>
              </Section>
            ) : null}

            <Section title={`食材（${recipe.ingredients.length}）`}>
              {recipe.ingredients.length === 0 ? (
                <Text style={{ fontSize: 14, color: tokens.color.onSurfaceVariant }}>作者还没有填写食材</Text>
              ) : (
                recipe.ingredients.map((ingredient, index) => (
                  <Text key={`${ingredient.name}-${index}`} style={{ fontSize: 14, color: tokens.color.onSurface }}>
                    {ingredientText(ingredient)}
                  </Text>
                ))
              )}
            </Section>

            <Section title={`做法（${recipe.steps.length} 步）`}>
              {recipe.steps.length === 0 ? (
                <Text style={{ fontSize: 14, color: tokens.color.onSurfaceVariant }}>作者还没有填写做法</Text>
              ) : (
                recipe.steps.map((step, index) => (
                  <View key={`${index}-${step.text.slice(0, 12)}`} style={{ display: 'flex', flexDirection: 'row', gap: 10 }}>
                    <Text style={{ fontSize: 14, fontWeight: 600, color: tokens.color.accent, width: 24 }}>
                      {index + 1}.
                    </Text>
                    <View style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <Text style={{ fontSize: 14, color: tokens.color.onSurface, lineHeight: '22px' }}>{step.text}</Text>
                      {step.image ? <StepImage src={step.image} /> : null}
                    </View>
                  </View>
                ))
              )}
            </Section>
          </View>
        </View>
      )}
    </View>
  )
}
