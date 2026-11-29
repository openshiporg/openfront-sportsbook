'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState, type ReactNode } from 'react'
import { BadgeHelp, Gauge, Gift, LifeBuoy, LockKeyhole, LogOut, Menu, TicketCheck, UserRound, WalletCards, X } from 'lucide-react'
import { customerApi } from '../lib/customer-api'
import { DEFAULT_STORE_LOGO_ICON } from '@/features/platform/store-settings/lib/store-logo'
import { brandHue, useAgeLine, useStorefrontBrand } from './StorefrontBrand'
import { Track, pillClass } from './kit'
import { ClosedPanel } from './AccountStates'
import { cn } from '@/lib/utils'

const accountLinks = [
  { href: '/account/profile', label: 'Profile', icon: UserRound, key: 'profile' },
  { href: '/account/wallet', label: 'Wallet', icon: WalletCards, key: 'wallet' },
  { href: '/account/bets', label: 'My bets', icon: TicketCheck, key: 'bets' },
  { href: '/account/promotions', label: 'Promotions', icon: Gift, key: 'promotions' },
  { href: '/account/limits', label: 'Limits', icon: Gauge, key: 'limits' },
  { href: '/account/responsible-play', label: 'Safer play', icon: LifeBuoy, key: 'responsible-play' },
  { href: '/account/disputes', label: 'Support', icon: BadgeHelp, key: 'disputes' },
  { href: '/account/security', label: 'Security', icon: LockKeyhole, key: 'security' },
]

const primaryLinks = [
  { href: '/', label: 'Live & upcoming' },
  { href: '/sports', label: 'Sports' },
  { href: '/account/bets', label: 'My bets' },
  { href: '/promotions', label: 'Promotions' },
  { href: '/account/responsible-play', label: 'Safer play' },
]

export function CustomerShell({
  children,
  current,
  authenticated = false,
  accountReference,
  closed = false,
}: {
  children: ReactNode
  current?: string
  authenticated?: boolean
  accountReference?: string
  /** The customer API is switched off: every page shows the same closed state. */
  closed?: boolean
}) {
  const pathname = usePathname() ?? '/'
  const [menuOpen, setMenuOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  // Store Settings branding: one hue rotation covers the logo and every brand accent in the header.
  const brand = useStorefrontBrand()
  const ageLine = useAgeLine()
  const brandFilter = { filter: `hue-rotate(${brandHue(brand)}deg)` }
  const brandName = brand?.name || 'Sportsbook'
  const logoSvg = brand?.logoIcon || DEFAULT_STORE_LOGO_ICON
  const isCurrent = (href: string) => href === '/' ? pathname === '/' || pathname.startsWith('/events') || pathname.startsWith('/betslip') : href === '/sports' ? pathname.startsWith('/sports') : pathname === href

  async function signOut() {
    setSigningOut(true)
    try {
      await customerApi('/api/sportsbook/session', { method: 'DELETE', body: '{}' })
      window.location.assign('/')
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <div className="[&_select]:appearance-none [&_select]:bg-[url(/menu-arrow.svg)] [&_select]:bg-[position:right_0.75rem_center] [&_select]:bg-no-repeat [&_select]:pr-9 flex min-h-screen flex-col overflow-x-clip bg-sb-paper text-sb-ink">
      <a href="#main-content" className="sr-only z-50 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-sb-ink focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-sb-line bg-white text-sb-ink">
        <div className="mx-auto flex min-h-16 max-w-[1560px] flex-wrap items-center gap-3 px-4 py-2.5 lg:px-6">
          <button
            type="button"
            aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
            aria-expanded={menuOpen}
            aria-controls="customer-navigation"
            onClick={() => setMenuOpen(value => !value)}
            className="-ml-1 grid size-11 place-items-center rounded-full text-sb-ink hover:bg-sb-well md:hidden"
          >
            {menuOpen ? <X aria-hidden="true" className="size-5" /> : <Menu aria-hidden="true" className="size-5" />}
          </button>
          <Link href="/" data-testid="nav-store-link" className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 md:flex-none">
            <span style={brandFilter} aria-hidden="true" dangerouslySetInnerHTML={{ __html: logoSvg }} className="box-content h-6 w-5 shrink-0 rounded-lg bg-white px-1 py-0.5 ring-1 ring-sb-line [&>svg]:block [&>svg]:h-full [&>svg]:w-full" />
            <span className="min-w-0 truncate font-sb-display text-lg font-semibold leading-none  sm:text-xl">{brandName}</span>
          </Link>
          <nav className="ml-4 hidden md:block" aria-label="Primary navigation">
            <Track>
              {primaryLinks.map(link => <Link key={link.href} href={link.href} aria-current={isCurrent(link.href) ? 'page' : undefined} className={pillClass('flat', 'sm')}>{link.label}</Link>)}
            </Track>
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {authenticated ? (
              <>
                <Link href="/account/profile" className="hidden min-h-11 items-center gap-2 rounded-xl px-3 py-1.5 tabular-nums text-xs text-sb-mute hover:bg-sb-well hover:text-sb-ink sm:inline-flex">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-sb-win" />{accountReference ?? 'Account'}
                </Link>
                <button
                  type="button"
                  aria-label={signingOut ? 'Signing out' : 'Sign out'}
                  onClick={signOut}
                  disabled={signingOut}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3.5 text-sm font-semibold text-sb-ink ring-1 ring-sb-line hover:bg-sb-well disabled:cursor-wait disabled:opacity-60"
                >
                  <LogOut aria-hidden="true" className="size-4" />
                  <span className="hidden sm:inline">{signingOut ? 'Signing out…' : 'Sign out'}</span>
                </button>
              </>
            ) : (
              <Link href="/account/auth" className={cn(pillClass('raised', 'sm'), 'min-h-11 border-sb-night bg-sb-night text-white hover:bg-sb-board')}>Sign in</Link>
            )}
          </div>
          <nav id="customer-navigation" hidden={!menuOpen} className="w-full border-t border-sb-line pb-2 pt-3 md:hidden" aria-label="Mobile navigation">
            {[{ label: 'Browse', links: [{ href: '/', label: 'Live & upcoming', key: 'board' }, { href: '/sports', label: 'Sports', key: 'sports' }, { href: '/promotions', label: 'Promotions', key: 'offers' }, { href: '/rules', label: 'Rules and terms', key: 'rules' }] }, { label: 'Account', links: accountLinks }].map(group => <div key={group.label} className="mt-1 first:mt-0">
              <p className="px-4 pb-1 pt-2 text-xs font-semibold  text-sb-mute">{group.label}</p>
              <div className="grid grid-cols-2 gap-1">
                {group.links.map(link => <Link key={link.key} onClick={() => setMenuOpen(false)} aria-current={isCurrent(link.href) ? 'page' : undefined} className="flex min-h-11 items-center rounded-xl px-4 text-sm text-sb-ink hover:bg-sb-well aria-[current=page]:bg-sb-well aria-[current=page]:font-semibold" href={link.href}>{link.label}</Link>)}
              </div>
            </div>)}
          </nav>
        </div>
        </header>

      {current ? (
        <div className="mx-auto grid w-full max-w-6xl flex-1 content-start gap-6 px-4 py-6 md:grid-cols-[200px_minmax(0,1fr)] md:gap-10 md:py-10">
          <nav aria-label="Account sections" className="min-w-0">
            <div className="sb-scroll -mx-4 px-4 md:mx-0 md:px-0">
              <div className="flex max-w-full overflow-x-auto border-b border-sb-line [scrollbar-width:thin] md:flex-col md:overflow-visible md:border-b-0 md:border-t md:[&>*]:justify-start">
                {accountLinks.map(link => {
                  const Icon = link.icon
                  const active = current === link.key
                  return <Link
                    key={link.key}
                    href={link.href}
                    aria-current={active ? 'page' : undefined}
                    className={cn(pillClass('flat', 'sm'), 'shrink-0 whitespace-nowrap md:justify-start md:px-3.5')}
                  >
                    <Icon aria-hidden="true" />{link.label}
                  </Link>
                })}
              </div>
            </div>
          </nav>
          <main id="main-content" className="min-w-0">{closed ? <ClosedState /> : children}</main>
        </div>
      ) : <main id="main-content" className="flex-1">{closed ? <div className="mx-auto w-full max-w-3xl px-4 py-6"><ClosedState /></div> : children}</main>}

      <footer className="border-t border-sb-line bg-white px-4 py-6 text-xs text-sb-mute">
        <div className="mx-auto flex max-w-[1560px] flex-col gap-3 sm:flex-row sm:items-center sm:justify-between lg:px-2">
          <p>{ageLine}</p>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <Link href="/rules" className="inline-flex min-h-11 items-center hover:text-sb-ink">Rules and terms</Link>
            <Link href="/account/responsible-play" className="inline-flex min-h-11 items-center hover:text-sb-ink">Safer play</Link>
            <Link href="/account/disputes" className="inline-flex min-h-11 items-center hover:text-sb-ink">Support</Link>
            <a className="inline-flex min-h-11 items-center hover:text-sb-ink" href="https://www.ncpgambling.org/help-treatment/" target="_blank" rel="noreferrer">Independent help</a>
          </div>
        </div>
      </footer>
    </div>
  )
}

function ClosedState() {
  return <>
    <ClosedPanel />
    <div className="mt-4"><Track label="Independent help"><a href="https://www.ncpgambling.org/help-treatment/" target="_blank" rel="noreferrer" className={pillClass('raised', 'sm')}>NCPG help and treatment</a><a href="https://www.gamblersanonymous.org/" target="_blank" rel="noreferrer" className={pillClass('raised', 'sm')}>Gamblers Anonymous</a></Track></div>
  </>
}

export const customerAccountLinks = accountLinks
