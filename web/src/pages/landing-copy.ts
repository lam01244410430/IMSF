import type { Language } from '../lib/i18n'

export const landingCopy = {
  'zh-CN': {
    eyebrow: '家庭管理 · IMSF',
    headline: ['一张小票。', '更新冰箱和账本。'],
    intro: '拍下买菜小票，核对识别结果。确认后，食材进冰箱，支出进账本。',
    spending: '2026 年 12 月支出 · 演示数据',
    spendingNote: '一个家庭账本的当月支出合计，来自上方的演示仪表盘。',
    workflow: '从小票到日常',
    storyIntro: '一张小票只需核对一次。确认后，食材和开销各有去处。',
    skip: '跳过演示',
    steps: [
      ['拍下小票', '从一张买菜小票的照片开始。演示中，小票记录会显示识别进度。'],
      ['核对再确认', '检查商品、数量和金额，并选择哪些食材要入库。'],
      ['两处同时更新', '确认后，所选食材进入冰箱清单，支出计入家庭账本。'],
    ],
    shot: ['网页小票记录', '核对小票明细', '冰箱里的快到期食材', '家庭账本里的交易'],
    features: '照顾好一家人的日常',
    recipes: '用手边食材，做点好吃的',
    recipeLink: '查看全部菜谱',
    pause: '暂停滚动',
    play: '继续滚动',
    faqIntro: '开始使用前，你可能想知道。',
    end: '从第一张买菜小票开始。',
  },
  vi: {
    eyebrow: 'Quản lý gia đình · IMSF',
    headline: ['Một tờ hóa đơn.', 'Cập nhật tủ lạnh và sổ chi tiêu.'],
    intro: 'Chụp hóa đơn đi chợ, kiểm tra kết quả nhận diện. Sau khi xác nhận, thực phẩm vào tủ lạnh, khoản chi vào sổ.',
    spending: 'Chi tiêu tháng 12/2026 · Dữ liệu minh họa',
    spendingNote: 'Đây là tổng chi của một sổ gia đình trong tháng, lấy từ bảng điều khiển minh họa phía trên.',
    workflow: 'Từ hóa đơn đến việc nhà',
    storyIntro: 'Chỉ cần kiểm tra hóa đơn một lần. Sau khi xác nhận, thực phẩm và khoản chi đều có chỗ riêng.',
    skip: 'Bỏ qua phần minh họa',
    steps: [
      ['Chụp hóa đơn', 'Bắt đầu với ảnh hóa đơn đi chợ. Trong phần minh họa, danh sách hóa đơn hiển thị tiến độ nhận diện.'],
      ['Kiểm tra rồi xác nhận', 'Kiểm tra mặt hàng, số lượng, số tiền và chọn thực phẩm cần nhập kho.'],
      ['Cập nhật hai nơi', 'Sau khi xác nhận, thực phẩm đã chọn vào tủ lạnh và khoản chi vào sổ gia đình.'],
    ],
    shot: ['Danh sách hóa đơn trên web', 'Kiểm tra chi tiết hóa đơn', 'Thực phẩm sắp hết hạn trong tủ lạnh', 'Giao dịch trong sổ chi tiêu'],
    features: 'Quản lý việc nhà mỗi ngày',
    recipes: 'Nấu ngon với nguyên liệu có sẵn',
    recipeLink: 'Xem tất cả công thức',
    pause: 'Dừng chuyển động',
    play: 'Chạy lại',
    faqIntro: 'Những điều bạn có thể muốn biết trước khi dùng.',
    end: 'Bắt đầu với hóa đơn đi chợ đầu tiên.',
  },
  en: {
    eyebrow: 'Household management · IMSF',
    headline: ['One receipt.', 'Update your fridge and spending ledger.'],
    intro: 'Snap a grocery receipt and check what IMSF reads. Confirm it to update both your fridge and spending ledger.',
    spending: 'December 2026 spending · Demo data',
    spendingNote: 'One household’s total for one month, taken from the demo dashboard above.',
    workflow: 'From receipt to routine',
    storyIntro: 'Check a receipt once. After confirmation, food and spending go to two different places.',
    skip: 'Skip the walkthrough',
    steps: [
      ['Capture the receipt', 'Start with a photo of a grocery receipt. In this walkthrough, the receipt history shows the recognition status.'],
      ['Review and confirm', 'Check the items, quantities, and totals, and choose what goes into the fridge.'],
      ['See both updates', 'Once confirmed, selected groceries go into your fridge inventory and spending goes into your household ledger.'],
    ],
    shot: ['Receipt history on the web', 'Receipt line-item review', 'Fridge items approaching expiry', 'Household ledger transactions'],
    features: 'Manage the rest of the household',
    recipes: 'Cook with what you already have',
    recipeLink: 'Browse all recipes',
    pause: 'Pause motion',
    play: 'Resume motion',
    faqIntro: 'What you might want to know before getting started.',
    end: 'Start with your first grocery receipt.',
  },
} satisfies Record<Language, {
  eyebrow: string
  headline: [string, string]
  intro: string
  spending: string
  spendingNote: string
  workflow: string
  storyIntro: string
  skip: string
  steps: [string, string][]
  shot: [string, string, string, string]
  features: string
  recipes: string
  recipeLink: string
  pause: string
  play: string
  faqIntro: string
  end: string
}>

export const DEMO_SPENDING = 2846.75
