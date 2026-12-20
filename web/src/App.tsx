import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router'
import { AdminShell, RequireAdmin } from './components/AdminShell'
import { AppShell } from './components/AppShell'
import { PublicOnly, RequireAuth } from './components/guards'
import { RouteMotion } from './components/RouteMotion'
import { KnowledgePage } from './pages/Knowledge'
import { LegalPage } from './pages/Legal'
import { LoginPage } from './pages/Login'
import { NotFoundPage } from './pages/NotFound'
import { RegisterPage } from './pages/Register'
import { FridgePage } from './pages/app/Fridge'
import { MinePage } from './pages/app/Mine'
import { LanguageProvider } from './lib/LanguageProvider'
import { ThemeProvider } from './lib/ThemeProvider'

const DashboardPage = lazy(() =>
  import('./pages/app/Dashboard').then(({ DashboardPage }) => ({ default: DashboardPage })),
)
const LandingPage = lazy(() =>
  import('./pages/Landing').then(({ LandingPage }) => ({ default: LandingPage })),
)
const AdminAuditPage = lazy(() => import('./pages/admin/Audit').then(({ AdminAuditPage }) => ({ default: AdminAuditPage })))
const AdminOverviewPage = lazy(() => import('./pages/admin/Overview').then(({ AdminOverviewPage }) => ({ default: AdminOverviewPage })))
const AdminRecipesPage = lazy(() => import('./pages/admin/Recipes').then(({ AdminRecipesPage }) => ({ default: AdminRecipesPage })))
const AdminSystemPage = lazy(() => import('./pages/admin/System').then(({ AdminSystemPage }) => ({ default: AdminSystemPage })))
const AdminUserDetailPage = lazy(() => import('./pages/admin/UserDetail').then(({ AdminUserDetailPage }) => ({ default: AdminUserDetailPage })))
const AdminUsersPage = lazy(() => import('./pages/admin/Users').then(({ AdminUsersPage }) => ({ default: AdminUsersPage })))
const BlogPage = lazy(() => import('./pages/Blog').then(({ BlogPage }) => ({ default: BlogPage })))
const BlogPostPage = lazy(() => import('./pages/BlogPost').then(({ BlogPostPage }) => ({ default: BlogPostPage })))
const MaintenancePage = lazy(() => import('./pages/app/Maintenance').then(({ MaintenancePage }) => ({ default: MaintenancePage })))
const ReceiptDetailPage = lazy(() => import('./pages/app/ReceiptDetail').then(({ ReceiptDetailPage }) => ({ default: ReceiptDetailPage })))
const ReceiptsPage = lazy(() => import('./pages/app/Receipts').then(({ ReceiptsPage }) => ({ default: ReceiptsPage })))
const ShoppingPage = lazy(() => import('./pages/app/Shopping').then(({ ShoppingPage }) => ({ default: ShoppingPage })))
const SpendingPage = lazy(() => import('./pages/app/Spending').then(({ SpendingPage }) => ({ default: SpendingPage })))
const TransactionsPage = lazy(() => import('./pages/app/Transactions').then(({ TransactionsPage }) => ({ default: TransactionsPage })))
const UploadPage = lazy(() => import('./pages/app/Upload').then(({ UploadPage }) => ({ default: UploadPage })))

/**
 * Routes (reform plan §3.2):
 *   /            public landing (Wave 2: hero, trust, features,
 *                how-it-works, FAQ, reviews, footer)
 *   /login       public email login (Wave 2)
 *   /register    public email registration (Wave 2)
 *   /app/*       guarded — unauthenticated → /login?next=<path>
 *   /blog        public recipe list (placeholder; Wave 2)
 *   /blog/:id    public recipe article (placeholder; Wave 2)
 *   /knowledge   knowledge search (plan §6.3: blog ingredient links
 *                point here with ?q=<canonical name>; the endpoint
 *                needs auth, so logged-out visitors are sent to
 *                /login with a notice — Wave 3 fix)
 *   /privacy /terms /contact — honest placeholder pages (§4.8):
 *                "being written", no fabricated legal text.
 *   *            404 catch-all
 *
 * /app redirects to /app/dashboard (Dashboard Phase B, D1 — this
 * changes the reform plan §3.2 Q2 decision: the dashboard, not
 * /app/upload, is the post-login destination). The sidebar's first
 * item is 仪表盘 → /app/dashboard (icon 'home'); there is no 首页
 * nav item any more — /app/upload stays reachable via the sidebar
 * 拍照 button + the mobile FAB. Recipes live at /blog (plan §5.3);
 * the sidebar 菜谱 item already points there. /recipes and
 * /app/recipes both redirect to /blog (plan §10 Q9) so the old URLs
 * never 404.
 * /app/receipts and /app/receipts/:id are NOT in the sidebar; they are
 * reached from the upload page and from receipt rows.
 * /app/maintenance is NOT in the sidebar; it is linked from 我的.
 * /app/shopping is in the desktop sidebar and linked from recipe pages.
 *
 * /admin/* (Dashboard Phase C, plan §4 + contract §5): the admin
 * dashboard — own shell (AdminShell), NOT the user AppShell, with a
 * persistent "Admin / 管理后台" banner + a "Return to family app"
 * link to /app/dashboard. Guarded by RequireAdmin (GET
 * /api/v2/admin/me on mount: 401 → /login, 403 → a plain "no access"
 * page). The admin link on 我的 is shown only when that same /me
 * check says admin (see Mine.tsx) — the user sidebar is unchanged.
 * Backend enforcement is the `require_admin` dependency
 * (`IMSF_ADMIN_USER_IDS` allowlist); the frontend guard only
 * decides what to show.
 */
export function AppRoutes() {
  const location = useLocation()
  const { pathname } = location
  const shell = pathname !== '/app/recipes' && pathname.match(/^\/(app|admin)(?:\/|$)/)?.[1]
  return (
    <RouteMotion routeKey={shell || pathname} immediate={pathname === '/' || !!shell}>
    <Routes location={location}>
      <Route path="/" element={<Suspense fallback={null}><LandingPage /></Suspense>} />
      <Route
        path="/login"
        element={
          <PublicOnly>
            <LoginPage />
          </PublicOnly>
        }
      />
      <Route
        path="/register"
        element={
          <PublicOnly>
            <RegisterPage />
          </PublicOnly>
        }
      />
      <Route
        path="/app"
        element={<RequireAuth><Navigate to="/app/dashboard" replace /></RequireAuth>}
      />
      <Route
        path="/app/*"
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route
          path="dashboard"
          element={<Suspense fallback={null}><DashboardPage /></Suspense>}
        />
        <Route path="upload" element={<Suspense fallback={null}><UploadPage /></Suspense>} />
        <Route path="fridge" element={<FridgePage />} />
        <Route path="transactions" element={<Suspense fallback={null}><TransactionsPage /></Suspense>} />
        <Route path="spending" element={<Suspense fallback={null}><SpendingPage /></Suspense>} />
        <Route path="shopping" element={<Suspense fallback={null}><ShoppingPage /></Suspense>} />
        <Route path="maintenance" element={<Suspense fallback={null}><MaintenancePage /></Suspense>} />
        <Route path="receipts" element={<Suspense fallback={null}><ReceiptsPage /></Suspense>} />
        <Route path="receipts/:id" element={<Suspense fallback={null}><ReceiptDetailPage /></Suspense>} />
        <Route path="mine" element={<MinePage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
      <Route
        path="/admin/*"
        element={
          <RequireAdmin>
            <AdminShell />
          </RequireAdmin>
        }
      >
        <Route index element={<Suspense fallback={null}><AdminOverviewPage /></Suspense>} />
        <Route path="users" element={<Suspense fallback={null}><AdminUsersPage /></Suspense>} />
        <Route path="users/:id" element={<Suspense fallback={null}><AdminUserDetailPage /></Suspense>} />
        <Route path="recipes" element={<Suspense fallback={null}><AdminRecipesPage /></Suspense>} />
        <Route path="system" element={<Suspense fallback={null}><AdminSystemPage /></Suspense>} />
        <Route path="audit" element={<Suspense fallback={null}><AdminAuditPage /></Suspense>} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
      <Route path="/blog" element={<Suspense fallback={null}><BlogPage /></Suspense>} />
      <Route path="/blog/:id" element={<Suspense fallback={null}><BlogPostPage /></Suspense>} />
      {/* Plan §10 Q9: /recipes redirects to /blog. */}
      <Route path="/recipes" element={<Navigate to="/blog" replace />} />
      {/* Old Taro URL: /app/recipes redirects to /blog too.
          Top-level (not nested under /app/*) so the static route
          outranks the /app/* splat and /blog stays public. */}
      <Route path="/app/recipes" element={<Navigate to="/blog" replace />} />
      <Route path="/knowledge" element={<KnowledgePage />} />
      <Route path="/privacy" element={<LegalPage kind="privacy" />} />
      <Route path="/terms" element={<LegalPage kind="terms" />} />
      <Route path="/contact" element={<LegalPage kind="contact" />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    </RouteMotion>
  )
}

export default function App() {
  return (
    <LanguageProvider>
      <ThemeProvider>
        <BrowserRouter useTransitions={false}>
          <AppRoutes />
        </BrowserRouter>
      </ThemeProvider>
    </LanguageProvider>
  )
}
