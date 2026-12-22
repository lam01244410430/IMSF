/**
 * Route table — nguồn chân lý duy nhất cho navigation (design doc §8.3).
 * CHỈ router thống nhất của Taro — không react-router. Page chỉ navigate
 * qua các helper này, không hardcode path.
 *
 * Một route /receipts/{id}: nội dung đổi theo `status` (processing / review /
 * completed / failed) — deep link vĩnh viễn cho mỗi receipt (F13).
 */
import Taro from '@tarojs/taro'

export const routes = {
  upload: '/pages/upload/index',
  fridge: '/pages/fridge/index',
  recipes: '/pages/recipes/index',
  recipe: (id: string) => `/pages/recipe/index?id=${encodeURIComponent(id)}`,
  mine: '/pages/mine/index',
  shopping: '/pages/shopping/index',
  notifications: '/pages/notifications/index',
  login: '/pages/login/index',
  receipts: '/pages/receipts/index',
  receipt: (id: string) => `/pages/receipt/index?id=${encodeURIComponent(id)}`,
  /** FE-03: sổ chi tiêu thủ công — form记账 + list (§6 hàng 4). */
  transactions: '/pages/transactions/index',
  /** FE-03: thống kê chi tiêu theo tháng + theo danh mục (§6 hàng 4). */
  spending: '/pages/spending/index',
  /** Maintenance parity với web /app/maintenance. */
  maintenance: '/pages/maintenance/index',
} as const

export function goReceipt(id: string): Promise<unknown> {
  return Taro.navigateTo({ url: routes.receipt(id) })
}

export function goRecipe(id: string): Promise<unknown> {
  return Taro.navigateTo({ url: routes.recipe(id) })
}

/** Thay Processing trong stack để Back không về spinner cũ (§5.2/§5.3). */
export function redirectToReceipt(id: string): Promise<unknown> {
  return Taro.redirectTo({ url: routes.receipt(id) })
}

export function goUpload(): Promise<unknown> {
  return Taro.switchTab({ url: routes.upload })
}

export function goLogin(): Promise<unknown> {
  return Taro.redirectTo({ url: routes.login })
}

export function goBack(): Promise<unknown> {
  return Taro.navigateBack()
}

/** Tới trang danh sách tiểu phiếu (trang thường, navigateTo — không phải tab). */
export function goReceipts(): Promise<unknown> {
  return Taro.navigateTo({ url: routes.receipts })
}

/** FE-03: tới trang 记账 (form + list giao dịch). */
export function goTransactions(): Promise<unknown> {
  return Taro.navigateTo({ url: routes.transactions })
}

/** FE-03: tới trang 消费统计 (tổng theo tháng + theo danh mục). */
export function goSpending(): Promise<unknown> {
  return Taro.navigateTo({ url: routes.spending })
}

/** Tới trang 购物清单 (trang thường, không phải tab). */
export function goShopping(): Promise<unknown> {
  return Taro.navigateTo({ url: routes.shopping })
}

/** Tới trang 通知 (trang thường, không phải tab). */
export function goNotifications(): Promise<unknown> {
  return Taro.navigateTo({ url: routes.notifications })
}

/** Tới trang 设备保养 (trang thường, không phải tab). */
export function goMaintenance(): Promise<unknown> {
  return Taro.navigateTo({ url: routes.maintenance })
}

/** Các tab còn lại (switchTab). */
export function goFridge(): Promise<unknown> {
  return Taro.switchTab({ url: routes.fridge })
}
export function goRecipes(): Promise<unknown> {
  return Taro.switchTab({ url: routes.recipes })
}
export function goMine(): Promise<unknown> {
  return Taro.switchTab({ url: routes.mine })
}

/** Back về màn trước trong stack; nếu stack rỗng (deep link cold start) thì về Upload (§5.2). */
export function goBackOrUpload(): Promise<unknown> {
  return Taro.navigateBack().catch(() => Taro.switchTab({ url: routes.upload }))
}

/** Back từ recipe detail; deep link cold start fallback về tab 菜谱. */
export function goBackOrRecipes(): Promise<unknown> {
  return Taro.navigateBack().catch(() => Taro.switchTab({ url: routes.recipes }))
}
