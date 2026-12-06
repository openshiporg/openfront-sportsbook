'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

export class CustomerApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    public readonly payload: Record<string, unknown> = {},
  ) {
    super(code)
  }
}

export async function customerApi<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
    cache: 'no-store',
  })
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>
  if (!response.ok) throw new CustomerApiError(String(payload.code ?? payload.error ?? 'REQUEST_FAILED'), response.status, payload)
  return payload as T
}

/** Pass `null` to skip the request (e.g. customer-scoped data while signed out). */
export function useCustomerResource<T>(path: string | null, options: { initialData?: T | null; pollMs?: number; paused?: boolean } = {}) {
  // `initialData` is the server's read of the first path: it is shown at once and that first request is skipped.
  const [data, setData] = useState<T | null>(options.initialData ?? null)
  const [loading, setLoading] = useState(path !== null && !options.initialData)
  const seeded = useRef<string | null>(options.initialData ? path : null)
  const paused = useRef(Boolean(options.paused))
  useEffect(() => { paused.current = Boolean(options.paused) }, [options.paused])
  const pollMs = options.pollMs ?? 0
  const [error, setError] = useState<CustomerApiError | null>(null)
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => { setLoading(true); setError(null); setVersion(value => value + 1) }, [])
  const [loadedPath, setLoadedPath] = useState<string | null>(path)
  // A different resource (filters, cursor, account) never shows the previous resource's rows as current: reset
  // during render when the path changes, so the effect below only fetches.
  if (loadedPath !== path) { setLoadedPath(path); setData(null); setError(null); setLoading(path !== null) }

  useEffect(() => {
    if (path === null) return
    if (seeded.current !== null) { if (seeded.current === path && version === 0) return; seeded.current = null }
    const controller = new AbortController()
    customerApi<T>(path, { signal: controller.signal })
      .then(result => {
        // Only the newest request may publish; a late response for an older path/version is dropped.
        if (controller.signal.aborted) return
        if (path.startsWith('/api/sportsbook/session')) applyDisplayPreferences(result as DisplayPreferenceSource)
        setError(null)
        setData(result)
      })
      .catch(reason => {
        if (reason instanceof DOMException && reason.name === 'AbortError') return
        if (controller.signal.aborted) return
        // A failed refresh is unavailable, not empty: drop rows that can no longer be shown as current.
        setData(null)
        setError(reason instanceof CustomerApiError ? reason : new CustomerApiError('REQUEST_FAILED', 500))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [path, version])

  // Quiet refresh while the tab is visible: no loading state, and the rows stay until a newer read replaces them.
  // Three failed refreshes in a row mean the rows can no longer be shown as current.
  useEffect(() => {
    if (path === null || !pollMs) return
    let active = true, failures = 0, busy = false
    const tick = () => {
      if (!active || busy || paused.current || document.hidden) return
      busy = true
      customerApi<T>(path)
        .then(result => { if (!active) return; failures = 0; setError(null); setData(result) })
        .catch(reason => { if (!active) return; if (++failures >= 3) { setData(null); setError(reason instanceof CustomerApiError ? reason : new CustomerApiError('REQUEST_FAILED', 500)) } })
        .finally(() => { busy = false })
    }
    const timer = window.setInterval(tick, pollMs)
    const onVisible = () => { if (!document.hidden) tick() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { active = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [path, pollMs])

  return { data, loading, error, reload, setData }
}

/**
 * Minor-unit exponent for display. Pass the server-supplied CurrencyDefinition.exponent whenever the
 * response carries it; otherwise the ISO 4217 minor-unit count for the code is used. No currency is assumed.
 */
export function currencyExponent(currency: string, exponent?: number | null) {
  if (Number.isInteger(exponent) && (exponent as number) >= 0 && (exponent as number) <= 6) return exponent as number
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 0
  } catch {
    return 0
  }
}

export function formatMinor(value: string, currency: string, exponent?: number | null) {
  if (!/^-?\d+$/.test(value) || !currency) return '—'
  const places = currencyExponent(currency, exponent)
  const negative = value.startsWith('-')
  const digits = negative ? value.slice(1) : value
  const padded = digits.padStart(places + 1, '0')
  const whole = (places ? padded.slice(0, -places) : padded).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const fraction = places ? `.${padded.slice(-places)}` : ''
  const symbol = currency === 'USD' ? '$' : `${currency} `
  return `${negative ? '-' : ''}${symbol}${whole}${fraction}`
}

/** Parse a major-unit input into exact minor units using the currency's exponent (no float math). */
export function amountInputToMinor(value: string, exponent: number) {
  const pattern = exponent > 0 ? new RegExp(`^\\d{0,12}(\\.\\d{0,${exponent}})?$`) : /^\d{0,12}$/
  if (!pattern.test(value)) return null
  if (!value || value === '.') return null
  const [whole, fraction = ''] = value.split('.')
  return String(BigInt(whole || '0') * 10n ** BigInt(exponent) + BigInt(fraction.padEnd(exponent, '0') || '0'))
}

/** Render minor units as a plain major-unit input string. */
export function minorToAmountInput(value: string, exponent: number) {
  if (!/^\d+$/.test(value)) return ''
  if (!exponent) return value
  const padded = value.padStart(exponent + 1, '0')
  return `${padded.slice(0, -exponent)}.${padded.slice(-exponent)}`
}

export function potentialReturnMinor(stakeMinor: string, decimalOdds: string) {
  if (!/^\d+$/.test(stakeMinor) || !/^\d+(\.\d+)?$/.test(decimalOdds)) return null
  const [whole, fraction = ''] = decimalOdds.split('.')
  const scale = 10n ** BigInt(fraction.length)
  return String((BigInt(stakeMinor) * (BigInt(whole) * scale + BigInt(fraction || '0'))) / scale)
}

export const shortId = (value: string) => value ? `${value.slice(0, 7)}…${value.slice(-5)}` : '—'

type DisplayPreferenceSource = { authenticated?: boolean; locale?: string; timezone?: string; preferredOddsFormat?: string }
const displayPreferences: { locale: string; timeZone?: string; oddsFormat: 'DECIMAL' | 'AMERICAN' | 'FRACTIONAL' } = { locale: 'en-US', oddsFormat: 'DECIMAL' }

/** The signed-in customer's saved locale, time zone and odds format drive every customer display. */
export function applyDisplayPreferences(source: DisplayPreferenceSource | null) {
  if (!source?.authenticated) return
  try { if (source.locale) { new Intl.DateTimeFormat(source.locale); displayPreferences.locale = source.locale } } catch {}
  try { if (source.timezone) { new Intl.DateTimeFormat('en-US', { timeZone: source.timezone }); displayPreferences.timeZone = source.timezone } } catch {}
  if (source.preferredOddsFormat === 'AMERICAN' || source.preferredOddsFormat === 'FRACTIONAL' || source.preferredOddsFormat === 'DECIMAL') displayPreferences.oddsFormat = source.preferredOddsFormat
}

export function formatDate(value: string | null, includeTime = true) {
  if (!value) return '—'
  return new Intl.DateTimeFormat(displayPreferences.locale, includeTime
    ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: displayPreferences.timeZone, timeZoneName: displayPreferences.timeZone ? 'short' : undefined }
    : { month: 'short', day: 'numeric', year: 'numeric', timeZone: displayPreferences.timeZone }).format(new Date(value))
}

const noSubscription = () => () => {}
/** False on the server and during hydration, true after: gates text that depends on the reader's clock or time zone. */
export function useHydrated() {
  return useSyncExternalStore(noSubscription, () => true, () => false)
}

const dayKey = (value: Date) => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: displayPreferences.timeZone }).format(value)
/** Start time for the board: "Starts in 25 min", "Today 9:00 PM", "Tomorrow 12:00 AM", else the full date. */
export function formatStart(value: string | null, nowMs: number) {
  if (!value) return ''
  const start = new Date(value), minutes = Math.ceil((start.getTime() - nowMs) / 60000)
  if (minutes > 0 && minutes <= 60) return `Starts in ${minutes} min`
  const time = new Intl.DateTimeFormat(displayPreferences.locale, { hour: 'numeric', minute: '2-digit', timeZone: displayPreferences.timeZone, timeZoneName: displayPreferences.timeZone ? 'short' : undefined }).format(start)
  const key = dayKey(start)
  if (key === dayKey(new Date(nowMs))) return `Today ${time}`
  if (key === dayKey(new Date(nowMs + 86400000))) return `Tomorrow ${time}`
  return formatDate(value)
}

/** A match clock in seconds as m:ss. */
export function formatClock(seconds: number | null | undefined) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/**
 * Combined decimal price of several legs, cut to six places (the same rule the quote uses). For the slip's
 * estimate before a quote; the quote is the contract.
 */
export function combinedDecimalOdds(values: string[]) {
  if (!values.length || values.some(value => !/^\d+(\.\d{1,9})?$/.test(value))) return null
  let numerator = 1n, denominator = 1n
  for (const value of values) {
    const [whole, fraction = ''] = value.split('.')
    const scale = 10n ** BigInt(fraction.length)
    numerator *= BigInt(whole) * scale + BigInt(fraction || '0')
    denominator *= scale
  }
  const scaled = numerator * 1000000n / denominator
  const fraction = String(scaled % 1000000n).padStart(6, '0').replace(/0+$/, '')
  return fraction ? `${scaled / 1000000n}.${fraction}` : String(scaled / 1000000n)
}

const gcd = (a: bigint, b: bigint): bigint => b === 0n ? a : gcd(b, a % b)
/**
 * Display a decimal price in the customer's preferred format. The accepted decimal price remains the
 * contract; American and fractional values are exact conversions of it, shown for readability only.
 */
export function formatOdds(decimalOdds: string, format = displayPreferences.oddsFormat) {
  if (!/^\d+(\.\d+)?$/.test(decimalOdds)) return decimalOdds || '—'
  // Decimal prices always show at least two places, so 2.1 and 2.10 never appear side by side for the same price.
  if (format === 'DECIMAL') { const [units, places = ''] = decimalOdds.split('.'); return `${units}.${places.padEnd(2, '0')}` }
  const [whole, fraction = ''] = decimalOdds.split('.')
  const scale = 10n ** BigInt(fraction.length)
  const scaled = BigInt(whole) * scale + BigInt(fraction || '0')
  const profit = scaled - scale
  if (profit <= 0n) return format === 'FRACTIONAL' ? '0/1' : decimalOdds
  if (format === 'FRACTIONAL') { const divisor = gcd(profit, scale); return `${profit / divisor}/${scale / divisor}` }
  // American: +100×profit when profit ≥ stake, otherwise −100/profit; rounded to whole points.
  if (profit >= scale) return `+${(profit * 100n + scale / 2n) / scale}`
  return `-${(scale * 100n + profit / 2n) / profit}`
}

/**
 * Per-form safe drafts: the first submit of a slot freezes the exact request body and idempotency key; a retry
 * after a lost/5xx response resends them unchanged (edited form values cannot alter it). Only a definitive server
 * answer (2xx, or a 4xx refusal/receipt) clears the slot so a new draft can start.
 */
export function useFrozenSubmission() {
  const drafts = useRef(new Map<string, { method: string; path: string; body: string }>())
  const [unresolved, setUnresolved] = useState<string[]>([])
  const sync = () => setUnresolved([...drafts.current.keys()])
  const submit = useCallback(async <T,>(slot: string, path: string, method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', build: (idempotencyKey: string) => Record<string, unknown>, prefix = slot): Promise<T> => {
    let draft = drafts.current.get(slot)
    if (!draft) {
      const idempotencyKey = `${prefix}_${crypto.randomUUID()}`
      draft = { method, path, body: JSON.stringify(build(idempotencyKey)) }
      drafts.current.set(slot, draft)
      sync()
    }
    try {
      const result = await customerApi<T>(draft.path, { method: draft.method, body: draft.body })
      drafts.current.delete(slot)
      sync()
      return result
    } catch (error) {
      if (error instanceof CustomerApiError && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429) {
        drafts.current.delete(slot)
        sync()
      }
      throw error
    }
  }, [])
  return { submit, isUnresolved: (slot: string) => unresolved.includes(slot) }
}

export const customerCopy: Record<string, string> = {
  GEO_BLOCKED: "Betting isn't available in your location.",
  OPERATOR_NOT_LICENSED: "This operator hasn't finished licensing setup.",
  PAYMENTS_NOT_CONFIGURED: "This operator hasn't finished payments setup.",
  RESPONSIBLE_GAMING_NOT_CONFIGURED: "This operator hasn't finished responsible gaming setup.",
  OPERATOR_NOT_CONFIGURED: 'This sportsbook isn’t open yet.',
  OPERATOR_AMBIGUOUS: 'This sportsbook isn’t open yet.',
  BRAND_NOT_CONFIGURED: 'This sportsbook isn’t open yet.',
  ORIGIN_DENIED: 'The request was blocked. Reload the page and try again.',
  UNAUTHENTICATED: 'Sign in to continue.',
  AUTHENTICATION_REQUIRED: 'Sign in to continue.',
  RATE_LIMITED: 'Too many attempts. Wait a moment and try again.',
  PAYLOAD_TOO_LARGE: 'That’s too long. Shorten it and try again.',
  INVALID_REQUEST: 'Check the details and try again.',
  INVALID_JSON: 'Check the details and try again.',
  INSUFFICIENT_FUNDS: 'Your available balance is too low.',
  SELF_EXCLUDED: 'Unavailable while self-exclusion is active.',
  ACCOUNT_RESTRICTED: 'Unavailable while your account is restricted.',
  VERIFICATION_REQUIRED: 'Confirm your details in Profile first.',
  KYC_REQUIRED: 'Confirm your details in Profile first.',
  GEO_REQUIRED: 'Confirm where you are on your profile first. We ask once a day.',
  INVALID_LOCATION: 'Choose where you are and enter your postal code.',
  REGION_REQUIRED: 'Choose the state you are in.',
  POSTAL_REGION_MISMATCH: 'That postal code is not in the place you chose.',
  LIMIT_EXCEEDED: 'This would exceed one of your limits.',
  OFFER_EXPIRED: 'The offer expired. Get a new one.',
  STALE_PRICE: 'That price paused while the feed updated. Request current terms.',
  PRICE_CHANGED: 'The price moved. Review the new terms.',
  QUOTE_EXPIRED: 'The quote expired. Request current terms.',
  REQUEST_FAILED: 'Something went wrong. Try again.',
}

/** Customer-facing copy for an API refusal; internal codes are never shown raw. */
export function customerMessage(error: unknown, fallback = 'Something went wrong. Try again.') {
  if (!(error instanceof CustomerApiError)) return fallback
  const code = String(error.payload.rejectionCode ?? error.code)
  // Database-rule refusals carry their own customer-safe sentence (constraint-errors.ts).
  return customerCopy[code] ?? (typeof error.payload.detail === 'string' && error.payload.detail ? error.payload.detail : fallback)
}

/** Wager part keys (`STRAIGHT:0`, `ROUND_ROBIN:3`) in customer words: "Straight", "Round robin #4". */
export function partLabel(key: string, total = 1) {
  const [structure = '', index = '0'] = String(key).split(':')
  const words = structure.toLowerCase().replaceAll('_', ' ')
  const name = words ? words[0].toUpperCase() + words.slice(1) : 'Bet'
  return total > 1 ? `${name} #${Number(index) + 1}` : name
}
