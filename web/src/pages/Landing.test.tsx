/**
 * Landing page tests (reform plan §4): sections render, FAQ accordion
 * behaviour + aria, omitted placeholders, language switching.
 *
 * NOTE: this project has no jest-dom matchers, so assertions use plain
 * vitest (`getAttribute`, `textContent`, `disabled`) instead of
 * `toHaveAttribute` / `toHaveTextContent` / `toBeDisabled`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { LandingPage } from './Landing'
import { LanguageProvider } from '../lib/LanguageProvider'

afterEach(() => {
  cleanup()
})

beforeEach(() => {
  window.localStorage.clear()
})

function renderLanding(ui: ReactElement = <LandingPage />) {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={['/']}>{ui}</MemoryRouter>
    </LanguageProvider>,
  )
}

function hrefOf(el: HTMLElement | null): string | null {
  return el?.getAttribute('href') ?? null
}

describe('header', () => {
  it('shows the four menu items with the right targets', () => {
    renderLanding()
    const header = document.querySelector('.landing-header') as HTMLElement
    expect(
      hrefOf(within(header).getByRole('link', { name: '功能' })),
    ).toBe('#features')
    expect(
      hrefOf(within(header).getByRole('link', { name: '使用方法' })),
    ).toBe('#how-it-works')
    expect(
      hrefOf(within(header).getByRole('link', { name: '菜谱' })),
    ).toBe('/blog')
    expect(
      hrefOf(within(header).getByRole('link', { name: '常见问题' })),
    ).toBe('#faq')
  })

  it('shows 登录 / 注册 when logged out', () => {
    renderLanding()
    const header = document.querySelector('.landing-header') as HTMLElement
    expect(hrefOf(within(header).getByRole('link', { name: '登录' }))).toBe(
      '/login',
    )
    expect(hrefOf(within(header).getByRole('link', { name: '注册' }))).toBe(
      '/register',
    )
  })

  it('shows the user name + 进入应用 instead of 登录 / 注册 when logged in', () => {
    window.localStorage.setItem('imsf2.access_token', 'token')
    window.localStorage.setItem('imsf2.user_name', '小明')
    renderLanding()
    const header = document.querySelector('.landing-header') as HTMLElement
    expect(within(header).getByText('小明')).toBeTruthy()
    expect(
      hrefOf(within(header).getByRole('link', { name: '进入应用' })),
    ).toBe('/app')
    expect(within(header).queryByRole('link', { name: '登录' })).toBeNull()
    expect(within(header).queryByRole('link', { name: '注册' })).toBeNull()
  })
})

describe('hero and spending', () => {
  it('renders one headline and keeps both registration CTAs', () => {
    renderLanding()
    expect(
      screen.getByRole('heading', {
        name: '一张小票。 更新冰箱和账本。',
      }),
    ).toBeTruthy()
    expect(
      screen.getByText(
        '拍下买菜小票，核对识别结果。确认后，食材进冰箱，支出进账本。',
      ),
    ).toBeTruthy()
    const ctas = screen.getAllByRole('link', { name: '开始免费使用' })
    expect(ctas).toHaveLength(2)
    for (const cta of ctas) {
      expect(hrefOf(cta)).toBe('/register')
    }
  })

  it('uses responsive dashboard screenshots in decorative device frames', () => {
    renderLanding()
    const band = document.querySelector('.showcase-hero') as HTMLElement
    expect(band).toBeTruthy()
    expect(document.querySelector('.phone-mock')).toBeNull()
    expect(screen.queryByText('应用预览')).toBeNull()
    expect(
      within(band).getByRole('heading', {
        name: '一张小票。 更新冰箱和账本。',
      }),
    ).toBeTruthy()
    expect(
      within(band).getByText(
        '拍下买菜小票，核对识别结果。确认后，食材进冰箱，支出进账本。',
      ),
    ).toBeTruthy()
    expect(
      within(band).getByRole('img', { name: /仪表盘实拍/ }).getAttribute('src'),
    ).toBe('/dashboard-hero.png')
    expect(band.querySelector('source[media]')?.getAttribute('srcset')).toBe('/landing-mobile-light.webp')
  })

  it('labels the spending number as December 2026 demo data', () => {
    renderLanding()
    const strip = screen.getByRole('region', { name: /2026 年 12 月支出 · 演示数据/ })
    expect(strip.textContent).toMatch(/2,846\.75/)
  })
})

describe('features + how-it-works', () => {
  it('renders three feature cards without mock previews', () => {
    renderLanding()
    for (const title of [
      '智能冰箱',
      '家庭账本',
      '设备保养',
    ]) {
      expect(screen.getByRole('heading', { name: title })).toBeTruthy()
    }
    expect(screen.getByRole('region', { name: '照顾好一家人的日常' }).querySelectorAll('article')).toHaveLength(3)
    expect(screen.queryByText('界面预览（示意）')).toBeNull()
    expect(
      hrefOf(within(screen.getByRole('contentinfo')).getByRole('link', { name: '菜谱' })),
    ).toBe('/blog')
  })

  it('keeps all three steps available without desktop animation', () => {
    renderLanding()
    expect(screen.getByRole('heading', { name: '从小票到日常' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '拍下小票' })).toBeTruthy()
    expect(screen.getByText(/演示中，小票记录会显示识别进度/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: '核对再确认' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '两处同时更新' })).toBeTruthy()
    expect(hrefOf(screen.getByRole('link', { name: '跳过演示' }))).toBe('#features')
    expect(document.querySelector('[data-story-track]')?.hasAttribute('data-enhanced')).toBe(false)
  })

  it('omits the video section until a video is available', () => {
    renderLanding()
    expect(screen.queryByText('演示视频即将上线')).toBeNull()
    expect(screen.queryByRole('button', { name: /播放|play/i })).toBeNull()
  })
})

describe('reviews', () => {
  it('omits the reviews section when there are no real reviews', () => {
    renderLanding()
    expect(screen.queryByText('大家怎么说')).toBeNull()
    expect(
      screen.queryByText(
        '虚位以待 — 第一批家庭的使用反馈会出现在这里。',
      ),
    ).toBeNull()
    expect(screen.queryByText(/★|☆/)).toBeNull()
  })
})

describe('FAQ accordion', () => {
  it('opens one question at a time, with aria-expanded + aria-controls', () => {
    renderLanding()
    const q1 = screen.getByRole('button', { name: /IMSF 免费吗？/ })
    const q2 = screen.getByRole('button', { name: /支持哪些语言？/ })
    expect(q1.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText(/家庭使用免费/)).toBeNull()

    fireEvent.click(q1)
    expect(q1.getAttribute('aria-controls')).toBeTruthy()
    expect(document.getElementById(q1.getAttribute('aria-controls')!)?.textContent).toMatch(/家庭使用免费/)
    expect(q1.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText(/家庭使用免费/)).toBeTruthy()

    fireEvent.click(q2)
    expect(q2.getAttribute('aria-expanded')).toBe('true')
    expect(screen.queryByText(/家庭使用免费/)).toBeNull()
    expect(screen.getByText(/界面支持中文、越南文和英文/)).toBeTruthy()

    fireEvent.click(q2)
    expect(q2.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText(/界面支持中文、越南文和英文/)).toBeNull()
  })

  it('moves focus between accordion questions with the arrow keys', () => {
    renderLanding()
    const buttons = within(screen.getByRole('region', { name: '常见问题' })).getAllByRole('button')
    buttons[0].focus()
    fireEvent.keyDown(buttons[0], { key: 'ArrowDown' })
    expect(document.activeElement).toBe(buttons[1])
  })

  it('answers the login question with the post-reform answer (web = email, Mini Program = WeChat)', () => {
    renderLanding()
    fireEvent.click(screen.getByRole('button', { name: /怎么登录？/ }))
    expect(
      screen.getByText('网页版用邮箱登录，微信小程序里用微信登录。'),
    ).toBeTruthy()
  })
})

describe('footer', () => {
  it.each([
    ['zh-CN', '联系我们', '隐私政策', '服务条款'],
    ['vi', 'Liên hệ với chúng tôi', 'Chính sách bảo mật', 'Điều khoản dịch vụ'],
    ['en', 'Contact us', 'Privacy policy', 'Terms of service'],
  ])('links to the contact and legal pages in %s', (lang, contact, privacy, terms) => {
    window.localStorage.setItem('imsf.lang', lang)
    renderLanding()
    const footer = within(screen.getByRole('contentinfo'))
    expect(hrefOf(footer.getByRole('link', { name: contact }))).toBe('/contact')
    expect(hrefOf(footer.getByRole('link', { name: privacy }))).toBe('/privacy')
    expect(hrefOf(footer.getByRole('link', { name: terms }))).toBe('/terms')
  })
})

describe('language switching', () => {
  it('switching to English changes the landing copy on the same route', () => {
    renderLanding()
    const triggers = screen.getAllByLabelText('语言')
    fireEvent.click(triggers[0] as HTMLElement)
    fireEvent.click(screen.getByRole('menuitemradio', { name: /English/ }))
    expect(
      screen.getByRole('heading', {
        name: 'One receipt. Update your fridge and spending ledger.',
      }),
    ).toBeTruthy()
    expect(screen.queryByText('What families say')).toBeNull()
    expect(screen.getByText(/In this walkthrough, the receipt history shows the recognition status/)).toBeTruthy()
    expect(
      screen.queryByText(
        'Awaiting real feedback — the first families’ reviews will appear here.',
      ),
    ).toBeNull()
    expect(window.localStorage.getItem('imsf.lang')).toBe('en')
  })

  it('switching to Vietnamese changes the landing copy', () => {
    renderLanding()
    const triggers = screen.getAllByLabelText('语言')
    fireEvent.click(triggers[0] as HTMLElement)
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Tiếng Việt/ }))
    expect(
      screen.getByRole('heading', { name: 'Một tờ hóa đơn. Cập nhật tủ lạnh và sổ chi tiêu.' }),
    ).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Tủ lạnh thông minh' })).toBeTruthy()
    expect(screen.getByText(/Trong phần minh họa, danh sách hóa đơn hiển thị tiến độ nhận diện/)).toBeTruthy()
  })
})
