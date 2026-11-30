import assert from 'node:assert/strict'
import test from 'node:test'
import { checkLocation, evidenceInLicensedArea, usStateForZip } from './licensed-area'

const states = ['US-NJ', 'US-PA', 'US-NY']

test('a place outside the licensed countries is refused', () => {
  assert.equal(checkLocation(states, { countryCode: 'FR', postalCode: '75001' }), 'GEO_BLOCKED')
})

test('a state-licensed country needs the state, and the state must be licensed', () => {
  assert.equal(checkLocation(states, { countryCode: 'US', postalCode: '07030' }), 'REGION_REQUIRED')
  assert.equal(checkLocation(states, { countryCode: 'US', region: 'NJ', postalCode: '07030' }), null)
  assert.equal(checkLocation(states, { countryCode: 'US', region: 'CA', postalCode: '94105' }), 'GEO_BLOCKED')
})

test('a US ZIP code must belong to the declared state', () => {
  assert.equal(checkLocation(states, { countryCode: 'US', region: 'NJ', postalCode: '10001' }), 'POSTAL_REGION_MISMATCH')
  assert.equal(checkLocation(states, { countryCode: 'US', region: 'NY', postalCode: '10001' }), null)
  assert.equal(checkLocation(states, { countryCode: 'US', region: 'NJ', postalCode: 'ABC12' }), 'INVALID_LOCATION')
  assert.equal(usStateForZip('19103'), 'PA')
  assert.equal(usStateForZip('60601-1234'), 'IL')
})

test('a whole-country licence admits the country', () => {
  assert.equal(checkLocation(['GB'], { countryCode: 'GB', postalCode: 'SW1A 1AA' }), null)
})

test('a bare country beside its states does not open the whole country', () => {
  const live = ['US-NJ', 'US-PA', 'US']
  assert.equal(checkLocation(live, { countryCode: 'US', region: 'CA', postalCode: '94105' }), 'GEO_BLOCKED')
  assert.equal(checkLocation(live, { countryCode: 'US', postalCode: '94105' }), 'REGION_REQUIRED')
  assert.equal(checkLocation(live, { countryCode: 'US', region: 'NJ', postalCode: '07030' }), null)
  assert.equal(evidenceInLicensedArea(live, { countryCode: 'US' }), false)
  assert.equal(evidenceInLicensedArea(live, { countryCode: 'US', region: 'NJ' }), true)
})

test('no licence in force admits nowhere', () => {
  assert.equal(checkLocation([], { countryCode: 'US', region: 'NJ', postalCode: '07030' }), 'GEO_BLOCKED')
})

test('a stored decision outside the area no longer counts', () => {
  assert.equal(evidenceInLicensedArea(states, { countryCode: 'FR' }), false)
  assert.equal(evidenceInLicensedArea(states, { countryCode: 'US' }), false)
  assert.equal(evidenceInLicensedArea(states, { countryCode: 'US', region: 'NJ' }), true)
  assert.equal(evidenceInLicensedArea(states, null), false)
})
