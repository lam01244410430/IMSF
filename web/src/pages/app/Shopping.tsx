/**
 * Shopping list (/app/shopping) — the missing client for the Phase 2
 * shopping-list API. One household has at most one open list; recipe
 * generation creates it, and this page is where the family actually
 * uses it: add items, tick them off, adjust amount/unit, delete rows
 * and complete the list. Completed lists stay visible read-only.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  addShoppingListItem,
  completeShoppingList,
  createShoppingList,
  deleteShoppingListItem,
  listShoppingLists,
  patchShoppingListItem,
  type ShoppingList,
  type ShoppingListItem,
  type ShoppingListItemPatchInput,
} from '../../lib/api'
import { useCurrentHousehold } from '../../lib/household'
import { fill, useLanguage, type Dict } from '../../lib/i18n'

function amountText(value: number | null): string {
  return value === null ? '' : String(value)
}

interface RowProps {
  item: ShoppingListItem
  disabled: boolean
  t: Dict
  onToggle: (item: ShoppingListItem) => void
  onSave: (item: ShoppingListItem, amount: string, unit: string) => void
  onDelete: (item: ShoppingListItem) => void
}

function ShoppingItemRow({
  item,
  disabled,
  t,
  onToggle,
  onSave,
  onDelete,
}: RowProps) {
  const [amount, setAmount] = useState(amountText(item.amount))
  const [unit, setUnit] = useState(item.unit ?? '')

  const dirty =
    amount !== amountText(item.amount) || unit !== (item.unit ?? '')

  return (
    <li className={`shopping-row${item.checked ? ' checked' : ''}`}>
      <div className="shopping-row-main">
        <label className="shopping-check">
          <input
            type="checkbox"
            checked={item.checked}
            disabled={disabled}
            onChange={() => onToggle(item)}
          />
          <span className="shopping-item-name">{item.raw_name}</span>
        </label>
      </div>
      <div className="shopping-row-editor">
        <label className="shopping-edit-field">
          <span>{t['shopping.amount']}</span>
          <input
            value={amount}
            inputMode="decimal"
            disabled={disabled}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>
        <label className="shopping-edit-field">
          <span>{t['shopping.unit']}</span>
          <input
            value={unit}
            maxLength={20}
            disabled={disabled}
            onChange={(event) => setUnit(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={disabled || !dirty}
          onClick={() => onSave(item, amount, unit)}
        >
          {t['shopping.save']}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={disabled}
          onClick={() => onDelete(item)}
        >
          {t['shopping.delete']}
        </button>
      </div>
    </li>
  )
}

function formatDoneDate(iso: string | null, lang: string): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10)
  return date.toLocaleDateString(lang)
}

export function ShoppingPage() {
  const { household, loading: householdLoading, error: householdError } =
    useCurrentHousehold()
  const { lang, t } = useLanguage()
  const [lists, setLists] = useState<ShoppingList[]>([])
  const [loading, setLoading] = useState(false)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [newName, setNewName] = useState('')
  const [newAmount, setNewAmount] = useState('')
  const [newUnit, setNewUnit] = useState('')

  const load = useCallback(() => {
    if (!household) return
    setLoading(true)
    setLoadError(null)
    listShoppingLists(household.id)
      .then((result) => setLists(result))
      .catch(() => setLoadError(t['shopping.loadError']))
      .finally(() => {
        setLoading(false)
        setHasLoaded(true)
      })
  }, [household, t])

  useEffect(() => {
    load()
  }, [load])

  const openList = lists.find((list) => list.status === 'open') ?? null
  const doneLists = lists.filter((list) => list.status === 'done')

  function replaceList(updated: ShoppingList) {
    setLists((current) =>
      current.map((list) => (list.id === updated.id ? updated : list)),
    )
  }

  function replaceItem(updated: ShoppingListItem) {
    setLists((current) =>
      current.map((list) =>
        list.id === updated.shopping_list_id
          ? {
              ...list,
              items: list.items.map((item) =>
                item.id === updated.id ? updated : item,
              ),
            }
          : list,
      ),
    )
  }

  function parseAmount(raw: string):
    | { amount: number | null; error: null }
    | { amount: null; error: 'invalid' | 'scale' } {
    const trimmed = raw.trim()
    if (!trimmed) return { amount: null, error: null }
    // Vietnamese decimal commas are accepted; the scale check below still
    // rejects inputs such as "1,000" instead of misreading thousands.
    const normalized = trimmed.replace(',', '.')
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)) {
      return { amount: null, error: 'invalid' }
    }
    const amount = Number(normalized)
    if (!Number.isFinite(amount) || amount <= 0) {
      return { amount: null, error: 'invalid' }
    }
    const fraction = normalized.split('.')[1] ?? ''
    if (fraction.length > 2) return { amount: null, error: 'scale' }
    return { amount, error: null }
  }

  function amountErrorKey(error: 'invalid' | 'scale') {
    return error === 'scale'
      ? t['shopping.amountScaleInvalid']
      : t['shopping.amountInvalid']
  }

  function unitIsValid(unit: string): boolean {
    return unit.length <= 20
  }

  async function runAction(action: () => Promise<void>) {
    setBusy(true)
    setActionError(null)
    try {
      await action()
    } catch {
      setActionError(t['shopping.actionFailed'])
    } finally {
      setBusy(false)
    }
  }

  function handleCreate() {
    if (!household) return
    void runAction(async () => {
      const created = await createShoppingList(household.id)
      setLists((current) => [created, ...current])
    })
  }

  function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!openList) return
    const rawName = newName.trim()
    if (!rawName) {
      setActionError(t['shopping.nameRequired'])
      return
    }
    const parsedAmount = parseAmount(newAmount)
    if (parsedAmount.error) {
      setActionError(amountErrorKey(parsedAmount.error))
      return
    }
    const unit = newUnit.trim()
    if (!unitIsValid(unit)) {
      setActionError(t['shopping.unitInvalid'])
      return
    }
    void runAction(async () => {
      const body: { raw_name: string; amount?: number; unit?: string } = {
        raw_name: rawName,
      }
      if (parsedAmount.amount !== null) body.amount = parsedAmount.amount
      if (unit) body.unit = unit
      const created = await addShoppingListItem(openList.id, body)
      setLists((current) =>
        current.map((list) =>
          list.id === openList.id
            ? { ...list, items: [...list.items, created] }
            : list,
        ),
      )
      setNewName('')
      setNewAmount('')
      setNewUnit('')
    })
  }

  function handleToggle(item: ShoppingListItem) {
    if (!openList) return
    void runAction(async () => {
      const updated = await patchShoppingListItem(openList.id, item.id, {
        checked: !item.checked,
      })
      replaceItem(updated)
    })
  }

  function handleSave(
    item: ShoppingListItem,
    amountInput: string,
    unitInput: string,
  ) {
    if (!openList) return
    const parsedAmount = parseAmount(amountInput)
    if (parsedAmount.error) {
      setActionError(amountErrorKey(parsedAmount.error))
      return
    }
    const unit = unitInput.trim()
    if (!unitIsValid(unit)) {
      setActionError(t['shopping.unitInvalid'])
      return
    }
    const patch: ShoppingListItemPatchInput = {}
    if (parsedAmount.amount !== item.amount) patch.amount = parsedAmount.amount
    if (unit !== (item.unit ?? '')) patch.unit = unit || null
    if (Object.keys(patch).length === 0) return
    void runAction(async () => {
      const updated = await patchShoppingListItem(openList.id, item.id, patch)
      replaceItem(updated)
    })
  }

  function handleDelete(item: ShoppingListItem) {
    if (!openList) return
    void runAction(async () => {
      await deleteShoppingListItem(openList.id, item.id)
      setLists((current) =>
        current.map((list) =>
          list.id === openList.id
            ? {
                ...list,
                items: list.items.filter((entry) => entry.id !== item.id),
              }
            : list,
        ),
      )
    })
  }

  function handleComplete() {
    if (!openList) return
    if (!window.confirm(t['shopping.confirmComplete'])) return
    void runAction(async () => {
      const updated = await completeShoppingList(openList.id)
      replaceList(updated)
    })
  }

  return (
    <div className="page shopping-page">
      <h1 className="page-title">{t['shopping.title']}</h1>
      {(householdLoading || loading) && <p>{t['shopping.loading']}</p>}
      {householdError && <p className="page-error">{householdError}</p>}
      {loadError && (
        <div className="notice notice-error" role="alert">
          <p>{loadError}</p>
          <button type="button" className="btn btn-outline" onClick={load}>
            {t['shopping.retry']}
          </button>
        </div>
      )}
      {actionError && (
        <p className="page-error" role="alert">
          {actionError}
        </p>
      )}
      {!householdLoading && !householdError && !household && (
        <p className="page-empty">{t['shopping.noHousehold']}</p>
      )}

      {!householdLoading && hasLoaded && !loading && !loadError && !openList && (
        <section className="shopping-empty" aria-label={t['shopping.empty']}>
          <p className="page-empty">{t['shopping.empty']}</p>
          <p className="page-note">{t['shopping.emptyHint']}</p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !household}
            onClick={handleCreate}
          >
            {t['shopping.create']}
          </button>
        </section>
      )}

      {openList && (
        <section className="shopping-section" aria-label={t['shopping.openList']}>
          <div className="shopping-section-head">
            <div>
              <h2>{t['shopping.openList']}</h2>
              {openList.source_recipe_id && (
                <Link to={`/blog/${openList.source_recipe_id}`}>
                  {t['shopping.viewRecipe']}
                </Link>
              )}
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={handleComplete}
            >
              {t['shopping.complete']}
            </button>
          </div>

          <form className="shopping-add-form" onSubmit={handleAdd}>
            <label className="form-field">
              <span>{t['shopping.name']}</span>
              <input
                value={newName}
                disabled={busy}
                onChange={(event) => setNewName(event.target.value)}
              />
            </label>
            <label className="form-field">
              <span>{t['shopping.amount']}</span>
              <input
                value={newAmount}
                inputMode="decimal"
                disabled={busy}
                onChange={(event) => setNewAmount(event.target.value)}
              />
            </label>
            <label className="form-field">
              <span>{t['shopping.unit']}</span>
              <input
                value={newUnit}
                maxLength={20}
                disabled={busy}
                onChange={(event) => setNewUnit(event.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-outline" disabled={busy}>
              {t['shopping.add']}
            </button>
          </form>

          {openList.items.length === 0 ? (
            <p className="page-empty">{t['shopping.emptyItems']}</p>
          ) : (
            <ul className="shopping-list">
              {openList.items.map((item) => (
                <ShoppingItemRow
                  key={`${item.id}:${item.amount ?? 'null'}:${item.unit ?? ''}`}
                  item={item}
                  disabled={busy}
                  t={t}
                  onToggle={handleToggle}
                  onSave={handleSave}
                  onDelete={handleDelete}
                />
              ))}
            </ul>
          )}
        </section>
      )}

      {doneLists.length > 0 && (
        <section className="shopping-section" aria-label={t['shopping.doneHistory']}>
          <h2>{t['shopping.doneHistory']}</h2>
          {doneLists.map((list) => (
            <article key={list.id} className="shopping-done-list">
              <h3>
                {fill(t['shopping.completedAt'], {
                  date: formatDoneDate(list.completed_at, lang),
                })}{' '}
                ·{' '}
                {fill(t['shopping.itemsCount'], {
                  count: String(list.items.length),
                })}
              </h3>
              {list.source_recipe_id && (
                <Link to={`/blog/${list.source_recipe_id}`}>
                  {t['shopping.viewRecipe']}
                </Link>
              )}
              <ul className="shopping-done-items">
                {list.items.map((item) => (
                  <li key={item.id}>
                    <span className={item.checked ? 'shopping-done-checked' : ''}>
                      {item.raw_name}
                    </span>
                    <span className="shopping-done-amount">
                      {[item.amount, item.unit]
                        .filter((part) => part !== null && part !== '')
                        .join(' ')}
                    </span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </section>
      )}
    </div>
  )
}
