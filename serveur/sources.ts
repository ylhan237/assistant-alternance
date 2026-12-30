import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { RACINE } from './base.ts'
import { texteDepuisHtml, trouverContrat, trouverDomaine, type OffreBrute } from './filtre.ts'

/** Rend l'offre déjà enregistrée pour cette adresse, ce qui évite de recharger la page chaque jour. */
export type DejaLue = (url: string) => OffreBrute | null

export interface Source {
  nom: string
  /** true si la source renvoie toutes ses offres : une offre absente est alors considérée comme retirée. */
  exhaustive: boolean
  lire: (dejaLue: DejaLue) => Promise<OffreBrute[]>
}

const pause = (ms: number) => new Promise(r => setTimeout(r, ms))

export async function json(url: string, init: RequestInit = {}): Promise<any> {
  for (let essai = 0; ; essai++) {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) })
    if ((r.status === 429 || r.status >= 500) && essai < 2) { await pause(1500 * (essai + 1)); continue }
    if (r.status === 204) return null
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return r.json()
  }
}

export async function enParallele<T, R>(liste: T[], limite: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const res: R[] = new Array(liste.length)
  let i = 0
  await Promise.all(Array.from({ length: Math.min(limite, liste.length) }, async () => {
    while (i < liste.length) { const n = i++; res[n] = await f(liste[n]) }
  }))
  return res
}

const interessant = (titre: string, contrat = '') => !!(trouverContrat(titre) ?? trouverContrat(contrat)) && !!trouverDomaine(titre)
const EN_FRANCE = /\b(france|paris|lyon|lille|nantes|toulouse|bordeaux|marseille|rennes|strasbourg|montpellier|grenoble|nice|sophia[- ]antipolis|aix-en-provence)\b/i
const joli = (n: string) => n.replace(/\d+$/, '').replace(/^\w/, c => c.toUpperCase())

const smartrecruiters = (c: string): Source => ({
  nom: `Site carrière ${joli(c)}`, exhaustive: true,
  async lire() {
    const base = `https://api.smartrecruiters.com/v1/companies/${c}/postings`
    const vues = new Map<string, any>()
    for (const q of ['alternance', 'alternant', 'apprenti', 'stage', 'intern']) {
      for (let offset = 0; offset < 500; offset += 100) {
        const j = await json(`${base}?country=fr&limit=100&offset=${offset}&q=${q}`)
        for (const x of j.content) vues.set(x.id, x)
        if (offset + 100 >= j.totalFound) break
      }
    }
    const contrat = (x: any) => [x.typeOfEmployment?.label, ...(x.customField ?? []).filter((f: any) => /contra/i.test(f.fieldLabel)).map((f: any) => f.valueLabel)].join(' ')
    return enParallele([...vues.values()].filter(x => interessant(x.name, contrat(x))), 3, async x => {
      const d = await json(`${base}/${x.id}`)
      const s = d.jobAd?.sections ?? {}
      return {
        source: this.nom, entreprise: x.company?.name ?? joli(c), titre: x.name.trim(), lieu: [x.location?.city, x.location?.region].filter(Boolean).join(', '),
        url: d.postingUrl ?? `https://jobs.smartrecruiters.com/${c}/${x.id}`, publieeLe: x.releasedDate ?? null, contratBrut: contrat(x),
        description: texteDepuisHtml(['jobDescription', 'qualifications', 'additionalInformation'].map(k => s[k]?.text ?? '').join('<br>')),
      }
    })
  },
})

const greenhouse = (c: string): Source => ({
  nom: `Site carrière ${joli(c)}`, exhaustive: true,
  async lire() {
    const base = `https://boards-api.greenhouse.io/v1/boards/${c}/jobs`
    const { jobs } = await json(base)
    return enParallele(jobs.filter((x: any) => EN_FRANCE.test(x.location?.name ?? '') && interessant(x.title)), 3, async (x: any) => {
      const d = await json(`${base}/${x.id}`)
      return { source: this.nom, entreprise: x.company_name ?? joli(c), titre: x.title.trim(), lieu: x.location.name, url: x.absolute_url, publieeLe: x.first_published ?? null, description: texteDepuisHtml(d.content ?? '') }
    })
  },
})

const lever = (c: string): Source => ({
  nom: `Site carrière ${joli(c)}`, exhaustive: true,
  async lire() {
    const j: any[] = await json(`https://api.lever.co/v0/postings/${c}?mode=json`)
    return j.filter(x => (x.country === 'FR' || EN_FRANCE.test(x.categories?.location ?? '')) && interessant(x.text, x.categories?.commitment)).map(x => ({
      source: this.nom, entreprise: joli(c), titre: x.text.trim(), lieu: x.categories?.location ?? '', url: x.hostedUrl,
      publieeLe: x.createdAt ? new Date(x.createdAt).toISOString() : null, contratBrut: x.categories?.commitment,
      description: [x.descriptionPlain, ...(x.lists ?? []).map((l: any) => `${l.text}\n${texteDepuisHtml(l.content)}`), x.additionalPlain].filter(Boolean).join('\n'),
    }))
  },
})

const ashby = (c: string): Source => ({
  nom: `Site carrière ${joli(c)}`, exhaustive: true,
  async lire() {
    const { jobs } = await json(`https://api.ashbyhq.com/posting-api/job-board/${c}`)
    return jobs.filter((x: any) => x.isListed !== false && EN_FRANCE.test(`${x.location} ${x.address?.postalAddress?.addressCountry ?? ''}`) && interessant(x.title, x.employmentType)).map((x: any) => ({
      source: this.nom, entreprise: joli(c), titre: x.title.trim(), lieu: x.location, url: x.jobUrl, publieeLe: x.publishedAt ?? null, contratBrut: x.employmentType, description: x.descriptionPlain ?? '',
    }))
  },
})

/** Fiche d'offre au format schema.org, publiée par les sites pour être lue par les moteurs. */
export function lireFiche(html: string, url: string, source: string, entreprise: string): OffreBrute | null {
  for (const [, brut] of html.matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let j: any
    try { j = JSON.parse(brut.replace(/[\u0000-\u001f]+/g, ' ')) } catch { continue }
    const f = [j, ...(j['@graph'] ?? []), ...(Array.isArray(j) ? j : [])].find(x => x?.['@type'] === 'JobPosting')
    if (!f?.title) continue
    const adresse = [f.jobLocation].flat()[0]?.address ?? {}
    const pays = String(adresse.addressCountry?.name ?? adresse.addressCountry ?? '')
    const date = String(f.datePosted ?? '').replaceAll('/', '-')
    return {
      source, entreprise: texteDepuisHtml(String(f.hiringOrganization?.name || entreprise)), titre: texteDepuisHtml(f.title), url,
      lieu: texteDepuisHtml([adresse.addressLocality, adresse.addressRegion].filter(Boolean).join(', ')),
      publieeLe: Number.isNaN(Date.parse(date)) ? null : date, contratBrut: [f.employmentType].flat().join(' '),
      horsFrance: pays !== '' && !/^(fr|fra|france)$/i.test(pays.trim()), description: texteDepuisHtml(String(f.description ?? '')),
    }
  }
  return null
}

async function page(url: string): Promise<string> {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.text()
}
const adresses = (xml: string) => [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?([^<\]]+)/g)].map(m => m[1].trim().replaceAll('&amp;', '&'))
const slug = (url: string) => decodeURIComponent(url).replace(/[-_/.]+/g, ' ')

/** Au plus 60 nouvelles pages par site et par collecte, 3 à la fois : le reste est lu les jours suivants. */
async function lireFiches(urls: string[], nom: string, entreprise: string, dejaLue: DejaLue, contratParUrl?: Map<string, string>) {
  const connues = urls.map(dejaLue).filter(o => o !== null)
  let echecs = 0
  const lot = urls.filter(u => !dejaLue(u)).slice(0, 60)
  const lues = await enParallele(lot, 3, async u => {
    try { const f = lireFiche(await page(u), u, nom, entreprise); return f && { ...f, contratBrut: `${f.contratBrut} ${contratParUrl?.get(u) ?? ''}` } } catch { echecs++; return null }
  })
  if (lot.length && echecs === lot.length && !connues.length) throw new Error('Aucune fiche lisible')
  return [...connues, ...lues.filter(o => o !== null)]
}

interface Site { nom: string; plan: string; offre: RegExp; contratDansUrl: boolean }
const SITES: Site[] = [
  { nom: 'Société Générale', plan: 'https://careers.societegenerale.com/sitemap.xml', offre: /\/offres-d-emploi\/.*-fr$/, contratDansUrl: false },
  { nom: 'AXA', plan: 'https://recrutement.axa.fr/sitemap.xml', offre: /\/emploi\//, contratDansUrl: true },
  { nom: 'Orange', plan: 'https://orange.jobs/fr/fr/sitemap_index.xml', offre: /\/job\//, contratDansUrl: true },
  { nom: 'Thales', plan: 'https://careers.thalesgroup.com/fr/fr/sitemap_index.xml', offre: /\/job\//, contratDansUrl: true },
  { nom: 'Dassault Systèmes', plan: 'https://www.3ds.com/sitemap/sitemap-careers.xml', offre: /\/careers\/jobs\/[^/]+-\d+$/, contratDansUrl: true },
]
const parPlanDeSite = (s: Site): Source => ({
  nom: `Site carrière ${s.nom}`, exhaustive: true,
  async lire(dejaLue) {
    const xml = await page(s.plan)
    const urls = xml.includes('<sitemapindex') ? (await enParallele(adresses(xml), 2, async u => adresses(await page(u)))).flat() : adresses(xml)
    const utiles = [...new Set(urls)].filter(u => s.offre.test(u)).filter(u => {
      const t = slug(u.replace(/^https?:\/\/[^/]+/, ''))
      return trouverDomaine(t) && (!s.contratDansUrl || trouverContrat(t))
    })
    if (!urls.length) throw new Error('Plan de site vide')
    utiles.sort((a, b) => Number(!!trouverContrat(slug(b))) - Number(!!trouverContrat(slug(a))))
    return lireFiches(utiles, this.nom, s.nom, dejaLue)
  },
})

const bnp: Source = {
  nom: 'Site carrière BNP Paribas', exhaustive: true,
  async lire(dejaLue) {
    const base = 'https://group.bnpparibas'
    const contrats = new Map<string, string>()
    await enParallele(['alternance', 'stage'], 2, async contrat => {
      for (let n = 1; n <= 40; n++) {
        const html = await page(`${base}/emploi-carriere/toutes-offres-emploi/${contrat}${n > 1 ? `?page=${n}` : ''}`)
        const avant = contrats.size
        for (const m of html.matchAll(/href="([^"]*\/offre-emploi\/[^"?#]+)"/g)) { const u = new URL(m[1], base).href; if (!contrats.has(u)) contrats.set(u, contrat) }
        if (contrats.size === avant || !html.includes(`page=${n + 1}"`)) break
      }
    })
    if (!contrats.size) throw new Error('Aucune offre trouvée, la page a peut-être changé')
    return lireFiches([...contrats.keys()].filter(u => trouverDomaine(slug(u.split('/offre-emploi/')[1]))), this.nom, 'BNP Paribas', dejaLue, contrats)
  },
}

/** Codes ROME : administration SI, études et développement, exploitation, télécoms, maintenance informatique. */
// Le référentiel ROME évolue (M1811 et suivants) : on demande toute la famille informatique, un code inconnu ne renvoie rien. Le filtre trie ensuite.
export const ROMES = [...Array.from({ length: 99 }, (_, i) => `M18${String(i + 1).padStart(2, '0')}`), 'I1401', 'I1404']
const LOTS_ROMES = Array.from({ length: Math.ceil(ROMES.length / 10) }, (_, i) => ROMES.slice(i * 10, i * 10 + 10).join(','))

export function convertirLBA(j: any): OffreBrute[] {
  return (j.jobs ?? []).filter((x: any) => x.offer?.status === 'Active').map((x: any) => ({
    source: 'La bonne alternance', entreprise: x.workplace?.brand ?? x.workplace?.name ?? x.workplace?.legal_name ?? 'Entreprise non précisée',
    titre: x.offer.title.trim(), lieu: x.workplace?.location?.address ?? '', url: x.apply.url, publieeLe: x.offer.publication?.creation ?? null,
    contratBrut: 'alternance', description: [x.offer.description, ...(x.offer.desired_skills ?? []), ...(x.offer.access_conditions ?? [])].filter(Boolean).join('\n'),
  }))
}
const labonnealternance = (jeton: string): Source => ({
  nom: 'La bonne alternance', exhaustive: false,
  async lire() {
    const lots = await enParallele(LOTS_ROMES, 3, r => json(`https://api.apprentissage.beta.gouv.fr/api/job/v1/search?romes=${r}`, { headers: { authorization: `Bearer ${jeton}` } }))
    return lots.flatMap(convertirLBA)
  },
})

const MOTS_FT = ['devops', 'cloud', 'systèmes réseaux', 'cybersécurité', 'intelligence artificielle', 'automatisation', 'développeur']
export function convertirFT(j: any): OffreBrute[] {
  return (j?.resultats ?? []).map((x: any) => ({
    source: 'France Travail', entreprise: x.entreprise?.nom ?? 'Entreprise non précisée', titre: x.intitule, lieu: x.lieuTravail?.libelle ?? '',
    url: x.origineOffre?.urlOrigine ?? `https://candidat.francetravail.fr/offres/recherche/detail/${x.id}`, publieeLe: x.dateCreation ?? null,
    contratBrut: x.alternance ? 'alternance' : (x.natureContrat ?? ''), description: x.description ?? '',
  }))
}
const francetravail = (id: string, secret: string): Source => ({
  nom: 'France Travail', exhaustive: false,
  async lire() {
    const { access_token } = await json('https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=%2Fpartenaire', {
      method: 'POST', body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret, scope: 'api_offresdemploiv2 o2dsoffre' }),
    })
    const recherches = MOTS_FT.flatMap(m => ['alternance', 'stage'].map(c => `${m},${c}`))
    const lots = await enParallele(recherches, 2, m => json(`https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search?${new URLSearchParams({ motsCles: m, publieeDepuis: '31', range: '0-149' })}`, { headers: { authorization: `Bearer ${access_token}` } }))
    return lots.flatMap(convertirFT)
  },
})

export function listerSources(env = process.env): Source[] {
  const e = JSON.parse(readFileSync(join(RACINE, 'entreprises.json'), 'utf8'))
  return [
    ...(env.LBA_JETON ? [labonnealternance(env.LBA_JETON)] : []),
    ...(env.FT_CLIENT_ID && env.FT_CLIENT_SECRET ? [francetravail(env.FT_CLIENT_ID, env.FT_CLIENT_SECRET)] : []),
    bnp, ...SITES.map(parPlanDeSite),
    ...e.smartrecruiters.map(smartrecruiters), ...e.greenhouse.map(greenhouse), ...e.lever.map(lever), ...e.ashby.map(ashby),
  ]
}
