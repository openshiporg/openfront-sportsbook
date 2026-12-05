/**
 * The outcome a settled bet is recorded and shown under.
 *
 * Leg grades say how each pick went; the bet's outcome is what happened to the money. A parlay with one
 * losing leg lost, even though its other legs won, so mixed leg grades alone never make a bet "partial".
 * - nothing paid: LOSS
 * - every leg graded the same: that grade (WIN, LOSS, PUSH, VOID, DEAD_HEAT)
 * - paid more than the stake: WIN (e.g. a parlay with a void leg settles at the remaining legs' price)
 * - paid back exactly the stake: PUSH
 * - paid something, but less than the stake: PARTIAL (e.g. a system bet where some lines lost)
 */
export function combinationSettlementOutcome(legOutcomes: string[], stakeMinor: bigint, payoutMinor: bigint): string {
  if (payoutMinor === 0n) return 'LOSS'
  const distinct = [...new Set(legOutcomes)]
  if (distinct.length === 1) return distinct[0]
  if (payoutMinor > stakeMinor) return 'WIN'
  if (payoutMinor === stakeMinor) return 'PUSH'
  return 'PARTIAL'
}

/**
 * Settlements written before the rule above stored PARTIAL for any mixed parlay. Those rows are permanent
 * records and stay as written; this reads the stored outcome with the money it moved, so a lost parlay is
 * shown as a loss everywhere it is displayed.
 */
export function displaySettlementOutcome(outcome: string | null | undefined, stakeMinor: string | bigint | null | undefined, payoutMinor: string | bigint | null | undefined): string {
  const stored = String(outcome ?? '')
  if (stored !== 'PARTIAL' || payoutMinor === null || payoutMinor === undefined || stakeMinor === null || stakeMinor === undefined) return stored || 'UNKNOWN'
  let paid: bigint, stake: bigint
  try { paid = BigInt(payoutMinor); stake = BigInt(stakeMinor) } catch { return stored }
  if (paid === 0n) return 'LOSS'
  if (paid > stake) return 'WIN'
  if (paid === stake) return 'PUSH'
  return 'PARTIAL'
}
