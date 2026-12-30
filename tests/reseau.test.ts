import assert from 'node:assert/strict'
import { test } from 'node:test'
import { attendreReseau } from '../serveur/collecte.ts'

test('attend que le réseau revienne', async () => {
  let appels = 0
  const ok = await attendreReseau(5, 1, async () => { if (++appels < 3) throw new Error('fetch failed') })
  assert.equal(ok, true)
  assert.equal(appels, 3)
})

test('abandonne après le nombre d’essais prévu', async () => {
  let appels = 0
  const ok = await attendreReseau(3, 1, async () => { appels++; throw new Error('fetch failed') })
  assert.equal(ok, false)
  assert.equal(appels, 3)
})
