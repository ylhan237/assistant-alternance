import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { request } from 'node:http'
import { after, before, test } from 'node:test'
import { dansJours, ouvrirBase } from '../serveur/base.ts'
import { collecter } from '../serveur/collecte.ts'
import { classerReponse, offresDepuisMail, rapprocherMail } from '../serveur/gmail.ts'
import { creerServeur } from '../serveur/serveur.ts'
import { convertirFT, convertirLBA, type Source } from '../serveur/sources.ts'
import { selectionDuMatin, type Offre } from '../src/selection.ts'

const db = ouvrirBase(':memory:')
const serveur = creerServeur(db, async () => ({ sources: 0, erreurs: 0, nouvelles: 0, retenues: 0 }))
let base = ''
before(async () => { await new Promise<void>(r => serveur.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}/api/` })
after(() => { serveur.close() })
const api = async (c: string, method = 'GET', corps: unknown = {}, entetes = {}) => {
  const r = await fetch(base + c, method === 'GET' ? { headers: entetes } : { method, headers: { 'content-type': 'application/json', ...entetes }, body: JSON.stringify(corps) })
  return { code: r.status, j: await r.json() as any }
}
const brute = (titre: string, x = {}) => ({ source: 'T', entreprise: 'Acme', titre, lieu: 'Paris', url: 'https://a.fr/1', description: 'AWS', publieeLe: null, ...x })
const source = (offres: any[], x: Partial<Source> = {}): Source => ({ nom: 'T', exhaustive: true, lire: async () => offres, ...x })

test('collecte : doublons, retraits, panne isolée, lien dangereux', async () => {
  const panne: Source = { nom: 'Panne', exhaustive: true, lire: async () => { throw new Error('HTTP 500') } }
  const r = await collecter(db, [source([brute('Alternance DevOps'), brute('Alternance DevOps H/F'), brute('Stage cloud'), brute('Stage piégé cloud', { url: 'javascript:alert(1)' })]), panne])
  assert.deepEqual(r, { sources: 2, erreurs: 1, nouvelles: 2, retenues: 2 })
  await new Promise(r => setTimeout(r, 5))
  await collecter(db, [source([brute('Alternance DevOps')])])
  assert.deepEqual((await api('offres')).j.map((o: any) => o.titre), ['Alternance DevOps'])
})
test('suivi : ajout, envoi, relance, suppression', async () => {
  const [o] = (await api('offres')).j
  const c = (await api(`offres/${o.id}/suivre`, 'POST')).j
  assert.equal((await api('offres')).j.length, 0)
  const envoyee = (await api(`candidatures/${c.id}`, 'PATCH', { statut: 'envoyee' })).j
  assert.equal(envoyee.relance_le, dansJours(7)); assert.equal(envoyee.envoyee_le, dansJours(0))
  assert.equal((await api(`candidatures/${c.id}`, 'PATCH', { statut: 'nimporte' })).code, 400)

  const mail = { id: '1', de: 'RH Acme <rh@acme.fr>', sujet: 'Votre candidature', date: new Date(), html: '', texte: 'Nous ne pouvons pas donner suite.' }
  assert.equal(rapprocherMail(db, mail), true)
  assert.equal(rapprocherMail(db, { ...mail, de: 'x@autre.fr' }), false)
  const suivie = (await api('candidatures')).j[0]
  assert.equal(suivie.statut, 'envoyee', 'le statut ne change jamais tout seul'); assert.equal(suivie.suggestion.statut, 'refusee')

  assert.equal((await api(`candidatures/${c.id}`, 'DELETE')).code, 200)
  assert.equal((await api('offres')).j.length, 1, "l'offre redevient disponible")
})
test('refuse les requêtes venant d’un autre site', async () => {
  assert.equal((await api('collecte', 'POST', {}, { origin: 'https://mechant.fr' })).code, 403)
  const code = await new Promise(r => request(base + 'offres', { headers: { host: 'mechant.fr' } }, x => { x.resume(); r(x.statusCode) }).end())
  assert.equal(code, 403)
})
test('alertes e-mail', () => {
  const html = `<a href="https://www.linkedin.com/comm/jobs/view/4123?trk=x">Alternance Ingénieur DevOps</a><a href="https://www.linkedin.com/comm/jobs/view/4123?trk=y"><img></a>
    <a href="https://x.fr/desabonner">Se désabonner</a><a href="https://x.fr">Voir les offres DevOps</a>`
  const r = offresDepuisMail({ id: '1', de: 'jobalerts-noreply@linkedin.com', sujet: 'alternance devops', date: new Date(), html, texte: '' })
  assert.deepEqual(r.map(o => [o.titre, o.url]), [['Alternance Ingénieur DevOps', 'https://www.linkedin.com/jobs/view/4123']])
  assert.equal(classerReponse('Candidature', 'Nous avons bien reçu votre candidature'), 'accuse')
  assert.equal(classerReponse('Suite', 'Merci de nous donner vos disponibilités'), 'entretien')
})
test('formats La bonne alternance et France Travail', () => {
  const [l] = convertirLBA({ jobs: [{ offer: { title: 'Admin systèmes', status: 'Active', description: 'Linux', publication: { creation: null } }, workplace: { name: 'Acme', location: { address: 'Lyon' } }, apply: { url: 'https://l.fr' } }, { offer: { status: 'Filled' } }] })
  assert.equal(l.contratBrut, 'alternance'); assert.equal(l.lieu, 'Lyon')
  assert.equal(convertirFT({ resultats: [{ id: '1A', intitule: 'DevOps', alternance: true }] })[0].contratBrut, 'alternance')
  assert.deepEqual(convertirFT(null), [])
})
test('sélection du matin : alternances devant, 2 par entreprise', () => {
  const o = (id: number, contrat: string, score: number, entreprise = 'A', alertes: string[] = []) => ({ id, contrat, score, entreprise, alertes }) as unknown as Offre
  assert.deepEqual(selectionDuMatin([o(1, 'alternance', 90, 'C', ['Contrat à vérifier : x']), o(2, 'stage', 40)]).map(x => x.id), [2, 1])
  assert.deepEqual(selectionDuMatin([{ ...o(1, 'alternance', 90), titre: 'Technicien support' }, { ...o(2, 'stage', 40), titre: 'Stage DevOps' }]).map(x => x.id), [2, 1])
  assert.deepEqual(selectionDuMatin([o(1, 'stage', 90), o(2, 'alternance', 50), o(3, 'stage', 80), o(4, 'stage', 70), o(5, 'stage', 60, 'B')]).map(x => x.id), [2, 1, 5])
})
