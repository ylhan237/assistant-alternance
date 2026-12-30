import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analyser, cleOffre, estSupport, exigeNationalite, texteDepuisHtml, trouverContrat, trouverDomaine, type OffreBrute } from '../serveur/filtre.ts'

const offre = (x: Partial<OffreBrute>): OffreBrute => ({ source: 's', entreprise: 'Acme', titre: 'Alternance DevOps (H/F)', lieu: 'Paris', url: 'https://a.fr', description: 'Docker et AWS', publieeLe: null, ...x })

test('contrat', () => {
  for (const t of ['Alternant·e DevOps', 'Apprenti administrateur', 'Apprentissage cloud', 'Contrat de professionnalisation']) assert.equal(trouverContrat(t), 'alternance', t)
  for (const t of ["Stage de fin d'études", 'Software Engineer Intern', 'Internship']) assert.equal(trouverContrat(t), 'stage', t)
  for (const t of ['Ingénieur international', 'Internal tools engineer', 'CDI DevOps']) assert.equal(trouverContrat(t), null, t)
})
test('domaine', () => {
  const cas: [string, string | null][] = [
    ['Ingénieur DevOps', 'devops'], ['Analyste SOC', 'cyber'], ['Administrateur systèmes et réseaux', 'sysreseau'], ['Technicien support informatique', 'sysreseau'],
    ['AI Engineer', 'ia'], ['Développeuse Java', 'dev'], ['Développement commercial', null], ['Commercial cloud', null], ['Ingénieur réseaux électriques', null], ['Agent de sécurité', null],
  ]
  for (const [t, d] of cas) assert.equal(trouverDomaine(t), d, t)
})
test('nationalité française exigée', () => {
  for (const t of ['Nationalité française requise', 'Vous êtes de nationalité française.', 'French citizenship required', 'La nationalité française est obligatoire']) assert.equal(exigeNationalite(t), true, t)
  for (const t of ['La nationalité française n’est pas requise', '55 different nationalities', 'sans condition de nationalité', 'regardless of citizenship']) assert.equal(exigeNationalite(t), false, t)
})
test('exclusions et alertes', () => {
  assert.equal(analyser(offre({})).exclusion, null)
  assert.match(analyser(offre({ description: 'Nationalité française exigée' })).exclusion!, /Nationalité/)
  assert.match(analyser(offre({ entreprise: 'ISCOD' })).exclusion!, /École/)
  assert.match(analyser(offre({ description: "Recherche pour l'une de ses entreprises partenaires" })).exclusion!, /École/)
  assert.match(analyser(offre({ titre: 'Alternance DevOps - Défense & Sécurité' })).alertes.join(), /défense/)
  assert.match(analyser(offre({ publieeLe: '2026-07-31' }), new Date('2026-12-28')).alertes.join(), /3 mois/)
  assert.match(analyser(offre({ description: '' })).alertes.join(), /nationalité/)
})
test('alerte e-mail : le contrat déduit du sujet reste à vérifier, les CDI sont écartés', () => {
  const mail = (x: Partial<OffreBrute>) => analyser(offre({ source: 'Alerte LinkedIn', contratBrut: 'stage', description: '', ...x }))
  const douteuse = mail({ titre: 'Cloud Engineer' })
  assert.equal(douteuse.exclusion, null); assert.match(douteuse.alertes.join(), /Contrat à vérifier/)
  assert.ok(douteuse.score < mail({ titre: 'Stage Cloud Engineer' }).score)
  assert.match(mail({ titre: 'DevOps Engineer - CDI Paris' }).exclusion!, /CDI/)
  assert.equal(mail({ titre: 'Stage DevOps (possibilité de CDI)' }).exclusion, null)
  assert.doesNotMatch(mail({ titre: 'Cloud Engineer', description: 'Stage de 6 mois' }).alertes.join(), /Contrat à vérifier/)
  assert.doesNotMatch(analyser(offre({ titre: 'Cloud Engineer', contratBrut: 'alternance' })).alertes.join(), /Contrat à vérifier/, 'les autres sources donnent un contrat fiable')
})
test('une alternance passe devant le même stage', () => {
  assert.ok(analyser(offre({})).score > analyser(offre({ titre: 'Stage DevOps' })).score)
})
test('le support passe après DevOps, cloud et développement', () => {
  for (const t of ['Technicien support informatique', 'Agent Service Client et Helpdesk', 'Technicienne systèmes et réseaux']) assert.ok(estSupport(t), t)
  for (const t of ['Ingénieur support cloud', 'Technicien Développeur PL/SQL', 'Administrateur systèmes et réseaux', 'Ingénieur DevOps']) assert.ok(!estSupport(t), t)
  const note = (titre: string) => analyser(offre({ titre })).score
  assert.ok(note('Alternance DevOps') > note('Alternance développeur Java')); assert.ok(note('Alternance développeur Java') > note('Alternance technicien support informatique'))
})
test('doublons et HTML', () => {
  assert.equal(cleOffre(offre({})), cleOffre(offre({ titre: 'ALTERNANCE DevOps F/H', lieu: 'Paris, France' })))
  assert.equal(texteDepuisHtml('&lt;p&gt;Docker &amp;amp; AWS&lt;/p&gt;'), 'Docker & AWS')
})
