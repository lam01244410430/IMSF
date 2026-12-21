/**
 * 菜谱 — community recipes thật từ Phase 3 API. List/detail public;
 * đăng recipe/comment vẫn deferred nên empty state không có CTA đăng bài.
 */
import { Image, Text, View } from '@tarojs/components'
import Taro, { useDidShow, usePullDownRefresh } from '@tarojs/taro'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import PageHeader from '../../components/PageHeader/PageHeader'
import OfflineBanner from '../../components/OfflineBanner/OfflineBanner'
import EmptyState from '../../components/EmptyState/EmptyState'
import TabBarHost from '../../components/TabBarHost'
import Button from '../../ui/primitives/Button'
import Icon from '../../ui/primitives/Icon'
import Skeleton from '../../ui/primitives/Skeleton'
import TextField from '../../ui/primitives/TextField'
import { tokens } from '../../ui/tokens'
import { useTabBarSelected } from '../../hooks/useTabBarSelected'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { goRecipe } from '../../config/routes'
import {
  listRecipes,
  recipeCredit,
  recipeMeta,
  type RecipeListItem,
} from '../../services/recipes'

const PAGE_SIZE = 20

interface RecipeCardProps {
  recipe: RecipeListItem
  desktop: boolean
}

function RecipeCard({ recipe, desktop }: RecipeCardProps) {
  const credit = recipeCredit(recipe)
  const [imageFailed, setImageFailed] = useState(false)
  return (
    <View
      style={{
        width: desktop ? 'calc(50% - 8px)' : '100%',
        backgroundColor: tokens.color.surface,
        borderRadius: tokens.shape.card,
        overflow: 'hidden',
        borderWidth: 1,
        borderStyle: 'solid',
        borderColor: tokens.color.divider,
      }}
      onClick={() => void goRecipe(recipe.id)}
      aria-label={recipe.title}
    >
      {recipe.cover_image && !imageFailed ? (
        <Image
          src={recipe.cover_image}
          mode='aspectFill'
          style={{ width: '100%', height: desktop ? 220 : 180, display: 'block' }}
          onError={() => setImageFailed(true)}
        />
      ) : (
        <View
          style={{
            width: '100%',
            height: desktop ? 220 : 180,
            backgroundColor: tokens.color.background,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name='image' size={40} color={tokens.color.onSurfaceVariant} />
        </View>
      )}
      <View style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <Text
          style={{
            fontSize: 16,
            fontWeight: 600,
            color: tokens.color.onSurface,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {recipe.title}
        </Text>
        <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>{recipeMeta(recipe)}</Text>
        <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <Text
            style={{
              fontSize: 13,
              color: tokens.color.onSurfaceVariant,
              flex: 1,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {credit ?? ''}
          </Text>
          <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant }}>点赞 {recipe.likes_count}</Text>
        </View>
      </View>
    </View>
  )
}

export default function Recipes() {
  useTabBarSelected(2)
  const isDesktop = useIsDesktop()
  const [searchInput, setSearchInput] = useState('')
  const [ingredientFilter, setIngredientFilter] = useState('')
  const query = useInfiniteQuery({
    queryKey: ['recipes', ingredientFilter],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => listRecipes({
      ...(ingredientFilter ? { ingredient: ingredientFilter } : {}),
      limit: PAGE_SIZE,
      offset: pageParam,
    }),
    getNextPageParam: (lastPage) => {
      const nextOffset = lastPage.offset + lastPage.items.length
      return nextOffset < lastPage.total ? nextOffset : undefined
    },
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
    void query.refetch()
  })

  usePullDownRefresh(async () => {
    await query.refetch()
    Taro.stopPullDownRefresh()
  })

  const items = query.data?.pages.flatMap((page) => page.items) ?? []

  return (
    <View style={{ paddingBottom: isDesktop ? 16 : tokens.size.navHeight + 16 }}>
      <PageHeader title='菜谱' subtitle='看看大家用食材做了什么' />
      <OfflineBanner />
      <View style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <View
          style={{
            display: 'flex',
            flexDirection: isDesktop ? 'row' : 'column',
            alignItems: isDesktop ? 'flex-end' : 'stretch',
            gap: 8,
          }}
        >
          <View style={{ flex: 1 }}>
            <TextField
              label='按食材搜索'
              value={searchInput}
              onChange={setSearchInput}
              placeholder='按食材搜索，比如：鸡蛋'
              maxLength={50}
            />
          </View>
          <Button
            variant='primary'
            onClick={() => setIngredientFilter(searchInput.trim())}
          >
            搜索
          </Button>
        </View>
        {ingredientFilter ? (
          <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ fontSize: 13, color: tokens.color.onSurfaceVariant, flex: 1 }}>
              食材：{ingredientFilter}
            </Text>
            <Button
              variant='ghost'
              size='small'
              onClick={() => {
                setSearchInput('')
                setIngredientFilter('')
              }}
            >
              清除筛选
            </Button>
          </View>
        ) : null}
        {query.isLoading && showSkeleton ? (
          <>
            <Skeleton variant='block' width='100%' height={260} />
            <Skeleton variant='block' width='100%' height={260} />
          </>
        ) : query.isError && items.length === 0 ? (
          <View
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 12,
              paddingTop: 48,
              paddingBottom: 48,
            }}
          >
            <Text style={{ fontSize: 14, color: tokens.color.onSurfaceVariant, textAlign: 'center' }}>
              加载菜谱失败，请检查网络后重试
            </Text>
            <Button variant='outline' onClick={() => void query.refetch()}>
              重试
            </Button>
          </View>
        ) : items.length === 0 ? (
          <EmptyState
            icon='image'
            title={ingredientFilter ? `没有找到使用「${ingredientFilter}」的菜谱` : '还没有菜谱'}
            body={ingredientFilter
              ? '试试其他食材，或清除筛选查看全部菜谱。'
              : '第一批菜谱发布后，这里会显示大家可以参考的做法。'}
          />
        ) : (
          <>
            {query.isError ? (
              <Text style={{ fontSize: 13, color: tokens.color.error }}>
                刷新失败，当前显示的是上次加载的数据
              </Text>
            ) : null}
            <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
              {items.map((recipe) => (
                <RecipeCard key={recipe.id} recipe={recipe} desktop={isDesktop} />
              ))}
            </View>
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
      </View>
      <TabBarHost />
    </View>
  )
}
