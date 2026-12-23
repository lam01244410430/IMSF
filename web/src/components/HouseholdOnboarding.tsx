/**
 * First-household onboarding for web accounts. The Mini Program already
 * has the same escape hatch; without it an email user who skips the
 * optional household name at registration reaches only empty app pages.
 * Creation and invitation-joining are both first-class here.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createHousehold, type Household } from '../lib/api'
import { decodeJwtSub, getAccessToken, isLoggedIn, selectStoredHousehold } from '../lib/auth'
import { useLanguage, type Dict } from '../lib/i18n'
import { HouseholdJoinForm } from './HouseholdJoinForm'

export function HouseholdOnboarding({
  onCreated,
}: {
  onCreated: (household: Household) => void
}) {
  const { t } = useLanguage()
  const [name, setName] = useState('')
  const [errorKey, setErrorKey] = useState<keyof Dict | null>(null)
  const [loading, setLoading] = useState(false)
  const mountedRef = useRef(true)
  const submittingRef = useRef(false)

  useEffect(() => () => {
    mountedRef.current = false
  }, [])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (loading || submittingRef.current) return
    const trimmed = name.trim()
    if (!trimmed) {
      setErrorKey('household.nameRequired')
      return
    }
    setErrorKey(null)
    submittingRef.current = true
    setLoading(true)
    const startingUserId = decodeJwtSub(getAccessToken())
    try {
      const household = await createHousehold(trimmed)
      // Logout/account-switch cannot cancel an already accepted POST, but it
      // must cancel the client-side effects: restoring household selection
      // after either one would attach the old account's household here.
      if (!mountedRef.current || !isLoggedIn() || decodeJwtSub(getAccessToken()) !== startingUserId) return
      selectStoredHousehold(household)
      onCreated(household)
    } catch {
      if (mountedRef.current) setErrorKey('household.createFailed')
    } finally {
      submittingRef.current = false
      if (mountedRef.current) setLoading(false)
    }
  }

  return (
    <section className="household-onboarding" aria-labelledby="household-onboarding-title">
      <h1 id="household-onboarding-title">{t['household.createTitle']}</h1>
      <p id="household-onboarding-description">{t['household.createDescription']}</p>
      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <div className="auth-field">
          <label htmlFor="household-name">{t['household.nameLabel']}</label>
          <input
            id="household-name"
            type="text"
            value={name}
            maxLength={100}
            placeholder={t['household.namePlaceholder']}
            autoComplete="off"
            aria-invalid={errorKey !== null}
            aria-describedby={
              errorKey
                ? 'household-onboarding-description household-name-error'
                : 'household-onboarding-description'
            }
            disabled={loading}
            onChange={(event) => {
              setName(event.target.value)
            }}
          />
          {errorKey ? (
            <p id="household-name-error" className="field-error">
              {t[errorKey]}
            </p>
          ) : null}
        </div>
        <button type="submit" className="btn btn-primary" disabled={loading}>
          {loading ? t['household.creating'] : t['household.createSubmit']}
        </button>
      </form>
      <div className="household-onboarding-join">
        <HouseholdJoinForm onJoined={onCreated} />
      </div>
    </section>
  )
}
