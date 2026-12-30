import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { ouvrirBase } from '../serveur/base.ts'
import type { CV } from '../serveur/cv.ts'
import type { Courrier } from '../serveur/envoi.ts'
import { creerServeur } from '../serveur/serveur.ts'
import { actualiserEntreprises, choisirEmail, domainesPossibles, interdits } from '../serveur/spontanees.ts'

test('adresses : service recrutement d’abord, jamais une personne ni un autre domaine', () => {
  assert.deepEqual(choisirEmail('contact@acme.fr <a href="mailto:recrutement@acme.fr">', 'www.acme.fr'), { email: 'recrutement@acme.fr', type: 'recrutement' })
  assert.deepEqual(choisirEmail('contact [at] acme.fr', 'acme.fr'), { email: 'contact@acme.fr', type: 'general' })
  assert.equal(choisirEmail('marie.dupont@acme.fr dpo@acme.fr noreply@acme.fr contact@agence-web.fr', 'acme.fr'), null)
})
test('domaines et robots.txt', () => {
  assert.deepEqual(domainesPossibles('Acme Cloud SAS').slice(0, 4), ['acmecloud.fr', 'acmecloud.com', 'acme-cloud.fr', 'acme-cloud.com'])
  assert.deepEqual(interdits('User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /prive # x\nDisallow:'), ['/prive'])
})
test('envoi : adresse confirmée, une seule fois, suivi créé, test sans suivi', async () => {
  const db = ouvrirBase(':memory:'), partis: Courrier[] = []
  const cv: CV = { nom: 'Test', titre: '', contact: [], profil: '', experiences: [], projets: [], competences: [], certifications: [], formations: [], langues: [] }
  await actualiserEntreprises(db, () => {}, async () => [{ siret: '12345678900011', nom: 'Acme', taille: '10-19', secteur: 'Cloud', adresse: '1 rue A 91000 Évry', url: '' }],
    async () => ({ site: 'https://acme.fr', email: 'contact@acme.fr', type: 'general', page: 'https://acme.fr/contact', carriere: null, preuve: 'SIREN', extrait: 'Hébergeur' }))
  const srv = creerServeur(db, undefined, undefined, () => cv, {
    rediger: async () => ({ objet: 'Candidature', corps: 'Bonjour', projets: [], alertes: [] }), chercherSites: async () => [], contact: async () => null,
    relance: async (_cv, c) => ({ objet: 'Relance', corps: `Relance ${c.relance}` }), imprimer: async () => Buffer.from('%PDF'), envoyer: async c => { partis.push(c); return `<m${partis.length}@test>` }, actualiser: async () => {} })
  await new Promise<void>(r => srv.listen(0, '127.0.0.1', r))
  const api = async (c: string, method = 'POST', b: unknown = {}) => { const r = await fetch(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/${c}`, method === 'GET' ? {} : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { code: r.status, j: await r.json() as any } }
  const avant = process.env.GMAIL_ADRESSE; process.env.GMAIL_ADRESSE = 'moi@test.fr'
  try {
    assert.equal((await api('entreprises/1/envoyer', 'POST', { confirme: 'contact@acme.fr' })).code, 400, 'pas de mail rédigé')
    await api('entreprises/1/rediger')
    assert.equal((await api('entreprises/1/envoyer', 'POST', { confirme: 'autre@acme.fr' })).code, 409)
    assert.equal((await api('entreprises/1/envoyer')).code, 409, 'sans confirmation')
    assert.equal(partis.length, 0)
    await api('entreprises/1/tester')
    assert.equal(partis[0].a, 'moi@test.fr'); assert.equal((await api('candidatures', 'GET')).j.length, 0)
    const deux = await Promise.all([1, 2].map(() => api('entreprises/1/envoyer', 'POST', { confirme: 'contact@acme.fr' })))
    assert.deepEqual(deux.map(x => x.code).sort(), [200, 409], 'un double clic n’envoie qu’un mail')
    assert.equal((await api('entreprises/1/envoyer', 'POST', { confirme: 'contact@acme.fr' })).code, 409)
    assert.deepEqual(partis.map(x => x.a), ['moi@test.fr', 'contact@acme.fr'])
    const [c] = (await api('candidatures', 'GET')).j
    assert.deepEqual([c.entreprise, c.statut], ['Acme', 'envoyee'])
    assert.deepEqual((await api('jour', 'GET')).j, { alternances: { jour: 0, semaine: 0 }, stages: { jour: 0, semaine: 0 }, mails: { jour: 1, semaine: 1 }, relances: { jour: 0, semaine: 0 } })

    const stage = (await api('candidatures', 'POST', { entreprise: 'Beta', titre: 'Stage DevOps', statut: 'envoyee' })).j
    const autre = (await api('candidatures', 'POST', { entreprise: 'Gamma', titre: 'Alternance cloud', statut: 'envoyee' })).j
    const j = (await api('jour', 'GET')).j
    assert.deepEqual([j.alternances.jour, j.stages.jour, j.mails.jour], [1, 1, 1], 'stages, alternances et mails spontanés sont comptés à part')
    for (const x of [stage, autre]) await api(`candidatures/${x.id}`, 'DELETE')

    // Relance : même fil, adresse confirmée, deux au plus.
    assert.equal((await api(`candidatures/${c.id}/relancer`, 'POST', { confirme: c.email })).code, 400, 'rien de rédigé')
    assert.equal((await api(`candidatures/${c.id}/relance`)).j.relance_objet, 'Re: Candidature')
    assert.equal((await api(`candidatures/${c.id}/relancer`, 'POST', { confirme: 'autre@acme.fr' })).code, 409)
    const relances = await Promise.all([1, 2].map(() => api(`candidatures/${c.id}/relancer`, 'POST', { confirme: 'contact@acme.fr' })))
    assert.equal(relances.filter(x => x.code === 200).length, 1); assert.equal(partis.length, 3, 'un double clic ne relance qu’une fois')
    assert.deepEqual([partis[2].repondA, partis[2].pdf, partis[2].corps], ['<m2@test>', undefined, 'Relance 1'])
    const r1 = (await api('candidatures', 'GET')).j[0]
    assert.deepEqual([r1.statut, r1.relances, r1.relance_corps, !!r1.relance_le], ['relancee', 1, null, true])
    await api(`candidatures/${c.id}/relance`); await api(`candidatures/${c.id}/relancer`, 'POST', { confirme: 'contact@acme.fr' })
    assert.equal((await api('candidatures', 'GET')).j[0].relance_le, null, 'plus de rappel après deux relances')
    assert.equal((await api(`candidatures/${c.id}/relance`)).code, 409)
    assert.equal(partis.length, 4)
    assert.equal((await api('jour', 'GET')).j.relances.jour, 2)
    assert.equal((await api('entreprises/1', 'PATCH', { email: 'pas une adresse' })).code, 400)
  } finally { srv.close(); if (avant === undefined) delete process.env.GMAIL_ADRESSE; else process.env.GMAIL_ADRESSE = avant }
})
