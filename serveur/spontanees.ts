// Candidatures spontanées : entreprises de La bonne alternance, puis adresse de contact publiée sur leur propre site.
import type { Base } from './base.ts'
import { normaliser, texteDepuisHtml } from './filtre.ts'
import { enParallele, json, ROMES } from './sources.ts'

export interface Entreprise { siret: string; nom: string; taille: string; secteur: string; adresse: string; url: string }
export interface Contact { site: string; email: string | null; type: 'recrutement' | 'general' | null; page: string | null; carriere: string | null; preuve: 'SIREN' | 'nom et ville'; extrait: string }

// Chaque recherche rend les 150 entreprises les plus proches : on multiplie donc les points de départ.
// Dix en Île-de-France, puis les principaux bassins d'emploi informatiques du reste du pays.
const ZONES = [[48.63, 2.44], [48.73, 2.28], [48.78, 2.21], [48.89, 2.24], [48.83, 2.25], [48.92, 2.35], [48.86, 2.43], [48.875, 2.32], [48.84, 2.37], [48.80, 2.00],
  [45.76, 4.84], [43.60, 1.44], [44.84, -0.58], [47.22, -1.55], [50.63, 3.06], [48.11, -1.68], [43.30, 5.37], [43.53, 5.45], [43.62, 7.05], [43.61, 3.88], [45.19, 5.72], [48.57, 7.75],
  [48.69, 6.18], [49.44, 1.10], [47.90, 1.91], [47.39, 0.69], [45.78, 3.08], [47.32, 5.04], [49.26, 4.03], [48.39, -4.49], [47.47, -0.55], [49.18, -0.37], [46.58, 0.34], [43.30, -0.37]].map(([a, o]) => `latitude=${a}&longitude=${o}&radius=30`)
const SECTEURS = /^(58\.2|61\.|62\.|63\.1|71\.12|72\.1)/

export async function lireEntreprises(jeton: string): Promise<Entreprise[]> {
  const lots = [ROMES.slice(0, 10), ROMES.slice(10, 40), ROMES.slice(40, 99)].flatMap(r => ZONES.map(z => `${z}&romes=${r.join(',')}`))
  const res = await enParallele(lots, 3, q => json(`https://api.apprentissage.beta.gouv.fr/api/job/v1/search?${q}`, { headers: { authorization: `Bearer ${jeton}` } }))
  const vues = new Map<string, Entreprise>()
  for (const x of res.flatMap(j => j?.recruiters ?? [])) {
    const w = x.workplace, naf = w?.domain?.naf
    // Informatique, télécoms, ingénierie et recherche, 10 salariés au moins : en dessous, un alternant est rarement encadré.
    if (!w?.siret || !SECTEURS.test(naf?.code ?? '') || !(parseInt(w.size) >= 10)) continue
    vues.set(w.siret, { siret: w.siret, nom: w.brand ?? w.name ?? w.legal_name, taille: w.size, secteur: naf.label, adresse: w.location?.address ?? '', url: x.apply?.url ?? '' })
  }
  return [...vues.values()]
}

const RECRUTEMENT = /^(recrut\w*|rh|drh|hr|jobs?|carrieres?|careers?|talents?|candidatures?|emplois?|stages?|alternance|join(us)?|rejoignez\w*|ressources[-_.]?humaines)([-_.]?(fr|france|rh))?$/
const GENERAL = /^(contact|contacts|info|infos|information|hello|bonjour|accueil|administration|secretariat)([-_.]?(fr|france|paris))?$/
const domaine = (hote: string) => hote.replace(/^www\./, '').split('.').slice(-2).join('.')

/** Ne garde que les adresses de service publiées sur le domaine de l'entreprise : jamais celles d'une personne. */
export function choisirEmail(html: string, hote: string): { email: string; type: 'recrutement' | 'general' } | null {
  const texte = html.replace(/&#64;|&commat;|%40/gi, '@').replace(/&#46;/g, '.').replace(/\s*(\[at\]|\(at\)|\[arobase\]|\(arobase\))\s*/gi, '@')
  const adresses = [...new Set(texte.match(/[a-z0-9._+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi)?.map(m => m.toLowerCase().replace(/^(mailto:|u003e)/, '')))].filter(m => domaine(m.split('@')[1]) === domaine(hote))
  for (const [type, motif] of [['recrutement', RECRUTEMENT], ['general', GENERAL]] as const) {
    const email = adresses.find(m => motif.test(m.split('@')[0]))
    if (email) return { email, type }
  }
  return null
}

const AGENT = 'Mozilla/5.0 (compatible; AssistantAlternance/1.0; usage personnel)'
async function page(url: string): Promise<{ html: string; url: string } | null> {
  try {
    const r = await fetch(url, { headers: { 'user-agent': AGENT, accept: 'text/html,text/plain' }, signal: AbortSignal.timeout(7000) })
    if (!r.ok || !/text\/(html|plain)/.test(r.headers.get('content-type') ?? '')) { await r.body?.cancel(); return null }
    return { html: (await r.text()).slice(0, 1_500_000), url: r.url }
  } catch { return null }
}

/** Chemins interdits à tous les robots par le site. */
export function interdits(robots: string): string[] {
  const res: string[] = []
  let concerne = false, regles = false
  for (const l of robots.split('\n').map(x => x.replace(/#.*/, '').trim())) {
    const [, cle, valeur] = l.match(/^([\w-]+)\s*:\s*(.*)$/) ?? []
    if (/^user-agent$/i.test(cle ?? '')) { if (regles) { concerne = false; regles = false } if (valeur === '*') concerne = true }
    else if (cle) { regles = true; if (concerne && /^disallow$/i.test(cle) && valeur) res.push(valeur) }
  }
  return res
}

const FORMES = /\b(sas|sasu|sarl|sa|eurl|snc|sci|scop|group|groupe|france|holding|societe|ste)\b/g
export function domainesPossibles(nom: string): string[] {
  const mots = (t: string) => t.replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
  const entier = mots(normaliser(nom).replace(/\./g, '')), court = mots(normaliser(nom).replace(/\./g, '').replace(FORMES, ' '))
  const bases = [...new Set([court.join(''), court.join('-'), entier.join(''), entier.join('-')])].filter(b => b.length >= 3 && b.length <= 40)
  return bases.flatMap(b => [`${b}.fr`, `${b}.com`]).slice(0, 8)
}

const UTILES = /(contact|recrut|carriere|career|rejoi|join|emploi|job|talent|mentions|legal|cgu|propos)/

export async function trouverContact(e: Pick<Entreprise, 'siret' | 'nom' | 'adresse'>, domaines = domainesPossibles(e.nom)): Promise<Contact | null> {
  const siren = e.siret.slice(0, 9), ville = normaliser(e.adresse).match(/\d{5} ([a-z' -]+)/)?.[1]?.replace(/ (cedex|\d).*/, '').trim()
  const nom = normaliser(e.nom).replace(FORMES, ' ').replace(/[^a-z0-9]+/g, ' ').trim()
  for (const d of domaines) {
    const accueil = await page(`https://${d}/`) ?? await page(`https://www.${d}/`)
    if (!accueil) continue
    const origine = new URL(accueil.url).origin, hote = new URL(accueil.url).hostname
    const bloques = interdits((await page(`${origine}/robots.txt`))?.html ?? '')
    const permis = (u: URL) => !bloques.some(b => u.pathname.startsWith(b.replace(/\*.*$/, '')) && b !== '')
    if (!permis(new URL(accueil.url))) continue
    const liens = new Set<string>()
    for (const [, h, t] of accueil.html.matchAll(/<a\b[^>]*?href=["']([^"'#]+)[^>]*>([\s\S]*?)<\/a>/gi)) {
      try { const u = new URL(h, accueil.url); if (domaine(u.hostname) === domaine(hote) && UTILES.test(normaliser(u.pathname + ' ' + t)) && permis(u)) liens.add(u.origin + u.pathname) } catch { /* lien invalide */ }
    }
    const rang = (u: string) => /mentions|legal/.test(u) ? 0 : /recrut|carriere|career|job|rejoi/.test(u) ? 1 : /contact/.test(u) ? 2 : 3
    const choix = [...liens].sort((a, b) => rang(a) - rang(b)).slice(0, 6)
    const pages = [accueil, ...(await enParallele(choix, 2, page)).filter(p => p !== null)]
    const chiffres = pages.map(p => p.html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|[\s.]/g, '')).join(' ')
    const texte = normaliser(pages.map(p => texteDepuisHtml(p.html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' '))).join(' ')).replace(/[^a-z0-9]+/g, ' ')
    // Un nom de domaine ressemblant ne suffit pas : il faut une preuve que c'est bien cette entreprise.
    const preuve = chiffres.includes(siren) ? 'SIREN' : ville && ville.length > 3 && !/^paris/.test(ville) && texte.includes(ville.replace(/[^a-z0-9]+/g, ' ')) && ` ${texte} `.includes(` ${nom} `) ? 'nom et ville' : null
    if (!preuve) continue
    const trouves = pages.flatMap(p => { const c = choisirEmail(p.html, hote); return c ? [{ ...c, page: p.url }] : [] })
    const c = trouves.find(x => x.type === 'recrutement') ?? trouves[0]
    const extrait = texteDepuisHtml(accueil.html.replace(/<(script|style|nav|header|footer|svg)[\s\S]*?<\/\1>/gi, ' ')).slice(0, 3000)
    const carriere = choix.find(u => /recrut|carriere|career|job|rejoi|join|talent/.test(normaliser(u))) ?? null
    return { site: origine, carriere, email: c?.email ?? null, type: c?.type ?? null, page: c?.page ?? null, preuve, extrait }
  }
  return null
}

export const EMAIL = /^[^\s@<>,;"]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i
/** Au-delà, Gmail et les destinataires risquent de prendre les envois pour du démarchage. */
export const ENVOIS_PAR_JOUR = 15

export function enregistrerContact(db: Base, id: number, c: Contact | null) {
  if (!c) db.prepare('UPDATE entreprises SET cherche_le = ? WHERE id = ?').run(new Date().toISOString(), id)
  else db.prepare('UPDATE entreprises SET site = ?, email = COALESCE(email, ?), type_email = ?, page = ?, carriere = ?, preuve = ?, extrait = ?, cherche_le = ? WHERE id = ?')
    .run(c.site, c.email, c.type, c.page, c.carriere, c.preuve, c.extrait, new Date().toISOString(), id)
}

export async function actualiserEntreprises(db: Base, avancer: (fait: number, total: number) => void, lire = () => lireEntreprises(process.env.LBA_JETON!), chercher: typeof trouverContact = trouverContact) {
  const ajout = db.prepare('INSERT OR IGNORE INTO entreprises (siret, nom, taille, secteur, adresse, url) VALUES (?,?,?,?,?,?)')
  for (const e of await lire()) ajout.run(e.siret, e.nom, e.taille, e.secteur, e.adresse, e.url)
  const reste = db.prepare('SELECT id, siret, nom, adresse FROM entreprises WHERE cherche_le IS NULL AND siret IS NOT NULL').all() as any[]
  let fait = 0
  avancer(0, reste.length)
  await enParallele(reste, 12, async e => { enregistrerContact(db, e.id, await chercher(e)); avancer(++fait, reste.length) })
}
