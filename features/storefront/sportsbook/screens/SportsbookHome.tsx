'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Heart, RefreshCw, Search, X } from 'lucide-react'
import type { CatalogEvent, CatalogMarket, CatalogResponse, CatalogSelection, CustomerSessionSummary } from '@/features/sportsbook/customer/contracts'
import type { CombinationPlacementResponse, CombinationQuoteResponse } from '@/features/sportsbook/customer/combination-wagering'
import type { WagerStructure } from '@/features/sportsbook/domain/combination'
import { cn } from '@/lib/utils'
import { CustomerShell } from '../../customer/components/CustomerShell'
import { ClosedPanel, isClosedError } from '../../customer/components/AccountStates'
import { Dot, Pill, PillLink, Track, checkClass, fieldClass, pillClass } from '../../customer/components/kit'
import { betReference } from '@/features/sportsbook/domain/references'
import { placementOutcome, resolvePlacementIntent, type PlacementIntent } from '../placement-intent'
import { amountInputToMinor, currencyExponent, customerApi, CustomerApiError, combinedDecimalOdds, formatClock, formatMinor, formatOdds, formatStart, minorToAmountInput, partLabel, potentialReturnMinor, useCustomerResource, useHydrated, customerMessage, customerCopy } from '../../customer/lib/customer-api'

type Selected = { event: CatalogEvent; market: CatalogMarket; selection: CatalogSelection }
type FavoriteResponse = { favorites: Array<{ targetType: string; targetId: string }> }
type PromotionResponse = { promotions:Array<{id:string;name:string;type:string;eligibility:string}>; awards: Array<{ id: string; type: string; remainingMinor: string; currency: string; status: string; expiresAt: string }> }
const SLIP_KEY='sb-slip-v1'
const quickStakes=[5,10,25,50]
type SlipState = 'IDLE' | 'QUOTING' | 'QUOTED' | 'PLACING' | 'ACCEPTED' | 'PARTIALLY_ACCEPTED' | 'REJECTED' | 'REQUOTE_REQUIRED' | 'UNRESOLVED'
const structures: Array<{value:WagerStructure;label:string;minimum:number;help:string}>=[
 {value:'STRAIGHT',label:'Straight',minimum:1,help:'One selection'}, {value:'PARLAY',label:'Parlay',minimum:2,help:'All legs must qualify'},
 {value:'SYSTEM',label:'System',minimum:3,help:'Multiple combinations'}, {value:'ROUND_ROBIN',label:'Round robin',minimum:3,help:'Generated parlays'},
]
// Customer-facing names for a price that isn't open. STALE means no fresh feed update, shown as a pause rather than a fault.
const stateLabel:Record<string,string>={OPEN:'Open',SUSPENDED:'Suspended',STALE:'Paused',CLOSED:'Closed'}
const errorCopy:Record<string,string>={UNSUPPORTED_SETTLEMENT_STRUCTURE:'This bet type is not available right now.',PROMOTION_SETTLEMENT_UNSUPPORTED:'This promotion is not available right now.',CORRELATED_SELECTIONS_DENIED:'These selections are from the same event and can’t be combined.',TEASER_RULE_UNAVAILABLE:'These selections do not have approved teaser lines and pricing.',MAX_PAYOUT_EXCEEDED:'This bet would exceed the maximum payout. Lower the stake or remove a selection.',QUOTE_EXPIRED:'The quote expired. Request current terms.',PRICE_OR_MARKET_CHANGED:'A price changed or a market was suspended. Get a new quote.',INSUFFICIENT_FUNDS:'Available cash or selected bonus funds are below the accepted stake.',LIMIT_EXCEEDED:'The accepted stake exceeds an active safer-play limit.',STAKE_LIMIT_EXCEEDED:'This wager would exceed the active stake limit.',LOSS_LIMIT_REACHED:'Betting is paused because you have reached your net-loss limit.',LOSS_LIMIT_EVIDENCE_UNAVAILABLE:'Betting is paused while your net-loss total is confirmed. Try again shortly.',LIMIT_UNAVAILABLE:'Betting is paused while your limits are checked. Try again shortly.',SESSION_LIMIT_REACHED:'Betting is paused because this session has reached your session-time limit.',SELF_EXCLUDED:'Wagering is unavailable while self-exclusion is active.',AFFORDABILITY_REVIEW:'Wagering is paused for an affordability review.',BONUS_UNAVAILABLE:'The selected restricted award cannot fund this wager.'}

export function SportsbookHome({initialSport,initialCompetition,initialEventId,initialEventName,initialEventCompetition,initialCatalog}:{initialCatalog?:CatalogResponse|null;initialSport?:string;initialCompetition?:string;initialEventId?:string;initialEventName?:string;initialEventCompetition?:string}={}) {
 const session=useCustomerResource<CustomerSessionSummary>('/api/sportsbook/session'),signedIn=Boolean(session.data?.authenticated),favorites=useCustomerResource<FavoriteResponse>(signedIn?'/api/sportsbook/favorites':null),promotions=useCustomerResource<PromotionResponse>(signedIn?'/api/sportsbook/promotions':null)
 const[selected,setSelected]=useState<Selected[]>([]),[stake,setStake]=useState('10.00'),[structure,setStructure]=useState<WagerStructure>('STRAIGHT'),[systemSize,setSystemSize]=useState(2),[priceConsent,setPriceConsent]=useState('EXACT'),[allowPartial,setAllowPartial]=useState(false),[bonusAwardId,setBonusAwardId]=useState(''),[quote,setQuote]=useState<CombinationQuoteResponse|null>(null),[slipState,setSlipState]=useState<SlipState>('IDLE'),[message,setMessage]=useState(''),[receipt,setReceipt]=useState<CombinationPlacementResponse|null>(null),[placeKey,setPlaceKey]=useState(''),[query,setQuery]=useState(''),[competition,setCompetition]=useState(initialCompetition??'All'),[view,setView]=useState<'ALL'|'LIVE'|'FAVORITES'>('ALL'),[now,setNow]=useState(Date.now())
 const pendingPlacement=useRef<PlacementIntent|null>(null),placementSending=useRef(false)
 const[placementLocked,setPlacementLocked]=useState(false)
 const quoteGeneration=useRef(0)
 const[slipInView,setSlipInView]=useState(false)
 useEffect(()=>{const el=document.getElementById('bet-slip');if(!el||typeof IntersectionObserver==='undefined')return;const observer=new IntersectionObserver(entries=>setSlipInView(entries.some(entry=>entry.isIntersecting)),{threshold:0.05});observer.observe(el);return()=>observer.disconnect()})
 // Filters, search and paging run in the catalog query itself, before the page limit (never over a truncated subset).
 const[sport,setSport]=useState(initialSport??'All'),[debouncedQuery,setDebouncedQuery]=useState(''),[cursors,setCursors]=useState<string[]>([])
 useEffect(()=>{const timer=window.setTimeout(()=>setDebouncedQuery(query.trim()),300);return()=>window.clearTimeout(timer)},[query])
 useEffect(()=>{setCursors([])},[sport,competition,debouncedQuery,view])
 const favoriteIdList=useMemo(()=>(favorites.data?.favorites??[]).filter(item=>item.targetType==='EVENT').map(item=>item.targetId).slice(0,100).join(','),[favorites.data])
 const catalogPath=useMemo(()=>{const params=new URLSearchParams();if(initialEventId)params.set('event',initialEventId);if(sport!=='All')params.set('sport',sport);if(competition!=='All')params.set('competition',competition);if(debouncedQuery)params.set('q',debouncedQuery);if(view==='LIVE')params.set('live','1');if(view==='FAVORITES')params.set('ids',favoriteIdList);const cursor=cursors[cursors.length-1];if(cursor)params.set('cursor',cursor);const search=params.toString();return`/api/sportsbook/catalog${search?`?${search}`:''}`},[competition,cursors,debouncedQuery,favoriteIdList,initialEventId,sport,view])
 // The server sends the first board with the page; after that prices refresh quietly every 10 seconds (not while a bet is being placed).
 const catalog=useCustomerResource<CatalogResponse>(catalogPath,{initialData:initialCatalog,pollMs:10000,paused:placementLocked})
 const hydrated=useHydrated()
 useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),30000);return()=>window.clearInterval(timer)},[])
 // The newest price and state of every pick on the board, so the slip never shows a price the board has moved off.
 const board=useMemo(()=>{const map=new Map<string,Selected>();for(const event of catalog.data?.events??[])for(const market of event.markets)for(const selection of market.selections)map.set(selection.selectionId,{event,market,selection});return map},[catalog.data])
 const lastOdds=useRef(new Map<string,string>())
 const[moves,setMoves]=useState<Record<string,'up'|'down'>>({})
 useEffect(()=>{const next:Record<string,'up'|'down'>={};for(const[id,item]of board){const before=lastOdds.current.get(id),after=item.selection.decimalOdds;if(before&&after&&before!==after&&Number(before)!==Number(after))next[id]=Number(after)>Number(before)?'up':'down';if(after)lastOdds.current.set(id,after)}if(Object.keys(next).length===0)return;setMoves(current=>({...current,...next}));/* Each mark clears itself after 8 seconds, whatever the board does meanwhile. */window.setTimeout(()=>setMoves(current=>Object.fromEntries(Object.entries(current).filter(([id,direction])=>next[id]!==direction))),8000)},[board])
 // Picks and stake survive sign-in and a reload (this tab only). An accepted bet clears them.
 const[slipRestored,setSlipRestored]=useState(false)
 useEffect(()=>{try{const saved=JSON.parse(window.sessionStorage.getItem(SLIP_KEY)??'null');if(saved&&Array.isArray(saved.selected)&&saved.selected.length<=12&&saved.selected.every((item:Selected)=>item?.event?.eventId&&item?.market?.marketId&&item?.selection?.selectionId)){setSelected(saved.selected);if(typeof saved.stake==='string'&&/^\d{0,6}(\.\d{0,2})?$/.test(saved.stake))setStake(saved.stake)}}catch{/* nothing saved */}setSlipRestored(true)},[])
 const accepted=Boolean(receipt?.accepted)
 useEffect(()=>{if(!slipRestored)return;try{if(accepted||selected.length===0)window.sessionStorage.removeItem(SLIP_KEY);else window.sessionStorage.setItem(SLIP_KEY,JSON.stringify({selected,stake}))}catch{/* storage unavailable */}},[accepted,selected,slipRestored,stake])
 useEffect(()=>{if(!quote)return;const timer=window.setInterval(()=>setNow(Date.now()),1000);return()=>window.clearInterval(timer)},[quote])
 const favoriteIds=useMemo(()=>new Set(favorites.data?.favorites.map(item=>item.targetId)??[]),[favorites.data])
 const sportNames=useMemo(()=>new Map((catalog.data?.facets.sports??[]).map(item=>[item.key,item.name])),[catalog.data])
 const sports=useMemo(()=>['All',...sportNames.keys(),...(sport!=='All'&&!sportNames.has(sport)?[sport]:[])],[sport,sportNames])
 const competitions=useMemo(()=>['All',...new Set((catalog.data?.facets.competitions??[]).filter(item=>sport==='All'||item.sportKey===sport).map(item=>item.name)),...(competition!=='All'&&!(catalog.data?.facets.competitions??[]).some(item=>item.name===competition)?[competition]:[])],[catalog.data,competition,sport])
 const events=useMemo(()=>catalog.error||(view==='FAVORITES'&&favorites.error)?[]:(catalog.data?.events??[]),[catalog.data,catalog.error,favorites.error,view])
 const stakeMinor=amountInputToMinor(stake,currencyExponent(session.data?.currency??catalog.data?.currency??'',session.data?.currencyExponent)),quoteSeconds=quote?Math.max(0,Math.ceil((new Date(quote.expiresAt).getTime()-now)/1000)):0
 const eligibleStructures=structures.filter(item=>selected.length>=item.minimum&&(item.value!=='STRAIGHT'||selected.length===1))
 useEffect(()=>{if(selected.length===1&&structure!=='STRAIGHT')setStructure('STRAIGHT');if(selected.length>1&&structure==='STRAIGHT')setStructure('PARLAY')},[selected.length,structure])
 function resetQuote(){if(pendingPlacement.current)return;quoteGeneration.current++;setQuote(null);setReceipt(null);setSlipState('IDLE');setMessage('');setPlaceKey('')}
 function choose(event:CatalogEvent,market:CatalogMarket,selection:CatalogSelection){if(pendingPlacement.current||selection.state!=='OPEN'||market.state!=='OPEN')return;setSelected(current=>{const exists=current.some(item=>item.selection.selectionId===selection.selectionId);if(exists)return current.filter(item=>item.selection.selectionId!==selection.selectionId);if(current.length>=12){setMessage('A bet slip supports at most 12 distinct legs.');return current}return[...current,{event,market,selection}]});resetQuote()}
 function remove(id:string){if(pendingPlacement.current)return;setSelected(current=>current.filter(item=>item.selection.selectionId!==id));resetQuote()}
 async function toggleFavorite(eventId:string){if(!session.data?.authenticated){window.location.assign('/account/auth');return}const favorite=!favoriteIds.has(eventId);await customerApi('/api/sportsbook/favorites',{method:'PUT',body:JSON.stringify({targetType:'EVENT',targetId:eventId,favorite})});favorites.reload()}
 async function requestQuote(){if(pendingPlacement.current)return;if(!session.data?.authenticated){setMessage('Sign in or create an account first.');return}if(!stakeMinor||selected.length===0){setMessage('Choose at least one selection and enter a stake.');return}if(session.data.kycStatus!=='APPROVED'){setMessage('Confirm your details on your profile before your first bet.');return}if(session.data.geoStatus!=='ALLOW'){setMessage('Confirm where you are on your profile before you bet today.');return}
  // The quote is bound to the exact draft it was requested for; any edit while pricing discards the late response.
  const generation=++quoteGeneration.current
  setSlipState('QUOTING');setMessage('');try{const result=await customerApi<CombinationQuoteResponse>('/api/sportsbook/quote-combination',{method:'POST',body:JSON.stringify({selectionIds:selected.map(item=>item.selection.selectionId),structure,stakeMinor,systemSize,priceChangeConsent:priceConsent})});if(generation!==quoteGeneration.current)return;setQuote(result);setPlaceKey(`combination_${crypto.randomUUID()}`);setNow(Date.now());setSlipState('QUOTED')}catch(error){if(generation!==quoteGeneration.current)return;const code=error instanceof CustomerApiError?error.code:'REQUEST_FAILED',cur=session.data?.currency??catalog.data?.currency??'',most=error instanceof CustomerApiError&&typeof error.payload.maxStakeMinor==='string'?error.payload.maxStakeMinor:'';/* Stake refusals say what to change: the most one bet can stake, or the least. */setMessage(code==='MAX_STAKE_EXCEEDED'?(most?`The most you can stake on one bet is ${formatMinor(most,cur,session.data?.currencyExponent)}. Lower the stake.`:'That stake is above the most one bet can take. Lower the stake.'):code==='INVALID_STAKE'?`Enter a stake of at least ${formatMinor('100',cur,session.data?.currencyExponent)}.`:errorCopy[code]??customerMessage(error,'No quote is available for this slip right now.'));setSlipState('REJECTED')}}
 function receivePlacement(result:CombinationPlacementResponse){pendingPlacement.current=null;setPlacementLocked(false);setReceipt(result);setSlipState(result.accepted?(result.state==='PARTIALLY_ACCEPTED'?'PARTIALLY_ACCEPTED':'ACCEPTED'):'REJECTED');setMessage(result.accepted?'':`${errorCopy[result.rejectionCode??'']??customerCopy[result.rejectionCode??'']??'Bet not accepted.'} No stake was taken.`);session.reload();promotions.reload()}
 async function place(){
  if(!quote||!placeKey||placementSending.current)return
  if(!pendingPlacement.current&&quoteSeconds===0){resetQuote();setMessage('The quote expired. Request current terms.');return}
  const intent=resolvePlacementIntent(pendingPlacement.current,{quoteId:quote.quoteId,idempotencyKey:placeKey,allowPartial,bonusAwardId})
  pendingPlacement.current=intent;placementSending.current=true;setPlacementLocked(true);setSlipState('PLACING');setMessage('')
  try{
   const response=await customerApi<CombinationPlacementResponse>('/api/sportsbook/wager-combination',{method:'POST',body:intent.body})
   const result=placementOutcome(response)
   if(!result)throw new Error('PLACEMENT_OUTCOME_UNCONFIRMED')
   receivePlacement(result)
  }catch(error){
   const result=error instanceof CustomerApiError?placementOutcome(error.payload):null
   if(result)receivePlacement(result)
   else{setSlipState('UNRESOLVED');setMessage('We couldn’t confirm this bet. Retry the same bet (even if the quote expired) or check My bets before placing another one.')}
  }finally{placementSending.current=false}
 }

 const currency=quote?.currency??session.data?.currency??catalog.data?.currency??'USD'
 const closed=isClosedError(catalog.error)
 const activeAwards=(Array.isArray(promotions.data?.awards)?promotions.data.awards:[]).filter(award=>['AWARDED','ACTIVE'].includes(award.status)&&BigInt(award.remainingMinor)>0n)
 const slip=selected.map(item=>board.get(item.selection.selectionId)??item)
 const exponent=currencyExponent(currency,session.data?.currencyExponent)
 const estimateOdds=!quote&&['STRAIGHT','PARLAY'].includes(structure)&&slip.every(item=>item.selection.state==='OPEN'&&item.market.state==='OPEN')?combinedDecimalOdds(slip.map(item=>item.selection.decimalOdds)):null
 const estimateReturn=estimateOdds&&stakeMinor?potentialReturnMinor(stakeMinor,estimateOdds):null
 const sportLabel=(item:string)=>item==='All'?'All sports':sportNames.get(item)??item
 const pickSport=(item:string)=>{setSport(item);setCompetition('All')}

 return <CustomerShell authenticated={Boolean(session.data?.authenticated)} accountReference={session.data?.accountReference}><div className="mx-auto grid max-w-[1560px] grid-cols-1 gap-6 px-4 py-5 pb-28 sm:py-6 xl:grid-cols-[208px_minmax(0,1fr)_380px] xl:px-6 xl:pb-8">
  <aside className="hidden xl:block" aria-label="Catalog navigation">
   <div className="sticky top-24 space-y-6">
    <div><Link href="/sports" className="mb-2 block px-3 text-xs font-semibold  text-sb-mute hover:text-sb-ink">Sports</Link><div className="flex flex-col border-t border-sb-line [&>*]:justify-start">{sports.map(item=><button key={item} type="button" aria-pressed={sport===item} onClick={()=>pickSport(item)} className={cn(pillClass('flat','sm'),'justify-start px-3.5')}>{sportLabel(item)}</button>)}</div></div>
    {competitions.length>1&&<div><p className="mb-2 px-3 text-xs font-semibold  text-sb-mute">Competitions</p><div className="flex flex-col gap-0.5">{competitions.map(item=><button key={item} type="button" aria-pressed={competition===item} onClick={()=>setCompetition(item)} className="min-h-9 truncate rounded-xl px-3.5 text-left text-sm text-sb-mute hover:text-sb-ink aria-pressed:font-semibold aria-pressed:text-sb-ink">{item==='All'?'All competitions':item}</button>)}</div></div>}
   </div>
  </aside>

  <section className="min-w-0" aria-labelledby="events-heading">
   <div className="pb-2">
    <div className="flex flex-wrap items-end justify-between gap-3">
     <div className="min-w-0">
      <h1 id="events-heading" className="break-words font-sb-display text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">{catalog.data&&catalog.data.liveCount>0&&<Dot tone="live" className="size-2.5 align-[0.2em]" />}{initialEventId?(initialEventName??'Event'):view==='LIVE'?'Live now':view==='FAVORITES'?'Favorites':competition!=='All'?competition:sport!=='All'?sportLabel(sport):'Live & upcoming'}</h1>
      <p className="mt-2 text-sm text-sb-mute">{initialEventId&&initialEventCompetition?<>{initialEventCompetition} · </>:null}{catalog.data?<>{catalog.data.liveCount} live · {catalog.data.total} event{catalog.data.total===1?'':'s'} {hydrated&&<> · Prices as of {new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit',second:'2-digit'}).format(new Date(catalog.data.generatedAt))}</>}</>:closed?'Board closed':'Loading prices'}</p>
     </div>
     {session.data?.authenticated&&<div className="text-right"><p className="text-xs font-semibold text-sb-mute">Cash</p><p className="tabular-nums text-2xl font-semibold text-sb-ink">{formatMinor(session.data.availableMinor??'0',session.data.currency??catalog.data?.currency??'USD')}</p></div>}
    </div>
    {!closed&&<div className="mt-5 grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto]">
     <label className="relative block"><Search aria-hidden="true" className="absolute left-4 top-1/2 size-4 -translate-y-1/2 text-sb-mute"/><span className="sr-only">Search catalog</span><input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Teams, leagues, markets" className="min-h-11 w-full rounded-xl bg-white pl-11 pr-4 text-base text-sb-ink md:text-sm ring-1 ring-inset ring-sb-line placeholder:text-sb-mute/70"/></label>
     <Track label="Catalog view">{(['ALL','LIVE','FAVORITES'] as const).map(item=><button key={item} type="button" aria-pressed={view===item} onClick={()=>setView(item)} className={pillClass('flat','sm')}>{item==='LIVE'&&<Dot tone="live" className="mr-0" />}{item==='ALL'?'All':item==='LIVE'?'Live':'Favorites'}</button>)}</Track>
    </div>}
   </div>

   {!closed&&<div className="mt-4 space-y-2 xl:hidden">
    <div className="sb-scroll -mx-4 px-4"><Track label="Sport">{sports.map(item=><button key={item} type="button" aria-pressed={sport===item} onClick={()=>pickSport(item)} className={cn(pillClass('flat','sm'),'shrink-0')}>{sportLabel(item)}</button>)}</Track></div>
    {competitions.length>1&&<div className="sb-scroll -mx-4 px-4"><Track label="Competition">{competitions.map(item=><button key={item} type="button" aria-pressed={competition===item} onClick={()=>setCompetition(item)} className={cn(pillClass('flat','sm'),'shrink-0')}>{item==='All'?'All competitions':item}</button>)}</Track></div>}
   </div>}

   {closed?<ClosedPanel coupon/>:<>
   {catalog.loading&&!catalog.data&&<div role="status" className="mt-4 space-y-3">{[0,1,2].map(i=><div key={i} className="h-32 animate-pulse border-t border-sb-line bg-sb-well/60 motion-reduce:animate-none"/>)}<span className="sr-only">Loading events…</span></div>}
   {catalog.error&&<div role="alert" className="mt-4 rounded-xl bg-red-50 p-5 text-sm text-red-950 ring-1 ring-red-200"><p className="font-semibold"><Dot tone="alert"/>Prices unavailable</p><div className="mt-3"><Track><Pill size="sm" onClick={catalog.reload}><RefreshCw aria-hidden="true"/>Retry</Pill></Track></div></div>}
   {!catalog.loading&&!catalog.error&&events.length===0&&<p className="mt-5 border-t border-sb-line py-10 text-sm text-sb-mute">{view==='FAVORITES'&&favorites.error?'Favorites unavailable.':view==='FAVORITES'?'No favorite events.':view==='LIVE'?'Nothing live.':'No events.'}</p>}
   </>}

   <div className="mt-5 border-b border-sb-line">{events.map(event=>{const live=event.state==='LIVE',favorite=favoriteIds.has(event.eventId);return <article key={event.eventId} className="border-t border-sb-ink/80 pb-2">
    <header className="flex items-start justify-between gap-3 pb-2 pt-4">
     <div className="min-w-0">
      <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
       <Link href={`/sports/${encodeURIComponent(event.sportKey)}/${encodeURIComponent(event.competitionSlug)}`} className="-my-3.5 inline-block truncate py-3.5 font-semibold text-sb-mute hover:text-sb-ink md:my-0 md:py-0">{event.competition}</Link>
       <span className={cn('tabular-nums ',live?'font-semibold text-sb-live':'text-sb-mute')}>{live?`LIVE${event.livePhase?` ${event.livePhase}`:''}${event.clockSeconds!=null?` · ${formatClock(event.clockSeconds)}`:''}`:hydrated?formatStart(event.startsAt,now):''}</span>
      </p>
      <h2 className={cn('mt-1.5 break-words font-sb-display text-lg font-semibold leading-tight',initialEventId&&'sr-only')}><Link href={`/events/${event.eventId}`} className="-my-3 inline-block py-3 hover:text-sb-brand md:my-0 md:inline md:py-0">{live&&<Dot tone="live"/>}{event.name}</Link></h2>
     </div>
     <button type="button" aria-label={`${favorite?'Remove':'Add'} ${event.name} favorite`} aria-pressed={favorite} onClick={()=>toggleFavorite(event.eventId)} className="-mr-1 grid size-11 shrink-0 place-items-center rounded-xl hover:bg-sb-well"><Heart className={cn('size-4',favorite?'fill-sb-live text-sb-live':'text-sb-mute')}/></button>
    </header>
    <div className="divide-y divide-sb-line">{event.markets.map(market=><section key={market.marketId} className="grid gap-2 py-2.5 md:grid-cols-[180px_minmax(0,1fr)] md:items-center">
     <p className="text-sm font-semibold">{market.state!=='OPEN'&&<Dot tone="wait"/>}{market.name}{(market.state!=='OPEN'||live)&&<span className={cn('ml-2 tabular-nums text-xs font-normal',market.state==='OPEN'?'text-sb-live':'text-sb-mute')}>{market.state==='OPEN'?'In-play':stateLabel[market.state]}</span>}</p>
     <div className={cn('grid gap-2',market.selections.length===2?'grid-cols-2':'grid-cols-1 min-[360px]:grid-cols-3')}>{market.selections.map(selection=>{const active=selected.some(item=>item.selection.selectionId===selection.selectionId),disabled=placementLocked||selection.state!=='OPEN'||market.state!=='OPEN';return <button key={selection.selectionId} type="button" onClick={()=>choose(event,market,selection)} disabled={disabled} aria-pressed={active} aria-label={`${selection.label}, odds ${selection.decimalOdds?formatOdds(selection.decimalOdds):'unavailable'}, ${stateLabel[selection.state]}`} className={cn('flex min-h-12 min-w-0 gap-2 rounded-md border px-3 text-left transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45',market.selections.length===2?'items-center justify-between':'flex-col items-start justify-center py-2 min-[360px]:gap-0.5',active?'border-sb-brand bg-sb-soft text-sb-ink':'border-sb-line bg-sb-card hover:bg-sb-well')}><span className={cn('min-w-0 break-words text-xs font-medium','text-sb-mute')}>{selection.label}</span><span className={cn('inline-flex shrink-0 items-center gap-1 tabular-nums text-base font-semibold',moves[selection.selectionId]==='up'?'text-sb-win':moves[selection.selectionId]==='down'?'text-sb-live':'text-sb-ink')}>{selection.state==='OPEN'&&moves[selection.selectionId]==='up'&&<ArrowUp aria-label="Price went up" className="size-3.5"/>}{selection.state==='OPEN'&&moves[selection.selectionId]==='down'&&<ArrowDown aria-label="Price went down" className="size-3.5"/>}{selection.state==='OPEN'?formatOdds(selection.decimalOdds):stateLabel[selection.state]}</span></button>})}</div>
    </section>)}</div>
   </article>})}</div>
   {catalog.data&&(cursors.length>0||catalog.data.nextCursor)&&<nav aria-label="Event pages" className="mt-4 flex items-center justify-between gap-3"><Track><Pill size="sm" disabled={cursors.length===0||catalog.loading} onClick={()=>setCursors(current=>current.slice(0,-1))}>Previous</Pill><Pill size="sm" disabled={!catalog.data.nextCursor||catalog.loading} onClick={()=>{const next=catalog.data?.nextCursor;if(next)setCursors(current=>[...current,next])}}>Next</Pill></Track><span className="tabular-nums text-xs  text-sb-mute">{catalog.data.total} event{catalog.data.total===1?'':'s'}</span></nav>}
  </section>

  <aside id="bet-slip" className="min-w-0 scroll-mt-24 scroll-mb-24 xl:sticky xl:top-24 xl:h-fit" aria-label="Bet slip">
   <div className="overflow-hidden rounded-md bg-sb-card ring-1 ring-sb-line">
    <div className="flex items-center justify-between gap-3 border-b border-sb-line px-5 py-4">
     <p className="font-sb-display text-lg font-semibold leading-none">Bet slip<span className="ml-2 tabular-nums text-sm font-normal  text-sb-mute">{selected.length}</span></p>
     {selected.length>0&&<button type="button" aria-label="Clear bet slip" disabled={placementLocked} onClick={()=>{if(pendingPlacement.current)return;setSelected([]);resetQuote()}} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-sb-mute ring-1 ring-sb-line md:min-h-9 hover:bg-sb-well hover:text-sb-ink disabled:opacity-50"><X className="size-3.5"/>Clear</button>}
    </div>
    {selected.length===0?<p className="px-5 py-10 text-center text-sm text-sb-mute">{closed?'The slip opens when the board does.':'Pick a price to add it here.'}</p>:<>
     <ol className="max-h-72 divide-y divide-sb-line overflow-y-auto px-5">{slip.map(item=><li key={item.selection.selectionId} className="flex items-start justify-between gap-3 py-3">
      <div className="min-w-0"><p className="break-words text-sm font-semibold">{item.event.state==='LIVE'&&<Dot tone="live"/>}{item.selection.label}</p><p className="mt-0.5 truncate text-xs text-sb-mute">{item.market.name} · {item.event.name}</p></div>
      <div className="flex shrink-0 items-center gap-1"><span className={cn('tabular-nums text-base font-semibold',(item.selection.state!=='OPEN'||item.market.state!=='OPEN')&&'text-sm text-sb-mute')}>{item.selection.state!=='OPEN'?stateLabel[item.selection.state]:item.market.state!=='OPEN'?stateLabel[item.market.state]:formatOdds(item.selection.decimalOdds)}</span><button type="button" aria-label={`Remove ${item.selection.label}`} disabled={placementLocked} onClick={()=>remove(item.selection.selectionId)} className="grid size-11 place-items-center rounded-xl text-sb-mute hover:bg-sb-well hover:text-sb-ink disabled:opacity-50"><X className="size-3.5"/></button></div>
     </li>)}</ol>
     <div className="sb-tear mx-0 mt-1"/>
     <div className="px-5 pb-5 pt-4">
      <fieldset disabled={placementLocked} className="space-y-4 disabled:opacity-60"><legend className="sr-only">Bet options</legend>
       {eligibleStructures.length>1&&<div><p className="mb-1.5 text-xs font-semibold  text-sb-mute">Bet type</p><Track block label="Bet type">{eligibleStructures.map(item=><button key={item.value} type="button" aria-pressed={structure===item.value} onClick={()=>{setStructure(item.value);resetQuote()}} className={pillClass('flat','sm')}>{item.label}</button>)}</Track></div>}
       <div className="grid grid-cols-2 gap-3">
        {['SYSTEM','ROUND_ROBIN'].includes(structure)?<label className="grid gap-1.5 text-xs font-semibold  text-sb-mute">Combination size<select value={systemSize} onChange={e=>{setSystemSize(Number(e.target.value));resetQuote()}} className={fieldClass}>{Array.from({length:Math.max(1,selected.length-1)},(_,i)=>i+2).filter(n=>n<=selected.length).map(n=><option key={n}>{n}</option>)}</select></label>:<label className="grid gap-1.5 text-xs font-semibold  text-sb-mute">Price changes<select value={priceConsent} onChange={e=>{setPriceConsent(e.target.value);resetQuote()}} className={fieldClass}><option value="EXACT">Exact only</option><option value="ACCEPT_BETTER">Better only</option><option value="ACCEPT_WITHIN_TOLERANCE">Within policy</option></select></label>}
        <label className="grid gap-1.5 text-xs font-semibold  text-sb-mute">Stake · {catalog.data?.currency??'—'}<input inputMode="decimal" value={stake} onChange={e=>{if(/^\d{0,6}(\.\d{0,2})?$/.test(e.target.value)){setStake(e.target.value);resetQuote()}}} className={cn(fieldClass,'text-right tabular-nums text-lg font-semibold ')}/></label>
       </div>
       <div className="grid grid-cols-4 gap-2" role="group" aria-label="Quick stake">{quickStakes.map(amount=>{const value=minorToAmountInput(String(BigInt(amount)*10n**BigInt(exponent)),exponent);return <button key={amount} type="button" aria-pressed={stake===value} onClick={()=>{setStake(value);resetQuote()}} className="min-h-11 rounded-md border border-sb-line bg-sb-card text-sm font-semibold tabular-nums hover:bg-sb-well aria-pressed:border-sb-brand aria-pressed:bg-sb-soft">{formatMinor(String(BigInt(amount)*10n**BigInt(exponent)),currency,exponent).replace(/\.0+$/,'')}</button>})}</div>
       {estimateOdds&&<div className="flex items-end justify-between gap-3 border-t border-sb-line pt-3"><span className="text-xs font-semibold text-sb-mute">{slip.length>1?`${slip.length} picks`:'Price'} @ {formatOdds(estimateOdds)}<span className="mt-0.5 block font-normal">Estimated return</span></span><span className="tabular-nums text-2xl font-semibold text-sb-ink">{estimateReturn?formatMinor(estimateReturn,currency,exponent):'—'}</span></div>}
       {promotions.data?.promotions?.some(item=>item.type==='ODDS_BOOST')&&<p className="text-xs text-sb-mute"><Dot tone="off"/>Odds boosts unavailable</p>}
       {activeAwards.length>0&&<label className="grid gap-1.5 text-xs font-semibold  text-sb-mute">Funding<select value={bonusAwardId} onChange={e=>{setBonusAwardId(e.target.value);resetQuote()}} className={fieldClass}><option value="">Cash wallet</option>{activeAwards.map(award=><option key={award.id} value={award.id}>{award.type.replaceAll('_',' ')} · {formatMinor(award.remainingMinor,award.currency)}</option>)}</select></label>}
       <label className="flex min-h-11 items-center gap-2.5 text-sm"><input type="checkbox" checked={allowPartial} onChange={e=>setAllowPartial(e.target.checked)} className={checkClass}/><span className="font-medium">Allow partial acceptance</span></label>
      </fieldset>

      {quote&&<div className="mt-4 border-t-2 border-sb-ink pt-3 text-sb-ink">
       <div className="flex items-center justify-between gap-3 text-xs"><span className="font-semibold  text-sb-mute">{structures.find(item=>item.value===quote.structure)?.label??'Bet'}{quote.parts.length>1?` · ${quote.parts.length} bets`:''}</span>{!receipt?.accepted&&<span className={cn('tabular-nums ',quoteSeconds<=5?'text-sb-live':'text-sb-mute')}><Dot tone={quoteSeconds>0?'win':'alert'}/>{quoteSeconds}s</span>}</div>
       <ul className="mt-3 space-y-1 tabular-nums text-xs text-sb-mute">{(receipt?.accepted&&receipt.acceptedParts?receipt.acceptedParts:quote.parts).map((part,_i,all)=><li key={part.index} className="flex justify-between gap-2"><span className="truncate">{partLabel(part.key,all.length)} · {formatMinor(part.stakeMinor,quote.currency)} @ {formatOdds(part.decimalOdds)}</span><span className="text-sb-ink">{formatMinor(part.potentialReturnMinor,quote.currency)}</span></li>)}</ul>
       <div className="mt-3 flex items-end justify-between gap-3 border-t border-sb-line pt-3"><span className="text-xs font-semibold  text-sb-mute">Potential return</span><span className="tabular-nums text-2xl font-semibold  text-sb-ink">{receipt?.accepted?formatMinor(receipt.potentialReturnMinor??'0',quote.currency):formatMinor(quote.potentialReturnMinor,quote.currency)}</span></div>
       {quote.liveDelayMs>0&&<p className="mt-2 text-xs text-sb-mute"><Dot tone="live"/>Live delay {quote.liveDelayMs/1000}s</p>}
      </div>}

      <div className="mt-4">{!session.data?.authenticated?<Track block><PillLink href="/account/auth" variant="primary" size="lg">Sign in to bet</PillLink></Track>:session.data.kycStatus!=='APPROVED'?<div><p className="mb-3 text-sm text-sb-mute">Confirm your details once before your first bet. It takes a minute.</p><Track block><PillLink href="/account/profile#confirm-details" variant="primary" size="lg">Confirm your details</PillLink></Track></div>:session.data.geoStatus!=='ALLOW'?<div><p className="mb-3 text-sm text-sb-mute">Confirm where you are. We ask once a day, before you bet.</p><Track block><PillLink href="/account/profile#confirm-location" variant="primary" size="lg">Confirm your location</PillLink></Track></div>:!quote||slipState==='REJECTED'?<Track block><Pill variant="primary" size="lg" onClick={requestQuote} disabled={slipState==='QUOTING'}>{slipState==='QUOTING'?'Getting quote…':'Get quote'}</Pill></Track>:!['ACCEPTED','PARTIALLY_ACCEPTED'].includes(slipState)&&<Track block><Pill variant="primary" size="lg" onClick={place} disabled={slipState==='PLACING'}>{slipState==='PLACING'?(quote.liveDelayMs?'Live bet delay…':'Placing bet…'):slipState==='UNRESOLVED'?'Retry original placement':quoteSeconds===0?'Quote expired · Requote':`Place bet · ${formatMinor(quote.stakeMinor??stakeMinor??'0',quote.currency)}`}</Pill></Track>}</div>

      {(slipState==='UNRESOLVED'||(receipt&&!receipt.accepted))&&<div className="mt-3 text-xs text-sb-mute">{receipt?.receiptId&&<p className="tabular-nums">Bet reference {betReference(receipt.receiptId)}</p>}<Link href="/account/bets" className="mt-1 inline-flex min-h-11 items-center font-semibold text-sb-ink underline underline-offset-4">Check My bets</Link></div>}
      {message&&<p role="alert" className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950 ring-1 ring-amber-200"><Dot tone="wait"/>{message}</p>}
      {receipt?.accepted&&<div role="status" aria-live="polite" className="mt-3 border-t border-sb-line pt-3 text-sm text-sb-ink">
       <p className="font-sb-display text-lg font-semibold"><Dot tone="win"/>{receipt.state==='PARTIALLY_ACCEPTED'?'Partially accepted':'Bet accepted'}</p>
       <dl className="mt-2 space-y-1 tabular-nums text-xs">
        <div className="flex justify-between gap-3"><dt>Stake</dt><dd>{formatMinor(receipt.acceptedStakeMinor??'',currency)}</dd></div>
        <div className="flex justify-between gap-3"><dt>Return</dt><dd>{formatMinor(receipt.potentialReturnMinor??'',currency)}</dd></div>
        {receipt.acceptedParts?.map((part,_i,all)=><div key={part.index} className="flex justify-between gap-3"><dt className="truncate">{partLabel(part.key,all.length)}</dt><dd>{formatMinor(part.stakeMinor,quote?.currency??'USD')} @ {formatOdds(part.decimalOdds)}</dd></div>)}
        {receipt.acceptedPrices?.length?<div className="flex justify-between gap-3"><dt>Prices</dt><dd className="text-right">{receipt.acceptedPrices.map(price=>`#${price.legIndex+1} ${formatOdds(price.decimalOdds)}${price.line?` (${price.line})`:''}`).join(' · ')}</dd></div>:null}
        {receipt.rejectedPartIndexes?.length?<div className="flex justify-between gap-3"><dt>Rejected parts</dt><dd>{receipt.rejectedPartIndexes.join(', ')}</dd></div>:null}
       </dl>
       <p className="mt-2 tabular-nums text-xs text-emerald-900/70">Bet reference {betReference(receipt.receiptId)}</p>
       <div className="mt-2 flex flex-wrap items-center gap-x-4"><Link href="/account/bets" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">Open My bets</Link><button type="button" onClick={()=>{setSelected([]);resetQuote()}} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">New bet</button></div>
      </div>}
     </div>
    </>}
   </div>
  </aside>

  {selected.length>0&&!slipInView&&<a href="#bet-slip" className="fixed inset-x-4 bottom-4 z-20 flex min-h-14 items-center justify-between gap-3 rounded-xl bg-sb-night px-5 text-white ring-1 ring-white/10 xl:hidden"><span className="font-sb-display text-lg font-semibold ">Bet slip <span className="tabular-nums text-sm font-normal text-white/80">{selected.length}</span></span><span className="tabular-nums text-sm text-white/80">{stakeMinor?formatMinor(stakeMinor,currency):'—'}{estimateReturn?` to return ${formatMinor(estimateReturn,currency,exponent)}`:''}</span></a>}
 </div></CustomerShell>
}
