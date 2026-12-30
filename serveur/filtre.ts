// Règles de tri : fonctions pures, sans réseau ni base, donc faciles à tester.
export type Contrat = 'alternance' | 'stage'
export type Domaine = 'devops' | 'cyber' | 'sysreseau' | 'ia' | 'dev'

export interface OffreBrute {
  source: string
  entreprise: string
  titre: string
  lieu: string
  url: string
  description: string
  publieeLe: string | null
  /** Indication de contrat donnée par la source, en plus du titre. */
  contratBrut?: string
  horsFrance?: boolean
}
export interface Analyse {
  contrat: Contrat | null
  domaine: Domaine | null
  score: number
  competences: string[]
  alertes: string[]
  exclusion: string | null
}

export const normaliser = (t: string) =>
  t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim()

export function texteDepuisHtml(html: string): string {
  const entites: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', apos: "'", rsquo: "'", eacute: 'é', egrave: 'è', agrave: 'à', ecirc: 'ê', ccedil: 'ç' }
  const decoder = (s: string) =>
    s.replace(/&#(x?)([0-9a-f]+);/gi, (m, x, n) => { const c = parseInt(n, x ? 16 : 10); return c <= 0x10ffff ? String.fromCodePoint(c) : m })
      .replace(/&(\w+);/g, (m, n) => entites[n] ?? m)
  // Greenhouse renvoie du HTML lui-même échappé : on décode avant et après le retrait des balises.
  const source = /^\s*&lt;/.test(html) ? decoder(html) : html
  return decoder(source.replace(/<(br|\/p|\/li|\/h\d|\/div)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
}

export function trouverContrat(texte: string): Contrat | null {
  const t = normaliser(texte)
  if (/\b(alternan(ce|t|te|ts|tes)|apprenti(e|s|es|ssage)?|apprenticeship|professionnalisation|work-study)\b/.test(t)) return 'alternance'
  if (/\b(stages?|stagiaires?|intern|interns|internships?|trainee|pfe|sfe)\b/.test(t)) return 'stage'
  return null
}

const HORS_SUJET = /\b(commercial(e|es)?|business develop\w*|sales|vente|marketing|communication|recrut\w*|ressources humaines|rh|hr|juridique|legal|compta\w*|accounting|tax|controle de gestion|talent acquisition|mecanique|hydraulique|genie civil|ferroviaire|btp|electricite|acheteu\w*|achats|graphi\w*|ui designer|artist|reseaux? (sociaux|electriques?|d'eau|eau|gaz|de chaleur))\b/

// L'ordre suit les priorités : la première famille reconnue l'emporte.
const DOMAINES: [Domaine, RegExp][] = [
  ['devops', /\b(devops|devsecops|sre|site reliability|cloud|kubernetes|platform engineer\w*|infrastructures?|infra|finops|ci\/cd|aws|azure|gcp|terraform)\b/],
  ['cyber', /\b(cyber\w*|security|securite (informatique|des systemes|des si|du si|si|cloud|applicative|operationnelle|reseaux?)|ssi|rssi|soc|pentest\w*|iam|grc)\b/],
  ['sysreseau', /\b(systemes?( d'exploitation)?( informatiques?)? ?(et|&|\/|,|-) ?(des )?reseaux?|reseaux? ?(et|&|\/|,|-) ?(des )?(systemes?|telecoms?|securite)|(admin\w*|ingenieur|technicien\w*) (des )?(systemes?|reseaux?)|sysadmin|network|telecoms?|linux|virtualisation|help ?desk|support (informatique|it|utilisateurs?|applicatif|n[123])|informatique|system administrator)\b/],
  ['ia', /\b(ia|ai|intelligence artificielle|machine learning|ml|mlops|llm|nlp|deep learning|data (engineer\w*|scientist|science)|automatisation|automation|rpa|agentique|agentic)\b/],
  ['dev', /\b(developpeu(r|rs|se|ses)|developer|dev|software|logiciels?|full ?-?stack|back ?-?end|front ?-?end|java|python|golang|react|angular|node\.?js|developpement (web|logiciel|informatique|mobile|java|python|back|front|full|applicati\w*|d'appli\w*))\b/],
]

export function trouverDomaine(titre: string): Domaine | null {
  const t = normaliser(titre)
  if (HORS_SUJET.test(t)) return null
  return DOMAINES.find(([, r]) => r.test(t))?.[0] ?? null
}

/** Compétences présentes sur le CV. */
export const COMPETENCES: [string, RegExp][] = [
  ['AWS', /\b(aws|amazon web services)\b/], ['Azure', /\bazure\b/], ['GCP', /\b(gcp|google cloud)\b/],
  ['Docker', /\b(docker|conteneur\w*)\b/], ['Kubernetes', /\b(kubernetes|k8s)\b/], ['Terraform', /\bterraform\b/],
  ['Ansible', /\bansible\b/], ['CI/CD', /\b(ci ?\/ ?cd|integration continue|gitlab|github actions)\b/], ['GitOps', /\b(gitops|argo ?cd)\b/],
  ['Python', /\bpython\b/], ['Go', /\bgolang\b/], ['Java', /\bjava\b/], ['Bash', /\b(bash|shell)\b/], ['API REST', /\b(rest|api)\b/],
  ['Node.js', /\bnode\.?js\b/], ['LLM / agents IA', /\b(llm|agents? ia|ia generative|genai|generative ai)\b/],
  ['DevSecOps', /\b(devsecops|trivy|cspm|sast|dast)\b/], ['Observabilité', /\b(datadog|prometheus|grafana|observabilite|observability|supervision)\b/],
  ['Linux', /\blinux\b/], ['Réseaux', /\b(tcp\/ip|dns|dhcp|vpn|firewall|pare-feu|cisco|ccna)\b/], ['Agile', /\b(agile|scrum|jira)\b/],
]

export function exigeNationalite(description: string): boolean {
  const t = normaliser(description)
  const motif = /(nationalite francaise|de nationalite francais|citoyennete francaise|french (nationality|national|citizen(ship)?)\b|ressortissants? (francais|de l'union europeenne|de l'ue))/g
  for (const m of t.matchAll(motif)) {
    const contexte = t.slice(Math.max(0, m.index - 45), m.index + m[0].length + 45)
    if (!/(sans condition|sans exigence|pas (requise|exigee|obligatoire|necessaire|besoin)|non (requise|exigee|obligatoire)|n'est pas|not required|quelle que soit)/.test(contexte)) return true
  }
  return false
}

const ECOLES = /\b(iscod|openclassrooms|studi|aurlom|walter learning|mydigitalschool|ipssi|sup de vinci|nexa|digital college|digital school|hetic|esgi|efrei|epsi|ynov|supinfo|epitech|cesi|ifocop|igensia|iziaformation|ecole|campus|cfa|business school|formation|academy|universite)\b/
const PHRASES_ECOLE = /(notre (ecole|centre de formation|cfa|campus)|(une de |l'une de )?(nos|ses) entreprises? partenaires?|formation (gratuite|100 ?% financee|prise en charge)|(pour|chez) (notre|son) entreprise partenaire)/

// Priorités du profil : DevOps et cloud, puis développement, cyber et le reste. Le support passe après.
const POINTS_DOMAINE: Record<Domaine, number> = { devops: 35, dev: 28, cyber: 28, ia: 25, sysreseau: 24 }
const POINTS_SUPPORT = 8

/** Support et postes de technicien, sauf si le titre parle aussi de DevOps, de cloud ou de développement. */
export function estSupport(titre: string): boolean {
  const t = normaliser(titre)
  return /\b(support|help ?desk|hotline|technicien\w*|assistance|service client)\b/.test(t) && !/\b(dev\w*|cloud|sre|kubernetes|software|logiciels? embarques?)\b/.test(t)
}

/** Début de l'alerte posée quand seul le sujet du mail indique le contrat. */
export const CONTRAT_A_VERIFIER = 'Contrat à vérifier'

export function analyser(o: OffreBrute, maintenant = new Date()): Analyse {
  // Dans une alerte e-mail, le sujet décrit la recherche, pas chaque offre : ce contrat n'est qu'une supposition.
  const alerteMail = o.source.startsWith('Alerte ')
  const contratLu = trouverContrat(o.titre) ?? (alerteMail ? trouverContrat(o.description) : null)
  const contrat = contratLu ?? trouverContrat(o.contratBrut ?? '')
  const incertain = alerteMail && !contratLu && contrat !== null
  const domaine = trouverDomaine(o.titre)
  const corps = normaliser(`${o.titre} ${o.description}`)
  const competences = COMPETENCES.filter(([, r]) => r.test(corps)).map(([n]) => n)
  const alertes: string[] = []
  if (incertain) alertes.push(`${CONTRAT_A_VERIFIER} : le titre ne précise ni alternance ni stage`)
  if (!o.description) alertes.push('Texte complet non lu : vérifie la condition de nationalité')
  if (/(habilitation (de |au )?(securite|defense|secret|niveau|confidentiel)|secret[- ]defense|security clearance|habilitable)/.test(corps))
    alertes.push('Habilitation mentionnée : elle peut exiger la nationalité française')

  if (/\b(defense (et|&) securite|securite (et|&) defense|militaires?|tactiques?|armement)\b/.test(normaliser(o.titre)) || /^thales\b/i.test(o.entreprise))
    alertes.push('Secteur défense : demande si la nationalité française est exigée')

  const ageJours = o.publieeLe ? (maintenant.getTime() - Date.parse(o.publieeLe)) / 864e5 : null
  if (ageJours !== null && ageJours > 90) alertes.push('Annonce de plus de 3 mois : vérifie la date de début et si elle est encore ouverte')
  const fraicheur = ageJours === null || Number.isNaN(ageJours) ? 5 : ageJours <= 3 ? 15 : ageJours <= 7 ? 11 : ageJours <= 30 ? 6 : 0
  const score = Math.min(100, (incertain ? 5 : contrat === 'alternance' ? 25 : contrat ? 12 : 0) + (domaine ? (estSupport(o.titre) ? POINTS_SUPPORT : POINTS_DOMAINE[domaine]) : 0) + Math.min(25, competences.length * 4) + fraicheur)

  let exclusion: string | null = null
  if (!contrat) exclusion = 'Ni alternance ni stage'
  else if (alerteMail && !trouverContrat(o.titre) && /\b(cdi|cdd|freelance|interim)\b/.test(normaliser(o.titre))) exclusion = 'CDI, CDD, intérim ou freelance'
  else if (o.horsFrance) exclusion = 'Hors de France'
  else if (!domaine) exclusion = 'Hors domaine'
  else if (/\breconversion\b/.test(normaliser(o.titre))) exclusion = 'Parcours de reconversion'
  else if (exigeNationalite(o.description)) exclusion = 'Nationalité française ou européenne demandée'
  else if (ECOLES.test(normaliser(o.entreprise)) || (!o.source.startsWith('Site carrière') && PHRASES_ECOLE.test(corps))) exclusion = 'École ou centre de formation probable'
  return { contrat, domaine, score, competences, alertes, exclusion }
}

/** Motifs sans intérêt pour l'utilisateur : ces offres ne sont pas montrées dans Écartées. */
export const EXCLUSIONS_MUETTES = ['Ni alternance ni stage', 'Hors domaine', 'Hors de France']

export const cleOffre = (o: Pick<OffreBrute, 'entreprise' | 'titre' | 'lieu'>) =>
  [o.entreprise, o.titre.replace(/\(?\b[HFMX](\s*\/\s*(H|F|M|X|NB|D))+\b\)?/gi, ' '), o.lieu.split(',')[0]]
    .map(t => normaliser(t).replace(/[^a-z0-9]+/g, ' ').trim()).join('|')
