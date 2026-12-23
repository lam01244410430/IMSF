/**
 * Mine (/app/mine) — account page. Shows the stored display name
 * (from the login/register response, else the email local part --
 * never the raw user id, Phase 4 F-06) and the email stored at login
 * when available; household info from GET /households; logout
 * button, and a household switcher when the account belongs to more than
 * one household. Links to the receipts list and to equipment maintenance
 * (which has no sidebar item).
 */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { Link, useNavigate } from 'react-router'
import {
  ApiError,
  changeEmailPassword,
  getStoredHouseholdId,
  getStoredUserEmail,
  getStoredUserName,
  logout,
  selectStoredHousehold,
  updateProfileName,
} from '../../lib/auth'
import type { Dict } from '../../lib/i18n'
import { getAdminMe } from '../../lib/admin'
import { listHouseholds, type Household } from '../../lib/api'
import { resolveCurrency } from '../../lib/format'
import { useLanguage } from '../../lib/i18n'
import { useTheme } from '../../lib/theme'

export function MinePage() {
  const navigate = useNavigate()
  const { t } = useLanguage()
  const { theme, setTheme } = useTheme()
  const displayName =
    getStoredUserName() ??
    (getStoredUserEmail()?.split('@')[0]?.trim() || null)
  const email = getStoredUserEmail()
  const [households, setHouseholds] = useState<Household[]>([])
  const [selectedHouseholdId, setSelectedHouseholdId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Admin link (Dashboard Phase C, contract §5): the "管理后台" link
  // is shown ONLY when GET /api/v2/admin/me succeeds. The check runs
  // here on 我的 — never on every app page — and any failure (403 for
  // a normal user, expired session, network) simply hides the link.
  const [isAdmin, setIsAdmin] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [passwordErrors, setPasswordErrors] = useState<{
    current?: keyof Dict
    new?: keyof Dict
    confirm?: keyof Dict
  }>({})
  const [passwordNotice, setPasswordNotice] = useState<{
    kind: 'success' | 'error'
    key: keyof Dict
  } | null>(null)
  const [changingPassword, setChangingPassword] = useState(false)
  const [savedDisplayName, setSavedDisplayName] = useState(displayName)
  const [profileName, setProfileName] = useState(displayName ?? '')
  const [profileError, setProfileError] = useState<keyof Dict | null>(null)
  const [profileNotice, setProfileNotice] = useState<{
    kind: 'success' | 'error'
    key: keyof Dict
  } | null>(null)
  const [savingProfile, setSavingProfile] = useState(false)
  const savingProfileRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    listHouseholds()
      .then((list) => {
        if (!cancelled) setHouseholds(list)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '加载家庭信息失败')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    getAdminMe()
      .then(() => {
        if (!cancelled) setIsAdmin(true)
      })
      .catch(() => {
        if (!cancelled) setIsAdmin(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const handleLogout = () => {
    logout()
    navigate('/login', { replace: true })
  }

  function handleHouseholdSelect(householdId: string) {
    const household = households.find((item) => item.id === householdId)
    if (!household) return
    selectStoredHousehold(household)
    setSelectedHouseholdId(household.id)
  }

  async function handleProfileSave(event: FormEvent) {
    event.preventDefault()
    if (savingProfile || savingProfileRef.current) return
    const trimmed = profileName.trim()
    setProfileError(trimmed ? null : 'mine.nameRequired')
    setProfileNotice(null)
    if (!trimmed) return

    savingProfileRef.current = true
    setSavingProfile(true)
    try {
      const user = await updateProfileName(trimmed)
      const nextName = user.name?.trim() || trimmed
      setSavedDisplayName(nextName)
      setProfileName(nextName)
      setProfileNotice({ kind: 'success', key: 'mine.changeNameSuccess' })
    } catch {
      setProfileNotice({ kind: 'error', key: 'mine.changeNameFailed' })
    } finally {
      savingProfileRef.current = false
      setSavingProfile(false)
    }
  }

  async function handlePasswordChange(event: FormEvent) {
    event.preventDefault()
    if (changingPassword) return
    const errors: typeof passwordErrors = {}
    if (!currentPassword) errors.current = 'mine.currentPasswordRequired'
    if (newPassword.length < 8) errors.new = 'err.passwordShort'
    else if (newPassword === currentPassword) errors.new = 'mine.passwordMustDiffer'
    if (confirmNewPassword !== newPassword) errors.confirm = 'err.passwordMismatch'
    setPasswordErrors(errors)
    setPasswordNotice(null)
    if (Object.keys(errors).length > 0) return

    setChangingPassword(true)
    try {
      await changeEmailPassword(currentPassword, newPassword)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmNewPassword('')
      setPasswordNotice({ kind: 'success', key: 'mine.changePasswordSuccess' })
    } catch (err: unknown) {
      let key: keyof Dict = 'err.network'
      if (err instanceof ApiError) {
        if (err.status === 403) key = 'mine.currentPasswordWrong'
        else if (err.status === 400 && err.message.includes('Password login')) {
          key = 'mine.passwordUnavailable'
        } else if (err.status === 400) key = 'mine.passwordMustDiffer'
        else if (err.status === 409) key = 'mine.passwordChangedElsewhere'
        else if (err.status === 429) key = 'err.tooFrequent'
        else key = 'err.server'
      }
      setPasswordNotice({ kind: 'error', key })
    } finally {
      setChangingPassword(false)
    }
  }

  const activeHouseholdId = selectedHouseholdId ?? getStoredHouseholdId()
  const currentHousehold =
    households.find((household) => household.id === activeHouseholdId) ?? households[0]

  return (
    <div className="page">
      <h1 className="page-title">我的</h1>
      <section className="mine-section" aria-label="账号">
        <h2>账号</h2>
        <dl className="mine-list">
          <div>
            <dt>用户</dt>
            <dd>{savedDisplayName ?? '—'}</dd>
          </div>
          <div>
            <dt>邮箱</dt>
            <dd>{email ?? '—'}</dd>
          </div>
        </dl>
        <form className="auth-form mine-profile-form" aria-label={t['mine.editName']} onSubmit={handleProfileSave} noValidate>
          <div className="auth-field">
            <label htmlFor="mine-display-name">{t['mine.displayName']}</label>
            <input
              id="mine-display-name"
              type="text"
              autoComplete="name"
              maxLength={100}
              value={profileName}
              aria-invalid={profileError !== null}
              aria-describedby={profileError ? 'mine-display-name-error' : undefined}
              disabled={savingProfile}
              onChange={(event) => {
                setProfileName(event.target.value)
              }}
            />
            {profileError ? (
              <p id="mine-display-name-error" className="field-error">
                {t[profileError]}
              </p>
            ) : null}
          </div>
          {profileNotice ? (
            <div
              className={`notice ${profileNotice.kind === 'success' ? 'notice-success' : 'notice-error'}`}
              role={profileNotice.kind === 'success' ? 'status' : 'alert'}
            >
              {t[profileNotice.key]}
            </div>
          ) : null}
          <button type="submit" className="btn btn-primary" disabled={savingProfile}>
            {savingProfile ? t['mine.savingName'] : t['mine.saveName']}
          </button>
        </form>
      </section>
      <section className="mine-section" aria-label={t['mine.changePassword']}>
        <h2>{t['mine.changePassword']}</h2>
        <form className="auth-form mine-password-form" onSubmit={handlePasswordChange} noValidate>
          <div className="auth-field">
            <label htmlFor="mine-current-password">{t['mine.currentPassword']}</label>
            <input
              id="mine-current-password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              aria-invalid={passwordErrors.current !== undefined}
              aria-describedby={passwordErrors.current ? 'mine-current-password-error' : undefined}
              onChange={(event) => {
                setCurrentPassword(event.target.value)
              }}
            />
            {passwordErrors.current ? (
              <p id="mine-current-password-error" className="field-error">
                {t[passwordErrors.current]}
              </p>
            ) : null}
          </div>
          <div className="auth-field">
            <label htmlFor="mine-new-password">{t['mine.newPassword']}</label>
            <input
              id="mine-new-password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              aria-invalid={passwordErrors.new !== undefined}
              aria-describedby={passwordErrors.new ? 'mine-new-password-error' : undefined}
              onChange={(event) => {
                setNewPassword(event.target.value)
              }}
            />
            {passwordErrors.new ? (
              <p id="mine-new-password-error" className="field-error">
                {t[passwordErrors.new]}
              </p>
            ) : null}
          </div>
          <div className="auth-field">
            <label htmlFor="mine-confirm-new-password">{t['mine.confirmNewPassword']}</label>
            <input
              id="mine-confirm-new-password"
              type="password"
              autoComplete="new-password"
              value={confirmNewPassword}
              aria-invalid={passwordErrors.confirm !== undefined}
              aria-describedby={passwordErrors.confirm ? 'mine-confirm-new-password-error' : undefined}
              onChange={(event) => {
                setConfirmNewPassword(event.target.value)
              }}
            />
            {passwordErrors.confirm ? (
              <p id="mine-confirm-new-password-error" className="field-error">
                {t[passwordErrors.confirm]}
              </p>
            ) : null}
          </div>
          {passwordNotice ? (
            <div
              className={`notice ${passwordNotice.kind === 'success' ? 'notice-success' : 'notice-error'}`}
              role={passwordNotice.kind === 'success' ? 'status' : 'alert'}
            >
              {t[passwordNotice.key]}
            </div>
          ) : null}
          <button type="submit" className="btn btn-primary" disabled={changingPassword}>
            {changingPassword ? t['mine.changingPassword'] : t['mine.changePasswordSubmit']}
          </button>
        </form>
      </section>
      <section className="mine-section" aria-label="家庭">
        <h2>家庭</h2>
        {loading && <LoadingSkeleton label="加载中…" />}
        {error && <p className="page-error">{error}</p>}
        {!loading && households.length === 0 && <p className="page-empty">暂无家庭</p>}
        {!loading && households.length > 1 ? (
          <div className="auth-field mine-household-switch">
            <label htmlFor="mine-household-select">{t['mine.switchHousehold']}</label>
            <select
              id="mine-household-select"
              value={currentHousehold.id}
              onChange={(event) => {
                handleHouseholdSelect(event.target.value)
              }}
            >
              {households.map((household) => (
                <option key={household.id} value={household.id}>
                  {household.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <dl className="mine-list">
          {households.map((h) => (
            <div key={h.id}>
              <dt>{h.name}</dt>
              <dd>
                角色 {h.role} · 默认货币 {resolveCurrency(h.default_currency)} · 时区{' '}
                {h.timezone} · 语言 {h.locale}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="mine-section" aria-label={t['theme.label']}>
        <h2>{t['theme.label']}</h2>
        <div className="theme-segmented" role="group" aria-label={t['theme.label']}>
          <button
            type="button"
            aria-pressed={theme === 'light'}
            onClick={() => {
              setTheme('light')
            }}
          >
            {t['theme.light']}
          </button>
          <button
            type="button"
            aria-pressed={theme === 'dark'}
            onClick={() => {
              setTheme('dark')
            }}
          >
            {t['theme.dark']}
          </button>
        </div>
      </section>
      <section className="mine-section" aria-label="更多">
        <h2>更多</h2>
        <ul className="mine-links">
          {isAdmin && (
            <li>
              <Link to="/admin">{t['admin.mineLink']}</Link>
            </li>
          )}
          <li>
            <Link to="/app/receipts">小票列表</Link>
          </li>
          <li>
            <Link to="/app/shopping">购物清单</Link>
          </li>
          <li>
            <Link to="/app/maintenance">设备保养</Link>
          </li>
          <li>
            <Link to="/blog">菜谱</Link>
          </li>
        </ul>
      </section>
      <button type="button" className="btn btn-outline" onClick={handleLogout}>
        退出登录
      </button>
    </div>
  )
}
