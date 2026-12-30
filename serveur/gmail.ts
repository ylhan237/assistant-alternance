// Lecture seule : les boîtes sont ouvertes en readOnly, rien n'est envoyé, déplacé ni marqué comme lu.
import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import { noter, type Base, type Statut } from './base.ts'
import { normaliser, texteDepuisHtml, trouverContrat, trouverDomaine, type OffreBrute } from './filtre.ts'

export interface Mail { id: string; de: string; sujet: string; date: Date; html: string; texte: string }

const SITES: [RegExp, string][] = [
  [/linkedin\.com/i, 'LinkedIn'], [/indeed\.com/i, 'Indeed'], [/hellowork/i, 'HelloWork'],
  [/welcometothejungle|wttj/i, 'Welcome to the Jungle'], [/apec\.fr/i, 'Apec'], [/jobteaser/i, 'JobTeaser'],
]

/** Dans un mail d'alerte, chaque offre est un lien dont le texte est l'intitulé du poste. */
export function offresDepuisMail(m: Mail): OffreBrute[] {
  const site = SITES.find(([r]) => r.test(m.de))?.[1]
  if (!site) return []
  const res = new Map<string, OffreBrute>()
  for (const [, brut, contenu] of m.html.matchAll(/<a\b[^>]*?href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const titre = texteDepuisHtml(contenu).split('\n')[0].trim()
    let url = brut.replace(/&amp;/g, '&')
    if (!/^https?:\/\//i.test(url) || titre.length < 8 || titre.length > 160 || !trouverDomaine(titre)) continue
    if (/^(voir|see|gerer|modifier|toutes|view|manage)\b/.test(normaliser(titre)) || /\b\d+ (nouvelles? )?offres?\b/.test(normaliser(titre))) continue
    const id = url.match(/linkedin\.com\/(?:comm\/)?jobs\/view\/(?:[^/?]*-)?(\d+)/)?.[1]
    if (id) url = `https://www.linkedin.com/jobs/view/${id}`
    res.set(id ?? normaliser(titre), {
      source: `Alerte ${site}`, entreprise: `Voir sur ${site}`, titre, lieu: id ? `Annonce ${id}` : '', url, description: '',
      publieeLe: m.date.toISOString(), contratBrut: trouverContrat(m.sujet) ?? '',
    })
  }
  return [...res.values()]
}

export function classerReponse(sujet: string, texte: string): Statut | 'accuse' | null {
  const t = normaliser(`${sujet} ${texte}`)
  if (/(pas (donner|donne) (une )?suite|pas (ete )?retenu\w*|suite (defavorable|negative)|not (to )?(move|moving) forward|regret to inform|regrettons)/.test(t)) return 'refusee'
  if (/(convi\w+ (a|pour) un entretien|vous rencontrer|planifier un (entretien|echange)|proposer un (entretien|echange)|vos disponibilites|schedule an interview)/.test(t)) return 'entretien'
  if (/(bien recu votre candidature|accuse reception|candidature (a|est) (bien )?(ete )?(recue|enregistree|prise en compte)|received your application)/.test(t)) return 'accuse'
  return null
}

/** Rapproche un mail d'une candidature suivie. Le statut est proposé, jamais changé d'office. */
export function rapprocherMail(db: Base, m: Mail): boolean {
  const entete = ` ${normaliser(`${m.de} ${m.sujet}`).replace(/[^a-z0-9]+/g, ' ')} `
  const suivies = db.prepare("SELECT id, entreprise FROM candidatures WHERE statut IN ('envoyee','relancee','entretien')").all() as { id: number; entreprise: string }[]
  const trouvees = suivies.filter(c => { const n = normaliser(c.entreprise).replace(/[^a-z0-9]+/g, ' ').trim(); return n.length >= 3 && entete.includes(` ${n} `) })
  if (!trouvees.length) return false
  const type = classerReponse(m.sujet, m.texte)
  // Plusieurs candidatures dans la même entreprise : on note le mail partout, sans deviner laquelle est concernée.
  for (const c of trouvees) {
    noter(db, c.id, `Mail reçu : ${m.sujet}`)
    if (type && type !== 'accuse') db.prepare('UPDATE candidatures SET suggestion = ? WHERE id = ?').run(JSON.stringify({ statut: type, sujet: m.sujet }), c.id)
  }
  return true
}

export async function lireGmail(db: Base, env = process.env): Promise<OffreBrute[]> {
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, logger: false, auth: { user: env.GMAIL_ADRESSE!, pass: env.GMAIL_MOT_DE_PASSE_APP!.replace(/\s/g, '') } })
  const offres: OffreBrute[] = []
  const lire = async (boite: string, jours: number, traiter: (m: Mail) => void) => {
    const verrou = await client.getMailboxLock(boite, { readOnly: true })
    try {
      const uids = (await client.search({ since: new Date(Date.now() - jours * 864e5) }, { uid: true })) || []
      if (!uids.length) return
      for await (const msg of client.fetch(uids, { envelope: true, source: { maxLength: 2_000_000 } }, { uid: true })) {
        const id = `${boite}:${msg.envelope?.messageId ?? msg.uid}`
        if (!msg.source || db.prepare('SELECT 1 FROM mails_vus WHERE id = ?').get(id)) continue
        const p = await simpleParser(msg.source)
        traiter({ id, de: p.from?.text ?? '', sujet: p.subject ?? '', date: p.date ?? new Date(), html: p.html || '', texte: (p.text ?? '').slice(0, 5000) })
        db.prepare('INSERT OR IGNORE INTO mails_vus (id) VALUES (?)').run(id)
      }
    } finally { verrou.release() }
  }
  await client.connect()
  try {
    await lire('INBOX', 7, m => { rapprocherMail(db, m) })
    await lire(env.GMAIL_LIBELLE || 'Alertes emploi', 7, m => { offres.push(...offresDepuisMail(m)) })
  } finally { await client.logout().catch(() => {}) }
  return offres
}
