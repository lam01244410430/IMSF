import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { LazyMotion, useInView, useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'
import { Link } from 'react-router'
import logoUrl from '../assets/logo.svg'
import logoDarkUrl from '../assets/logo-dark.svg'
import { Accordion, AccordionItem, Button } from '../components/landing-primitives'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { ThemeToggle } from '../components/ThemeToggle'
import { BentoCard, BentoGrid } from '../components/magic-ui/BentoGrid'
import { Iphone, Safari } from '../components/magic-ui/DeviceFrames'
import { NumberTicker } from '../components/magic-ui/NumberTicker'
import { getStoredUserName, isLoggedIn } from '../lib/auth'
import { useLanguage } from '../lib/i18n'
import { useTheme } from '../lib/theme'
import { DEMO_SPENDING, landingCopy } from './landing-copy'
import { loadMotionFeatures } from '../lib/load-motion-features'
import './landing-showcase.css'

const DesktopMotion = lazy(() => import('./landing-desktop-motion').catch(() => ({ default: () => null })))
const CommunityRecipes = lazy(() => import('./landing-recipes').catch(() => ({ default: () => null })))
const DESKTOP = '(min-width: 1024px) and (min-height: 720px) and (prefers-reduced-motion: no-preference)'
const FAQ = [
  ['faq.q1', 'faq.a1'], ['faq.q2', 'faq.a2'], ['faq.q3', 'faq.a3'],
  ['faq.q4', 'faq.a4'], ['faq.q5', 'faq.a5'],
] as const

function useMedia(query: string) {
  const [matches, setMatches] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(query).matches)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia(query)
    function update() { setMatches(media.matches) }
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return matches
}

function NavLinks({ onClick }: { onClick?: () => void }) {
  const { t } = useLanguage()
  return (
    <>
      <a href="#features" onClick={onClick}>{t['nav.features']}</a>
      <a href="#how-it-works" onClick={onClick}>{t['nav.how']}</a>
      <Link to="/blog" onClick={onClick}>{t['nav.recipes']}</Link>
      <a href="#faq" onClick={onClick}>{t['nav.faq']}</a>
    </>
  )
}

function StartButton({ variant, children }: { variant?: 'accent' | 'inverse'; children?: ReactNode }) {
  const { t } = useLanguage()
  const authed = isLoggedIn()
  return (
    <Button variant={variant} asChild>
      <Link to={authed ? '/app' : '/register'}>
        {authed ? t['header.enterApp'] : children ?? t['header.register']}
      </Link>
    </Button>
  )
}

function LandingHeader() {
  const { t } = useLanguage()
  const { theme } = useTheme()
  const reduce = useReducedMotion()
  const desktop = useMedia('(min-width: 900px)')
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const username = getStoredUserName()
  const authed = isLoggedIn()
  function close(restoreFocus = false) {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus()
  }
  const account = authed ? (
    <>
      {username && <span className="landing-user-name">{username}</span>}
      <StartButton />
    </>
  ) : (
    <>
      <Button variant="link" asChild><Link to="/login">{t['header.login']}</Link></Button>
      <StartButton />
    </>
  )
  return (
    <header className="landing-header showcase-header" onKeyDown={(event) => {
      if (open && event.key === 'Escape' && !event.defaultPrevented) close(true)
    }}>
      <div className="showcase-container showcase-header-row">
        <Link to="/" className="landing-brand" aria-label="IMSF">
          <img src={theme === 'dark' ? logoDarkUrl : logoUrl} alt="IMSF" className="landing-logo" />
        </Link>
        <nav className="showcase-desktop-nav" aria-label={t['header.menuLabel']}><NavLinks /></nav>
        <div className="showcase-header-actions">
          <ThemeToggle />
          <LanguageSwitcher />
          {account}
        </div>
        <button
          ref={trigger}
          className="showcase-button showcase-button-outline showcase-menu-toggle"
          type="button"
          aria-expanded={open && !desktop}
          aria-controls="showcase-mobile-panel"
          aria-label={open ? t['header.menuClose'] : t['header.menuOpen']}
          onClick={() => setOpen(!open)}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
            <path d={open ? 'm6 6 12 12M18 6 6 18' : 'M4 6h16M4 12h16M4 18h16'} stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
      </div>
      <div hidden={!open || desktop} id="showcase-mobile-panel" className="showcase-mobile-panel">
        {open && !desktop && (
          <m.div initial={reduce ? false : { opacity: 0.6 }} animate={{ opacity: 1 }} transition={{ duration: 0.14 }}>
            <nav aria-label={t['header.menuLabel']}><NavLinks onClick={() => close()} /></nav>
            <div className="showcase-mobile-tools">
              <ThemeToggle />
              <LanguageSwitcher />
              {account}
            </div>
          </m.div>
        )}
      </div>
    </header>
  )
}

function Hero() {
  const { t, lang } = useLanguage()
  const { theme } = useTheme()
  const mobileMotion = useMedia('(max-width: 767px) and (prefers-reduced-motion: no-preference)')
  const copy = landingCopy[lang]
  return (
    <section className="showcase-hero" aria-labelledby="hero-title">
      <div className="showcase-container showcase-hero-layout">
        <div className="showcase-hero-copy">
          <p className="showcase-eyebrow">{copy.eyebrow}</p>
          <h1 id="hero-title" aria-label={copy.headline.join(' ')}>
            {copy.headline.map((line, index) => (
              <m.span
                key={index}
                data-hero-line
                initial={mobileMotion ? { y: 10 } : false}
                animate={{ y: 0 }}
                transition={{ delay: index * .065, duration: .22 }}
              >{line}</m.span>
            ))}
          </h1>
          <p className="showcase-hero-intro">{copy.intro}</p>
          <StartButton>{t['hero.ctaPrimary']}</StartButton>
        </div>
        <figure className="showcase-hero-shot">
          <div data-hero-scroll>
            <div data-hero-frame className="showcase-hero-device">
              <Safari />
              <Iphone />
              <picture>
                <source media="(max-width: 767px)" type="image/webp" srcSet={`/landing-mobile-${theme}.webp`} width={375} height={812} />
                <source type="image/webp" srcSet={`/landing-dashboard-${theme}.webp`} width={1440} height={840} />
                <img src="/dashboard-hero.png" width={1440} height={840} fetchPriority="high" alt={t['hero.shotAlt']} />
              </picture>
            </div>
          </div>
          <figcaption>{t['hero.shotCaption']}</figcaption>
        </figure>
        <a className="showcase-hero-link" href="#how-it-works">{t['hero.ctaSecondary']} <span aria-hidden="true">↓</span></a>
      </div>
    </section>
  )
}

const demoFormat = {
  'zh-CN': new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', currencyDisplay: 'narrowSymbol' }),
  vi: new Intl.NumberFormat('vi', { style: 'currency', currency: 'CNY', currencyDisplay: 'narrowSymbol' }),
  en: new Intl.NumberFormat('en', { style: 'currency', currency: 'CNY', currencyDisplay: 'narrowSymbol' }),
}

function SpendingBand() {
  const { t, lang } = useLanguage()
  const copy = landingCopy[lang]
  const format = demoFormat[lang].format
  return (
    <section className="showcase-spending" aria-labelledby="showcase-spending-title">
      <div className="showcase-container showcase-spending-layout">
        <div>
          <h2 id="showcase-spending-title" className="showcase-eyebrow">{copy.spending}</h2>
          <p className="showcase-total">
            <span aria-hidden="true" className="showcase-total-reserve">{format(DEMO_SPENDING)}</span>
            <span className="showcase-total-value"><NumberTicker value={DEMO_SPENDING} format={format} /></span>
          </p>
        </div>
        <div className="showcase-spending-description">
          <p>{copy.spendingNote}</p>
          <a href="#how-it-works">{t['hero.ctaSecondary']} <span aria-hidden="true">↗</span></a>
        </div>
      </div>
    </section>
  )
}

const SHOTS = {
  receipt: [808, 50],
  review: [808, 127],
  fridge: [808, 91],
  ledger: [808, 234],
} as const

function ProductShot({ name, caption, showCaption = true }: {
  name: keyof typeof SHOTS
  caption: string
  showCaption?: boolean
}) {
  const { theme } = useTheme()
  const [width, height] = SHOTS[name]
  return (
    <figure className={`showcase-product-shot showcase-shot-${name}`}>
      <img src={`/landing-${name}-${theme}.webp`} width={width} height={height} alt={caption} loading="lazy" />
      {showCaption && <figcaption>{caption}</figcaption>}
    </figure>
  )
}

function Story() {
  const { lang } = useLanguage()
  const copy = landingCopy[lang]
  const mobileMotion = useMedia('(max-width: 767px) and (prefers-reduced-motion: no-preference)')
  return (
    <section id="how-it-works" className="showcase-story" aria-labelledby="showcase-story-title">
      <div className="showcase-container">
        <div className="showcase-section-heading">
          <p className="showcase-eyebrow">01 / {copy.workflow}</p>
          <h2 id="showcase-story-title">{copy.workflow}</h2>
          <p>{copy.storyIntro}</p>
          <a className="showcase-skip" href="#features">{copy.skip} <span aria-hidden="true">↓</span></a>
        </div>
        <div data-story-track>
          <div data-story-stage>
            {[0, 1, 2].map((index) => (
              <article key={index} className="showcase-story-beat" data-story-beat={index + 1}>
                <div className="showcase-beat-copy">
                  <m.span className="showcase-step" aria-hidden="true"
                    whileInView={mobileMotion ? { scale: [1, 1.14, 1] } : undefined}
                    viewport={{ once: true }} transition={{ duration: .34 }}
                  >0{index + 1}</m.span>
                  <div>
                    <h3>{copy.steps[index][0]}</h3>
                    <p>{copy.steps[index][1]}</p>
                  </div>
                </div>
                <div className="showcase-story-media">
                  {index === 0 && <ProductShot name="receipt" caption={copy.shot[0]} />}
                  {index === 1 && <ProductShot name="review" caption={copy.shot[1]} />}
                  {index === 2 && (
                    <div className="showcase-branch" data-beam-container>
                      <div data-beam-source>
                        <ProductShot name="review" caption={copy.shot[1]} />
                      </div>
                      <div className="showcase-branch-results">
                        <div data-beam-target><ProductShot name="fridge" caption={copy.shot[2]} /></div>
                        <div data-beam-target><ProductShot name="ledger" caption={copy.shot[3]} /></div>
                      </div>
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

function Features() {
  const { t, lang } = useLanguage()
  const copy = landingCopy[lang]
  const authed = isLoggedIn()
  const targets = authed ? ['/app/fridge', '/app/transactions', '/app/maintenance'] : ['#how-it-works', '#how-it-works', '/register']
  function featureLink(index: number, text: string) {
    const to = targets[index]
    return to.startsWith('#')
      ? <a className="showcase-feature-link" href={to}>{text} <span aria-hidden="true">↗</span></a>
      : <Link className="showcase-feature-link" to={to}>{text} <span aria-hidden="true">↗</span></Link>
  }
  return (
    <section id="features" tabIndex={-1} className="showcase-features" aria-labelledby="showcase-feature-title">
      <div className="showcase-container">
        <div className="showcase-section-heading">
          <p className="showcase-eyebrow">02 / {t['nav.features']}</p>
          <h2 id="showcase-feature-title">{copy.features}</h2>
        </div>
        <BentoGrid>
          <BentoCard name={t['features.f2t']} description={t['features.f2d']}>
            <ProductShot name="fridge" caption={copy.shot[2]} showCaption={false} />
            {featureLink(0, t['features.f2l'])}
          </BentoCard>
          <BentoCard name={t['features.f3t']} description={t['features.f3d']}>
            <ProductShot name="ledger" caption={copy.shot[3]} showCaption={false} />
            {featureLink(1, t['features.f3l'])}
          </BentoCard>
          <BentoCard name={t['features.f5t']} description={t['features.f5d']}>
            {featureLink(2, t['features.f5l'])}
          </BentoCard>
        </BentoGrid>
      </div>
    </section>
  )
}

function RecipeGate() {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { once: true, margin: '480px' })
  const canObserve = typeof IntersectionObserver !== 'undefined'
  return (
    <div ref={canObserve ? ref : undefined} className="showcase-recipe-anchor">
      {inView && <Suspense fallback={null}><CommunityRecipes /></Suspense>}
    </div>
  )
}

function Footer() {
  const { t } = useLanguage()
  const { theme } = useTheme()
  const authed = isLoggedIn()
  return (
    <footer className="showcase-footer">
      <div className="showcase-container showcase-footer-layout">
        <div>
          <Link to="/" className="landing-brand" aria-label="IMSF"><img className="landing-logo" src={theme === 'dark' ? logoDarkUrl : logoUrl} alt="IMSF" /></Link>
          <p>{t['footer.tagline']}</p>
        </div>
        <nav aria-label={t['footer.product']}>
          <NavLinks />
          <Link to="/contact">{t['footer.contact']}</Link>
          <Link to="/privacy">{t['footer.privacy']}</Link>
          <Link to="/terms">{t['footer.terms']}</Link>
        </nav>
        <div className="showcase-footer-account">
          <Button variant="link" asChild><Link to={authed ? '/app' : '/login'}>{authed ? t['footer.enterApp'] : t['footer.login']}</Link></Button>
          <LanguageSwitcher />
        </div>
      </div>
    </footer>
  )
}

export function LandingPage() {
  const { t, lang } = useLanguage()
  const copy = landingCopy[lang]
  const root = useRef<HTMLDivElement>(null)
  const desktopMotion = useMedia(DESKTOP)
  const [painted, setPainted] = useState(false)
  useEffect(() => {
    let frame = 0
    const first = requestAnimationFrame(() => { frame = requestAnimationFrame(() => setPainted(true)) })
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(frame) }
  }, [])
  return (
    <LazyMotion features={loadMotionFeatures}>
      <div ref={root} className="landing-page landing-redesign">
        <a className="skip-link" href="#main">{t['skip.link']}</a>
        <LandingHeader />
        <main id="main" tabIndex={-1}>
          <Hero />
          <SpendingBand />
          <Story />
          <Features />
          <RecipeGate />
          <section id="faq" className="showcase-faq" aria-labelledby="showcase-faq-title">
            <div className="showcase-container showcase-faq-layout">
              <div className="showcase-section-heading">
                <h2 id="showcase-faq-title">{t['faq.title']}</h2>
                <p>{copy.faqIntro}</p>
              </div>
              <Accordion type="single" collapsible>
                {FAQ.map(([q, a]) => <AccordionItem key={q} value={q} question={t[q]}>{t[a]}</AccordionItem>)}
              </Accordion>
            </div>
          </section>
          <section className="showcase-end" aria-labelledby="showcase-end-title">
            <div className="showcase-container">
              <h2 id="showcase-end-title">{copy.end}</h2>
              <StartButton variant="inverse">{t['cta.button']}</StartButton>
            </div>
          </section>
        </main>
        <Footer />
        {desktopMotion && painted && (
          <Suspense fallback={null}><DesktopMotion root={root} /></Suspense>
        )}
      </div>
    </LazyMotion>
  )
}
