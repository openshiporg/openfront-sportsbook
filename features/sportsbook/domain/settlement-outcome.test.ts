import { test } from 'node:test'
import assert from 'node:assert/strict'
import { combinationSettlementOutcome, displaySettlementOutcome } from './settlement-outcome'

test('a parlay with a losing leg is a loss, not partial', () => {
  assert.equal(combinationSettlementOutcome(['LOSS', 'WIN'], 500n, 0n), 'LOSS')
})

test('uniform leg grades keep their grade', () => {
  assert.equal(combinationSettlementOutcome(['WIN', 'WIN'], 500n, 1852n), 'WIN')
  assert.equal(combinationSettlementOutcome(['VOID', 'VOID'], 500n, 500n), 'VOID')
})

test('a parlay with a void leg that still pays more than the stake is a win', () => {
  assert.equal(combinationSettlementOutcome(['WIN', 'VOID'], 500n, 950n), 'WIN')
})

test('mixed grades returning exactly the stake read as a push', () => {
  assert.equal(combinationSettlementOutcome(['PUSH', 'VOID'], 500n, 500n), 'PUSH')
})

test('a return below the stake is partial', () => {
  assert.equal(combinationSettlementOutcome(['WIN', 'LOSS', 'WIN'], 1500n, 900n), 'PARTIAL')
})

test('stored PARTIAL rows read with the money they moved', () => {
  assert.equal(displaySettlementOutcome('PARTIAL', '500', '0'), 'LOSS')
  assert.equal(displaySettlementOutcome('PARTIAL', '500', '950'), 'WIN')
  assert.equal(displaySettlementOutcome('PARTIAL', '1500', '900'), 'PARTIAL')
  assert.equal(displaySettlementOutcome('WIN', '500', '950'), 'WIN')
  assert.equal(displaySettlementOutcome(null, '500', '0'), 'UNKNOWN')
})
