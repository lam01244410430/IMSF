/**
 * Recipes API — community recipe endpoints (Phase 3).
 * List/detail public; khi có access token request wrapper tự gắn auth để
 * backend trả `liked`/`saved` thật. Actions like/save là idempotent POST.
 */
import { clearTokens, ensureFreshAccessToken, getAccessToken } from './auth'
import { ApiError } from './errors'
import { request } from './http'

export interface RecipeAuthor {
  id: string
  name: string
}

export interface RecipeListItem {
  id: string
  title: string
  cover_image: string | null
  cook_time: number | null
  ingredient_count: number
  likes_count: number
  created_at: string | null
  author: RecipeAuthor | null
  description: string | null
  source_url: string | null
  category: string | null
  language: string | null
  difficulty: string | null
  taste: string | null
  slug: string | null
  author_name: string | null
  liked?: boolean
  saved?: boolean
}

export interface RecipeListResponse {
  items: RecipeListItem[]
  total: number
  limit: number
  offset: number
}

export interface RecipeIngredient {
  name: string
  quantity: number | null
  unit: string | null
}

export interface RecipeStep {
  text: string
  image: string | null
}

export interface RecipeDetail extends RecipeListItem {
  ingredients: RecipeIngredient[]
  steps: RecipeStep[]
  comment_count: number
  saved_count: number
  author_recipe_count: number
}

export interface LikeResponse {
  id: string
  likes_count: number
  liked: boolean
}

export interface SaveResponse {
  id: string
  saved: boolean
}

async function publicGet<T>(path: string): Promise<T> {
  if (!getAccessToken()) return request<T>(path, { auth: false })
  try {
    // optional_auth trên backend degrade token hết hạn thành anonymous thay
    // vì 401, nên request wrapper không có cơ hội refresh sau response. Giống
    // web client, public recipes phải refresh chủ động trước khi đọc để
    // liked/saved không bị rơi về false/undefined.
    await ensureFreshAccessToken()
  } catch (err) {
    // Refresh token hết hạn/không hợp lệ hoặc account bị disable: session đã
    // chết, đọc public như anonymous thay vì gửi access token cũ khiến backend
    // nuốt trạng thái reaction. 503/network là lỗi tạm thời — giữ credential
    // và fail để user retry, không đăng xuất oan.
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      clearTokens()
      return request<T>(path, { auth: false })
    }
    throw err
  }
  return request<T>(path)
}

export function listRecipes(opts?: {
  ingredient?: string
  author?: string
  limit?: number
  offset?: number
}): Promise<RecipeListResponse> {
  const q = new URLSearchParams({
    limit: String(opts?.limit ?? 20),
    offset: String(opts?.offset ?? 0),
  })
  if (opts?.ingredient) q.set('ingredient', opts.ingredient)
  if (opts?.author) q.set('author', opts.author)
  return publicGet<RecipeListResponse>(`/recipes?${q.toString()}`)
}

export function getRecipe(id: string): Promise<RecipeDetail> {
  return publicGet<RecipeDetail>(`/recipes/${encodeURIComponent(id)}`)
}

export function likeRecipe(id: string): Promise<LikeResponse> {
  return request<LikeResponse>(`/recipes/${encodeURIComponent(id)}/like`, { method: 'POST' })
}

export function unlikeRecipe(id: string): Promise<LikeResponse> {
  return request<LikeResponse>(`/recipes/${encodeURIComponent(id)}/unlike`, { method: 'POST' })
}

export function saveRecipe(id: string): Promise<SaveResponse> {
  return request<SaveResponse>(`/recipes/${encodeURIComponent(id)}/save`, { method: 'POST' })
}

export function unsaveRecipe(id: string): Promise<SaveResponse> {
  return request<SaveResponse>(`/recipes/${encodeURIComponent(id)}/unsave`, { method: 'POST' })
}

/**
 * Display name for a recipe source URL — cùng attribution contract với web.
 * Hai seed source dùng site title thật; source khác fallback hostname, không
 * bao giờ bịa tên tác giả.
 */
export function sourceSiteName(sourceUrl: string): string {
  let hostname = ''
  try {
    hostname = new URL(sourceUrl).hostname.toLowerCase()
  } catch {
    return sourceUrl
  }
  const bare = hostname.replace(/^(www|m)\./, '')
  if (bare === 'monngonmoingay.com') return 'Món Ngon Mỗi Ngày'
  if (bare === 'meishichina.com') return '美食天下'
  return hostname
}

export function recipeCredit(
  recipe: Pick<RecipeListItem, 'author' | 'author_name' | 'source_url'>,
): string | null {
  return recipe.author?.name ?? recipe.author_name ?? (recipe.source_url ? sourceSiteName(recipe.source_url) : null)
}

export function recipeMeta(recipe: Pick<RecipeListItem, 'cook_time' | 'ingredient_count'>): string {
  const parts: string[] = []
  if (recipe.cook_time !== null) parts.push(`${recipe.cook_time} 分钟`)
  parts.push(`${recipe.ingredient_count} 种食材`)
  return parts.join(' · ')
}

export function ingredientText(ingredient: RecipeIngredient): string {
  if (ingredient.quantity === null) return ingredient.name
  const amount = `${ingredient.quantity}${ingredient.unit ? ` ${ingredient.unit}` : ''}`
  return `${ingredient.name} · ${amount}`
}

export function recipeAttributes(
  recipe: Pick<RecipeListItem, 'category' | 'difficulty' | 'taste'>,
): string {
  return [recipe.category, recipe.difficulty, recipe.taste].filter(Boolean).join(' · ')
}
