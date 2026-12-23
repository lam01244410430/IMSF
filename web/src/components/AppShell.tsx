import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router'
import { listHouseholds, type Household } from '../lib/api'
import {
  clearStoredHouseholdSelection,
  getStoredHouseholdId,
  getStoredHouseholdName,
  HOUSEHOLD_CHANGED_EVENT,
  selectStoredHousehold,
  type StoredHouseholdSelection,
} from '../lib/auth'
import { Icon, type IconName } from './Icon'
import { AccountMenu } from './AccountMenu'
import { NotificationsBell } from './NotificationsBell'
import { ThemeToggle } from './ThemeToggle'
import { AnimatedOutlet } from './RouteMotion'
import { HouseholdOnboarding } from './HouseholdOnboarding'
import { LoadingSkeleton } from './LoadingSkeleton'
import logoMarkUrl from '../assets/logo-mark.svg'
import { useLanguage } from '../lib/i18n'

interface NavItemDef {
  to: string
  label: string
  icon: IconName
  end?: boolean
}

const NAV_GROUP_1: NavItemDef[] = [
  // 仪表盘 is the first item (Dashboard Phase B, D1): /app redirects
  // to /app/dashboard. The 'home' icon moves here from the old 首页
  // item. There is NO 首页 nav item and NO duplicate 拍照 nav item —
  // /app/upload stays reachable via the sidebar 拍照 button below +
  // the mobile FAB (plan §3.2).
  { to: '/app/dashboard', label: '仪表盘', icon: 'home', end: true },
  { to: '/app/fridge', label: '冰箱', icon: 'fridge' },
  { to: '/blog', label: '菜谱', icon: 'recipes' },
  { to: '/app/mine', label: '我的', icon: 'mine' },
]

const NAV_GROUP_2: NavItemDef[] = [
  { to: '/app/transactions', label: '记账', icon: 'edit' },
  { to: '/app/spending', label: '消费统计', icon: 'list' },
]

// Desktop sidebar only: the mobile bottom bar intentionally stays at
// four destinations because the centre FAB overlays its middle.
const NAV_GROUP_3: NavItemDef[] = [
  { to: '/app/shopping', label: '购物清单', icon: 'cart' },
]

function SidebarNavGroup({
  items,
  label,
}: {
  items: NavItemDef[]
  label: string
}) {
  return (
    <nav className="app-sidebar-nav-group" aria-label={label}>
      <div className="app-sidebar-nav">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `sidebar-nav-item${isActive ? ' active' : ''}`
            }
          >
            <Icon name={item.icon} className="nav-icon" />
            <span className="nav-label">{item.label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  )
}

function HouseholdGate({ onHouseholdReady }: { onHouseholdReady: (household: Household) => void }) {
  const { t } = useLanguage()
  // A stored household id is optimistic evidence that this account already
  // completed onboarding. Render immediately in that common case while the
  // server check runs in parallel; only an account with no stored household
  // waits behind the gate. This avoids adding a second sequential households
  // round-trip before every page's own household hook.
  const initiallyOptimistic = useRef(getStoredHouseholdId() !== null).current
  const [state, setState] = useState<'loading' | 'ready' | 'empty' | 'error'>(
    initiallyOptimistic ? 'ready' : 'loading',
  )
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const onHouseholdChanged = () => {
      if (getStoredHouseholdId() !== null) return
      setState('loading')
      setAttempt((value) => value + 1)
    }
    window.addEventListener(HOUSEHOLD_CHANGED_EVENT, onHouseholdChanged)
    return () => window.removeEventListener(HOUSEHOLD_CHANGED_EVENT, onHouseholdChanged)
  }, [])

  useEffect(() => {
    let cancelled = false
    listHouseholds()
      .then((households) => {
        if (cancelled) return
        if (households.length === 0) {
          if (getStoredHouseholdId() !== null) clearStoredHouseholdSelection()
          setState('empty')
          return
        }
        const stored = getStoredHouseholdId()
        const current = households.find((item) => item.id === stored) ?? households[0]
        if (current.id !== stored) {
          // Optimistic pages and shell chrome may already have started with
          // the revoked id. This is an authoritative server correction, not
          // a preference save, so listeners need the change event to reload.
          selectStoredHousehold(current)
        }
        onHouseholdReady(current)
        setState('ready')
      })
      .catch(() => {
        // When the shell still has stored-household evidence, the page itself
        // will surface the same API failure; replacing it with a gate-level
        // error would not add information. After that evidence is cleared
        // (for example by leaving the household), fail closed to a retry.
        if (!cancelled && getStoredHouseholdId() === null) setState('error')
      })
    return () => {
      cancelled = true
    }
  }, [attempt, initiallyOptimistic, onHouseholdReady])

  if (state === 'loading') {
    return (
      <div className="household-gate">
        <LoadingSkeleton label="加载中…" />
      </div>
    )
  }
  if (state === 'error') {
    return (
      <div className="household-gate">
        <div className="notice notice-error" role="alert">
          {t['household.loadFailed']}
        </div>
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => {
            setState('loading')
            setAttempt((value) => value + 1)
          }}
        >
          {t['household.retry']}
        </button>
      </div>
    )
  }
  if (state === 'empty') {
    return (
      <div className="household-gate">
        <HouseholdOnboarding
          onCreated={(household) => {
            onHouseholdReady(household)
            setState('ready')
          }}
        />
      </div>
    )
  }
  return <AnimatedOutlet />
}

/**
 * App shell (FE-04 layout, plain CSS): sidebar 240px + topbar 64px +
 * content max-width 1200px left-aligned (desktop ≥1024px); below
 * 1024px the mobile bottom-nav layout (bottom nav + centre FAB, no
 * sidebar). Sidebar hover follows the EXACT §5.1 spec in index.css.
 *
 * Topbar account control is the AccountMenu button (icon + display
 * name on desktop, icon-only below 768px) with a dropdown for the
 * account info, a link to /app/mine and logout — the name was plain
 * text and logout lived only on /app/mine before (Lam 2026-11-22).
 */
export function AppShell() {
  const navigate = useNavigate()
  const [householdMeta, setHouseholdMeta] = useState(() => ({
    name: getStoredHouseholdName(),
    defaultCurrency: 'CNY',
    timezone: 'Asia/Shanghai',
  }))
  const handleHouseholdReady = useCallback((household: Household) => {
    setHouseholdMeta({
      name: household.name,
      defaultCurrency: household.default_currency || 'CNY',
      timezone: household.timezone || 'Asia/Shanghai',
    })
  }, [])

  useEffect(() => {
    const onHouseholdChanged = (event: Event) => {
      const detail = (event as CustomEvent<StoredHouseholdSelection | null>).detail
      setHouseholdMeta(() => ({
        name: detail?.name ?? getStoredHouseholdName(),
        defaultCurrency: detail?.default_currency || 'CNY',
        timezone: detail?.timezone || 'Asia/Shanghai',
      }))
    }
    window.addEventListener(HOUSEHOLD_CHANGED_EVENT, onHouseholdChanged)
    return () => window.removeEventListener(HOUSEHOLD_CHANGED_EVENT, onHouseholdChanged)
  }, [])

  return (
    <div className="app-shell">
      <aside className="app-sidebar">
        <div className="app-sidebar-brand">
          <Link
            to="/app"
            style={{
              color: 'inherit',
              textDecoration: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <img
              src={logoMarkUrl}
              alt=""
              className="app-sidebar-brand-mark"
            />
            IMSF
          </Link>
        </div>
        <SidebarNavGroup items={NAV_GROUP_1} label="应用导航" />
        <SidebarNavGroup items={NAV_GROUP_2} label="记账导航" />
        <SidebarNavGroup items={NAV_GROUP_3} label="生活导航" />
        <button
          type="button"
          className="app-sidebar-photo"
          onClick={() => navigate('/app/upload')}
        >
          拍照
        </button>
        <div className="app-sidebar-footer">
          {householdMeta.name ? `家庭 ${householdMeta.name}` : '家庭'}
        </div>
      </aside>

      <div className="app-main">
        <header className="app-topbar">
          <span className="app-topbar-item">家庭</span>
          <span className="app-topbar-item">{householdMeta.defaultCurrency}</span>
          <span className="app-topbar-item">{householdMeta.timezone}</span>
          <span className="app-topbar-spacer" />
          <ThemeToggle />
          <NotificationsBell />
          <AccountMenu />
        </header>
        <main className="app-content">
          <HouseholdGate onHouseholdReady={handleHouseholdReady} />
        </main>
      </div>

      <nav className="app-bottomnav" aria-label="应用导航">
        {[...NAV_GROUP_1].map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `app-bottomnav-item${isActive ? ' active' : ''}`
            }
          >
            <Icon name={item.icon} className="nav-icon" />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
      <button
        type="button"
        className="app-fab"
        aria-label="拍照"
        onClick={() => navigate('/app/upload')}
      >
        +
      </button>
    </div>
  )
}
