import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { contient, couverture } from '../serveur/ats.ts'
import { ouvrirBase } from '../serveur/base.ts'
import { collecter } from '../serveur/collecte.ts'
import { assembler, inventions, type CV, type Proposition } from '../serveur/cv.ts'
import { creerServeur } from '../serveur/serveur.ts'
import { lireFiche } from '../serveur/sources.ts'

const cv: CV = {
  nom: 'Test', titre: 'Ingénieur DevOps', contact: [], profil: 'Profil', projets: [], certifications: ['CCNA'], formations: [], langues: [],
  experiences: [
    { id: 'a', titre: 'Cloud', organisation: 'A', stack: 'AWS, Docker', puces: [{ id: 'a1', texte: 'Audit AWS' }, { id: 'a2', texte: 'Images Docker de 15 Mo' }] },
    { id: 'b', titre: 'Dev', organisation: 'B', stack: 'Python', puces: [{ id: 'b1', texte: 'Scripts Python' }] },
  ],
  competences: [{ categorie: 'Cloud', elements: ['AWS', 'Azure'] }, { categorie: 'Dev', elements: ['Python'] }],
}
const p = (x: Partial<Proposition>): Proposition => ({ titre: '', profil: '', puces: [], competences: [], projets: [], projetsEnPremier: false, raisonOrdre: '', motsCles: [], manques: [], conseils: [], message: '', ...x })

test('garde-fou : technologies et chiffres inventés', () => {
  assert.deepEqual(inventions('Audit AWS avec Jenkins sur 40 comptes', 'Audit AWS'), ['jenkins', '40'])
  const r = assembler(cv, p({ titre: 'Alternance DevOps', profil: 'Expert Kubernetes', puces: [{ id: 'a2', texte: 'Images Docker optimisées (15 Mo)' }, { id: 'a1', texte: 'Audit AWS avec Terraform' }, { id: 'b1', texte: 'Scripts Python sur AWS' }, { id: 'zz', texte: 'Inventée' }] }))
  assert.equal(r.cv.titre, 'Alternance DevOps'); assert.equal(r.cv.profil, 'Profil')
  assert.deepEqual(r.cv.experiences[0].puces, [{ id: 'a2', texte: 'Images Docker optimisées (15 Mo)' }, { id: 'a1', texte: 'Audit AWS' }])
  assert.equal(r.cv.experiences[1].puces[0].texte, 'Scripts Python', 'une techno ne migre pas vers une autre expérience')
  assert.equal(r.corrections.length, 3)
})
test('compétences : réordonnées, jamais ajoutées ni perdues', () => {
  const r = assembler(cv, p({ competences: [{ categorie: 'Dev', elements: ['Rust', 'Python'] }, { categorie: 'Cloud', elements: ['Azure'] }, { categorie: 'Magie', elements: ['x'] }] }))
  assert.deepEqual(r.cv.competences, [{ categorie: 'Dev', elements: ['Python'] }, { categorie: 'Cloud', elements: ['Azure', 'AWS'] }])
})
test('projets : choisis dans le catalogue, 2 au moins, 3 puces au plus', () => {
  const projet = (id: string, n = 1) => ({ id, titre: id, organisation: '', puces: Array.from({ length: n }, (_, i) => ({ id: `${id}${i}`, texte: `Puce ${id}` })) })
  const base = { ...cv, projets: [projet('x'), projet('y'), projet('z', 4)] }
  const r = assembler(base, p({ projets: [{ id: 'z', raison: 'Kubernetes' }, { id: 'faux', raison: '' }, { id: 'z', raison: '' }], projetsEnPremier: true, puces: [{ id: 'z3', texte: '' }] }))
  assert.deepEqual(r.cv.projets.map(b => b.id), ['z', 'x'])
  assert.deepEqual(r.cv.projets[0].puces.map(x => x.id), ['z3', 'z0', 'z1'])
  assert.equal(r.cv.projetsEnPremier, true)
})
test('mots-clés : mot exact, pluriel et accents ignorés, limités à ceux de l’offre', () => {
  assert.ok(contient('Opérateurs Kubernetes', 'operateur kubernetes')); assert.ok(contient('Go (Golang), Python', 'Golang'))
  assert.ok(!contient('JavaScript', 'Java')); assert.ok(!contient('GitLab CI', 'GitHub')); assert.ok(contient('Pipeline CI/CD', 'CI/CD'))
  const r = assembler(cv, p({ motsCles: ['Docker', 'Jenkins', 'Docker', 'Rust'] }), 'Nous utilisons Docker et Jenkins')
  assert.deepEqual(r.motsCles, ['Docker', 'Jenkins'])
  assert.deepEqual(couverture(r.cv, r.motsCles!), { presents: ['Docker'], absents: ['Jenkins'] })
})
test('fiche schema.org', () => {
  const html = (x: object) => `<script type="application/ld+json">${JSON.stringify(x)}</script>`
  const f = { '@type': 'JobPosting', title: 'Alternance Cloud &amp; Dev', datePosted: '2026/08/03', employmentType: 'Alternance', description: '<p>AWS</p>', jobLocation: [{ address: { addressLocality: 'Lyon', addressCountry: 'France' } }] }
  const o = lireFiche(html({ '@graph': [f] }), 'https://a.fr', 's', 'A')!
  assert.deepEqual([o.titre, o.publieeLe, o.lieu, o.horsFrance], ['Alternance Cloud & Dev', '2026-08-03', 'Lyon', false])
  assert.equal(lireFiche(html({ ...f, jobLocation: { address: { addressCountry: 'Spain' } } }), 'u', 's', 'A')!.horsFrance, true)
  assert.equal(lireFiche('<p>rien</p>', 'u', 's', 'A'), null)
})
test('parcours complet : annonce collée, adaptation, retouche, reprise durable', async () => {
  const db = ouvrirBase(':memory:')
  const srv = creerServeur(db, undefined, async () => p({ titre: 'Alternance DevOps', message: 'Bonjour' }), () => cv)
  await new Promise<void>(r => srv.listen(0, '127.0.0.1', r))
  const api = async (c: string, method = 'GET', b?: unknown) => { const r = await fetch(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/${c}`, { method, headers: { 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { code: r.status, j: await r.json() as any } }
  try {
    assert.equal((await api('offres', 'POST', { titre: 'x', entreprise: 'y', description: 'court' })).code, 400)
    const { id } = (await api('offres', 'POST', { titre: 'Alternance DevOps', entreprise: 'Acme', description: 'Docker et AWS. '.repeat(10) })).j
    const d = (await api(`cv/${id}`, 'POST', {})).j
    assert.equal(d.adaptation.cv.titre, 'Alternance DevOps')
    await api(`cv/${id}`, 'PUT', { ...d.adaptation, message: 'Retouché' })
    assert.equal((await api(`cv/${id}`)).j.adaptation.message, 'Retouché')
    assert.equal((await api('cv')).j.length, 1)

    const source = { nom: 'T', exhaustive: true, lire: async () => [{ source: 'T', entreprise: 'ISCOD', titre: 'Alternance cloud', lieu: '', url: 'https://i.fr', description: 'x', publieeLe: null }] }
    await collecter(db, [source])
    const [ecartee] = (await api('offres?vue=ecartees')).j
    await api(`offres/${ecartee.id}/reprendre`, 'POST', {})
    await collecter(db, [source])
    assert.ok((await api('offres')).j.some((o: any) => o.id === ecartee.id), 'une offre reprise le reste après une nouvelle collecte')
  } finally { srv.close() }
})
