import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import test from 'node:test'
import { openTeamCode, sealTeamCode } from '../archive-team-codes.mjs'

globalThis.crypto ??= webcrypto

test('an edit code can only be opened with the administrator key and its team, year, and revision', async () => {
  const team = { id: 'team-01', year: 2026 }
  const admin = '17'.repeat(32)
  const code = '5a'.repeat(24)
  const first = await sealTeamCode(team, admin, 3, code)
  const second = await sealTeamCode(team, admin, 3, code)
  assert.match(first, /^v1:[a-f0-9]{24}:[a-f0-9]{80}$/)
  assert.notEqual(first, second)
  assert.ok(!first.includes(code))
  assert.equal(await openTeamCode(team, admin, 3, first), code)
  await assert.rejects(openTeamCode(team, '22'.repeat(32), 3, first))
  await assert.rejects(openTeamCode({ ...team, year: 2027 }, admin, 3, first))
  await assert.rejects(openTeamCode({ ...team, id: 'team-02' }, admin, 3, first))
  await assert.rejects(openTeamCode(team, admin, 4, first))
  const tampered = first.slice(0, -1) + (first.endsWith('0') ? '1' : '0')
  await assert.rejects(openTeamCode(team, admin, 3, tampered))
})
