/**
 * Shared household invitation join form. Used both by first-household
 * onboarding and /app/mine so an invitee never has to create a placeholder
 * household before joining the family's real ledger.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { joinHousehold, type Household } from '../lib/api'
import { ApiError, decodeJwtSub, getAccessToken, isLoggedIn, selectStoredHousehold } from '../lib/auth'
import { useLanguage, type Dict } from '../lib/i18n'

export function HouseholdJoinForm({
  onJoined,
}: {
  onJoined: (household: Household) => void
}) {
  const { t } = useLanguage()
  const [joinCode, setJoinCode] = useState('')
  const [joinNotice, setJoinNotice] = useState<{
    kind: 'success' | 'error'
    key: keyof Dict
  } | null>(null)
  const [joiningHousehold, setJoiningHousehold] = useState(false)
  const joiningHouseholdRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => () => {
    mountedRef.current = false
  }, [])

  async function handleHouseholdJoin(event: FormEvent) {
    event.preventDefault()
    if (joiningHousehold || joiningHouseholdRef.current) return
    const code = joinCode.trim()
    setJoinNotice(null)
    if (!code) return

    joiningHouseholdRef.current = true
    setJoiningHousehold(true)
    const startingUserId = decodeJwtSub(getAccessToken())
    try {
      const joined = await joinHousehold(code)
      // Logout/account-switch cannot cancel an already accepted POST, but it
      // must cancel the client-side effects: restoring household selection
      // after either one would attach the old account's household here.
      if (!mountedRef.current || !isLoggedIn() || decodeJwtSub(getAccessToken()) !== startingUserId) return
      selectStoredHousehold(joined)
      setJoinCode('')
      setJoinNotice({ kind: 'success', key: 'mine.joinSuccess' })
      onJoined(joined)
    } catch (err: unknown) {
      if (!mountedRef.current) return
      setJoinNotice({
        kind: 'error',
        key: err instanceof ApiError && err.status === 409
          ? 'mine.joinAlreadyMember'
          : 'mine.joinFailed',
      })
    } finally {
      joiningHouseholdRef.current = false
      if (mountedRef.current) setJoiningHousehold(false)
    }
  }

  return (
    <form className="auth-form mine-join-form" onSubmit={handleHouseholdJoin} noValidate>
      <div className="auth-field">
        <label htmlFor="household-join-code">{t['mine.joinHousehold']}</label>
        <input
          id="household-join-code"
          type="text"
          inputMode="text"
          autoComplete="off"
          maxLength={128}
          placeholder={t['mine.joinCodePlaceholder']}
          value={joinCode}
          disabled={joiningHousehold}
          onChange={(event) => {
            setJoinCode(event.target.value)
          }}
        />
      </div>
      {joinNotice ? (
        <div
          className={`notice ${joinNotice.kind === 'success' ? 'notice-success' : 'notice-error'}`}
          role={joinNotice.kind === 'success' ? 'status' : 'alert'}
        >
          {t[joinNotice.key]}
        </div>
      ) : null}
      <button type="submit" className="btn btn-primary" disabled={joiningHousehold || !joinCode.trim()}>
        {joiningHousehold ? t['mine.joining'] : t['mine.joinSubmit']}
      </button>
    </form>
  )
}
