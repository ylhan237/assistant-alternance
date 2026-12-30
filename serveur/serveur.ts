import { createServer, type IncomingMessage } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { RELANCES_MAX, changerStatut, dansJours, enregistrerOffre, noter, ouvrirBase, RACINE, STATUTS, type Base, type Statut } from './base.ts'
import { assembler, chercherSites, demanderClaude, lireCV, redigerMail, redigerRelance } from './cv.ts'
import { envoyerParGmail, imprimerPdf } from './envoi.ts'
import { actualiserEntreprises, EMAIL, enregistrerContact, ENVOIS_PAR_JOUR, trouverContact } from './spontanees.ts'
import { analyser, cleOffre, EXCLUSIONS_MUETTES, trouverContrat } from './filtre.ts'
import { chargerEnv, collecter } from './collecte.ts'

const PORT = 4321
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
class Erreur extends Error { code: number; constructor(code: number, m: string) { super(m); this.code = code } }

const lireOffre = (o: any) => ({ ...o, competences: JSON.parse(o.competences), alertes: JSON.parse(o.alertes) })
const COLONNES = 'id, source, entreprise, titre, lieu, url, publiee_le, contrat, domaine, score, competences, alertes, exclusion, trouvee_le, substr(description, 1, 3000) AS description'

async function corps(req: IncomingMessage): Promise<any> {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new Erreur(415, 'JSON attendu')
  let t = ''
  for await (const m of req) { t += m; if (t.length > 100_000) throw new Erreur(413, 'Trop long') }
  try { return JSON.parse(t || '{}') } catch { throw new Erreur(400, 'JSON invalide') }
}

export function creerServeur(db: Base, lancerCollecte = () => collecter(db), claude = demanderClaude, cvDeBase = lireCV,
  outils = { rediger: redigerMail, relance: redigerRelance, chercherSites, contact: trouverContact, imprimer: imprimerPdf, envoyer: envoyerParGmail, actualiser: actualiserEntreprises }) {
  const travail = { enCours: false, fait: 0, total: 0, erreur: null as string | null }
  const envois = new Set<number>(), relancesEnCours = new Set<number>()
  const relancable = (c: any) => {
    if (!['envoyee', 'relancee'].includes(c.statut)) throw new Erreur(409, 'Seule une candidature envoyée et sans réponse se relance')
    if (c.relances >= RELANCES_MAX) throw new Erreur(409, `Déjà ${RELANCES_MAX} relances : mieux vaut passer à une autre entreprise`)
  }
  let port = PORT
  const entreprise = (id: number) => {
    const e = db.prepare('SELECT * FROM entreprises WHERE id = ?').get(id) as any
    if (!e) throw new Erreur(404, 'Entreprise introuvable')
    return { ...e, projets: JSON.parse(e.projets), alertes: JSON.parse(e.alertes) }
  }
  const cvPdf = (projets: string[]) => outils.imprimer(`http://127.0.0.1:${port}/#apercu/${projets.map(encodeURIComponent).join(',')}`)
  const externe = async <T,>(f: () => Promise<T>) => { try { return await f() } catch (e) { throw e instanceof Erreur ? e : new Erreur(502, (e as Error).message) } }
  const cvEnCours = new Set<number>()
  let enCours = false
  let dernierBilan: unknown = null
  const candidature = (id: number) => {
    const c = db.prepare('SELECT * FROM candidatures WHERE id = ?').get(id) as any
    if (!c) throw new Erreur(404, 'Candidature introuvable')
    const o = c.offre_id ? db.prepare('SELECT contrat FROM offres WHERE id = ?').get(c.offre_id) as any : null
    return { ...c, contrat: o?.contrat ?? trouverContrat(c.titre) ?? 'alternance', suggestion: c.suggestion && JSON.parse(c.suggestion), evenements: db.prepare('SELECT date, texte FROM evenements WHERE candidature_id = ? ORDER BY id DESC').all(id) }
  }

  const jourDe = (d: string) => d.length === 10 ? d : dansJours(0, new Date(d))
  const datesRelances = () => (db.prepare("SELECT date FROM evenements WHERE texte = 'Statut : Relancée'").all() as { date: string }[]).map(e => jourDe(e.date))
  const spontaneesDu = () => (db.prepare('SELECT envoye_le FROM entreprises WHERE envoye_le IS NOT NULL').all() as { envoye_le: string }[]).map(e => jourDe(e.envoye_le))
  const mailsRelance = () => (db.prepare("SELECT date FROM evenements WHERE texte LIKE 'Relance envoyée à %'").all() as { date: string }[]).map(e => jourDe(e.date))
  const envoyesAujourdhui = () => [...spontaneesDu(), ...mailsRelance()].filter(d => d === dansJours(0)).length

  async function api(methode: string, url: URL, req: IncomingMessage): Promise<unknown> {
    const [, , ressource, idTexte, action] = url.pathname.split('/')
    const id = Number(idTexte)
    const route = `${methode} ${ressource}${idTexte ? '/:id' : ''}${action ? `/${action}` : ''}`
    switch (route) {
      case 'GET etat': return {
        enCours, dernierBilan, sources: db.prepare('SELECT * FROM sources ORDER BY erreur IS NULL, lues DESC, nom').all(),
        manquantes: [!process.env.LBA_JETON && 'La bonne alternance', !process.env.FT_CLIENT_ID && 'France Travail', !process.env.GMAIL_MOT_DE_PASSE_APP && 'Gmail'].filter(Boolean),
      }
      case 'GET offres': {
        const ou = url.searchParams.get('vue') === 'ecartees'
          ? `active = 1 AND (decision = 'ignoree' OR (decision IS NULL AND exclusion IS NOT NULL AND exclusion NOT IN (${EXCLUSIONS_MUETTES.map(x => `'${x}'`)})))`
          : "active = 1 AND (decision = 'reprise' OR (decision IS NULL AND exclusion IS NULL))"
        return db.prepare(`SELECT ${COLONNES} FROM offres WHERE ${ou} ORDER BY score DESC, publiee_le DESC LIMIT 500`).all().map(lireOffre)
      }
      case 'POST collecte': {
        await corps(req)
        if (enCours) throw new Erreur(409, 'Une collecte est déjà en cours')
        enCours = true
        lancerCollecte().then(b => { dernierBilan = b }, e => { dernierBilan = { erreur: String(e) } }).finally(() => { enCours = false })
        return { enCours }
      }
      case 'POST offres/:id/ignorer': case 'POST offres/:id/reprendre': {
        await corps(req)
        // « reprise » prime sur les filtres, y compris aux collectes suivantes : le dernier mot revient à l'utilisateur.
        const r = action === 'ignorer' ? db.prepare("UPDATE offres SET decision = 'ignoree' WHERE id = ?").run(id)
          : db.prepare("UPDATE offres SET decision = 'reprise' WHERE id = ?").run(id)
        if (!r.changes) throw new Erreur(404, 'Offre introuvable')
        return { ok: true }
      }
      case 'POST offres/:id/suivre': {
        await corps(req)
        const o = db.prepare('SELECT * FROM offres WHERE id = ?').get(id) as any
        if (!o) throw new Erreur(404, 'Offre introuvable')
        const deja = db.prepare('SELECT id FROM candidatures WHERE offre_id = ?').get(id) as any
        if (deja) return candidature(deja.id)
        const n = Number(db.prepare("INSERT INTO candidatures (offre_id, entreprise, titre, lieu, url, statut, creee_le) VALUES (?,?,?,?,?,'a_postuler',?)")
          .run(id, o.entreprise, o.titre, o.lieu, o.url, new Date().toISOString()).lastInsertRowid)
        db.prepare("UPDATE offres SET decision = 'suivie' WHERE id = ?").run(id)
        noter(db, n, 'Ajoutée au suivi')
        return candidature(n)
      }
      case 'POST offres': {
        const b = await corps(req)
        const champ = (n: string) => String(b[n] ?? '').trim()
        if (!champ('titre') || !champ('entreprise') || champ('description').length < 80) throw new Erreur(400, "Indique le poste, l'entreprise et le texte complet de l'annonce")
        if (champ('url') && !/^https?:\/\//i.test(champ('url'))) throw new Erreur(400, 'Le lien doit commencer par http:// ou https://')
        const o = { source: 'Ajout manuel', entreprise: champ('entreprise'), titre: champ('titre'), lieu: champ('lieu'), url: champ('url'), description: champ('description'), publieeLe: null }
        const a = analyser(o)
        enregistrerOffre(db, o, a, new Date().toISOString())
        const { id: n } = db.prepare('SELECT id FROM offres WHERE cle = ?').get(cleOffre(o)) as { id: number }
        // Ajoutée à la main, donc voulue : elle reste visible, et le motif d'exclusion éventuel aussi.
        db.prepare("UPDATE offres SET decision = 'reprise' WHERE id = ? AND decision IS NULL").run(n)
        return { id: n, exclusion: a.exclusion }
      }
      case 'POST offres/:id/texte': {
        const b = await corps(req)
        const o = db.prepare('SELECT * FROM offres WHERE id = ?').get(id) as any
        if (!o) throw new Erreur(404, 'Offre introuvable')
        const description = String(b.description ?? '').trim()
        if (description.length < 80) throw new Erreur(400, "Colle le texte complet de l'annonce")
        const a = analyser({ ...o, description, publieeLe: o.publiee_le, contratBrut: o.contrat ?? '' })
        db.prepare('UPDATE offres SET description = ?, score = ?, competences = ?, alertes = ?, exclusion = ? WHERE id = ?')
          .run(description, a.score, JSON.stringify(a.competences), JSON.stringify(a.alertes), a.exclusion, id)
        return { exclusion: a.exclusion }
      }
      case 'GET cv': return db.prepare(`SELECT o.id, o.titre, o.entreprise, v.date AS adapte_le FROM offres o LEFT JOIN cv_adaptes v ON v.offre_id = o.id LEFT JOIN candidatures c ON c.offre_id = o.id
        WHERE v.offre_id IS NOT NULL OR c.statut = 'a_postuler' ORDER BY v.date DESC, o.id DESC`).all()
      case 'GET cv/:id': case 'POST cv/:id': case 'PUT cv/:id': {
        const b = methode === 'GET' ? null : await corps(req)
        const o = db.prepare(`SELECT ${COLONNES}, length(description) AS taille FROM offres WHERE id = ?`).get(id) as any
        if (!o) throw new Erreur(404, 'Offre introuvable')
        const garder = (x: unknown) => db.prepare('INSERT INTO cv_adaptes (offre_id, contenu, date) VALUES (?,?,?) ON CONFLICT(offre_id) DO UPDATE SET contenu = excluded.contenu, date = excluded.date').run(id, JSON.stringify(x), new Date().toISOString())
        if (methode === 'PUT') {
          if (!b?.cv?.nom || !Array.isArray(b.cv.experiences)) throw new Erreur(400, 'CV invalide')
          garder(b)
        }
        if (methode === 'POST') {
          if (!o.description) throw new Erreur(400, "Colle d'abord le texte de l'annonce")
          if (cvEnCours.has(id)) throw new Erreur(409, 'Adaptation déjà en cours')
          cvEnCours.add(id)
          try {
            const base = cvDeBase()
            const complet = db.prepare('SELECT titre, entreprise, contrat, description FROM offres WHERE id = ?').get(id) as any
            garder(assembler(base, await claude(base, complet), `${complet.titre} ${complet.description}`))
          } catch (e) { throw new Erreur(502, (e as Error).message) } finally { cvEnCours.delete(id) }
        }
        const v = db.prepare('SELECT contenu FROM cv_adaptes WHERE offre_id = ?').get(id) as any
        return { offre: lireOffre(o), adaptation: v ? JSON.parse(v.contenu) : null, original: cvDeBase() }
      }
      case 'GET cv-base': return cvDeBase()
      case 'GET cv-pdf': return externe(() => cvPdf((url.searchParams.get('projets') ?? '').split(',').filter(p => /^[\w-]+$/.test(p))))
      case 'GET entreprises': return { travail, restants: ENVOIS_PAR_JOUR - envoyesAujourdhui(),
        liste: (db.prepare('SELECT * FROM entreprises WHERE ecartee = 0 ORDER BY envoye_le IS NOT NULL, email IS NULL, type_email = \'recrutement\' DESC, carriere IS NULL, site IS NULL, nom').all() as any[]).map(e => ({ ...e, extrait: undefined, projets: JSON.parse(e.projets), alertes: JSON.parse(e.alertes) })) }
      case 'POST entreprises': {
        const b = await corps(req)
        const nom = String(b.nom ?? '').trim(), email = String(b.email ?? '').trim()
        if (!nom || !EMAIL.test(email)) throw new Erreur(400, "Indique le nom de l'entreprise et une adresse e-mail valide")
        return entreprise(Number(db.prepare("INSERT INTO entreprises (nom, email, secteur, extrait) VALUES (?,?,?,?)").run(nom, email, String(b.secteur ?? '').trim(), String(b.secteur ?? '').trim()).lastInsertRowid))
      }
      case 'POST recherche-entreprises': {
        await corps(req)
        if (travail.enCours) throw new Erreur(409, 'Une recherche est déjà en cours')
        if (!process.env.LBA_JETON) throw new Erreur(400, 'La clé La bonne alternance manque dans le fichier .env')
        Object.assign(travail, { enCours: true, fait: 0, total: 0, erreur: null })
        outils.actualiser(db, (fait, total) => Object.assign(travail, { fait, total })).catch(e => { travail.erreur = (e as Error).message }).finally(() => { travail.enCours = false })
        return travail
      }
      case 'POST entreprises/:id/chercher': {
        await corps(req)
        const e = entreprise(id)
        if (!e.siret) throw new Erreur(400, 'Entreprise ajoutée à la main : complète toi-même son adresse')
        await externe(async () => { const d = await outils.chercherSites(e); enregistrerContact(db, id, d.length ? await outils.contact(e, d) : null) })
        db.prepare('UPDATE entreprises SET web_le = ? WHERE id = ?').run(new Date().toISOString(), id)
        return entreprise(id)
      }
      case 'POST entreprises/:id/rediger': {
        await corps(req)
        const e = entreprise(id)
        const m = await externe(() => outils.rediger(cvDeBase(), { nom: e.nom, secteur: e.secteur, adresse: e.adresse, extrait: e.extrait }))
        db.prepare('UPDATE entreprises SET objet = ?, corps = ?, projets = ?, alertes = ? WHERE id = ?').run(m.objet, m.corps, JSON.stringify(m.projets), JSON.stringify(m.alertes), id)
        return entreprise(id)
      }
      case 'POST entreprises/:id/ecarter': {
        await corps(req); entreprise(id)
        db.prepare('UPDATE entreprises SET ecartee = 1 WHERE id = ?').run(id)
        return { ok: true }
      }
      case 'PATCH entreprises/:id': {
        const b = await corps(req)
        const e = entreprise(id)
        if (b.email && !EMAIL.test(String(b.email).trim())) throw new Erreur(400, 'Adresse e-mail invalide')
        const champ = (n: string) => b[n] === undefined ? e[n] : String(b[n]).trim() || null
        db.prepare('UPDATE entreprises SET email = ?, objet = ?, corps = ? WHERE id = ?').run(champ('email'), champ('objet')?.replace(/\s+/g, ' ') ?? null, champ('corps'), id)
        return entreprise(id)
      }
      case 'POST entreprises/:id/tester': case 'POST entreprises/:id/envoyer': {
        const b = await corps(req)
        const e = entreprise(id), test = action === 'tester'
        if (!e.objet || !e.corps) throw new Erreur(400, "Rédige d'abord le mail")
        const a = test ? process.env.GMAIL_ADRESSE : e.email
        if (!a) throw new Erreur(400, test ? 'Gmail n’est pas configuré dans le fichier .env' : "Indique d'abord une adresse e-mail")
        if (!test) {
          // L'écran renvoie l'adresse affichée dans la confirmation : on n'écrit jamais à une autre.
          if (b.confirme !== e.email) throw new Erreur(409, "L'adresse a changé, vérifie-la avant d'envoyer")
          if (e.envoye_le) throw new Erreur(409, 'Tu as déjà écrit à cette entreprise')
          if (envoyesAujourdhui() + envois.size + relancesEnCours.size >= ENVOIS_PAR_JOUR) throw new Erreur(429, `${ENVOIS_PAR_JOUR} envois aujourd'hui : reprends demain, pour ne pas passer en indésirable`)
        }
        if (envois.has(id)) throw new Erreur(409, 'Envoi déjà en cours')
        envois.add(id)
        try {
          const messageId = await externe(async () => outils.envoyer({ a, objet: test ? `[Test] ${e.objet}` : e.objet, corps: e.corps, pdf: await cvPdf(e.projets), nomPdf: `CV ${cvDeBase().nom}.pdf` }))
          if (test) return e
          const n = Number(db.prepare("INSERT INTO candidatures (entreprise, titre, lieu, url, statut, creee_le, email, message_id, mail_objet, mail_corps) VALUES (?,'Candidature spontanée',?,?,'a_postuler',?,?,?,?,?)").run(e.nom, e.adresse, e.site ?? '', new Date().toISOString(), e.email, messageId, e.objet, e.corps).lastInsertRowid)
          changerStatut(db, n, 'envoyee')
          noter(db, n, `Mail envoyé à ${e.email} : ${e.objet}`)
          db.prepare('UPDATE entreprises SET envoye_le = ?, candidature_id = ? WHERE id = ?').run(new Date().toISOString(), n, id)
          return entreprise(id)
        } finally { envois.delete(id) }
      }
      case 'GET jour': {
        const jour = dansJours(0), d = new Date(), lundi = dansJours(-((d.getDay() + 6) % 7))
        const offres = (db.prepare('SELECT id FROM candidatures WHERE envoyee_le IS NOT NULL AND id NOT IN (SELECT candidature_id FROM entreprises WHERE candidature_id IS NOT NULL)').all() as { id: number }[]).map(c => candidature(c.id))
        const datesDe = (stage: boolean) => offres.filter(c => (c.contrat === 'stage') === stage).map(c => c.envoyee_le as string)
        const compter = (dates: string[]) => ({ jour: dates.filter(x => x === jour).length, semaine: dates.filter(x => x >= lundi).length })
        return { alternances: compter(datesDe(false)), stages: compter(datesDe(true)), mails: compter(spontaneesDu()), relances: compter(datesRelances()) }
      }
      case 'POST candidatures/:id/relance': {
        await corps(req)
        const c = candidature(id)
        relancable(c)
        const offre = c.offre_id ? (db.prepare('SELECT description FROM offres WHERE id = ?').get(c.offre_id) as any)?.description ?? '' : ''
        const m = await externe(() => outils.relance(cvDeBase(), { entreprise: c.entreprise, titre: c.titre, envoyee: c.envoyee_le ?? '', relance: c.relances + 1, mailInitial: c.mail_corps ?? '', offre }))
        // Répondre dans le fil d'origine garde le premier mail et le CV sous les yeux du recruteur.
        db.prepare('UPDATE candidatures SET relance_objet = ?, relance_corps = ? WHERE id = ?').run(c.message_id && c.mail_objet ? `Re: ${c.mail_objet}` : m.objet, m.corps, id)
        return candidature(id)
      }
      case 'POST candidatures/:id/relancer': {
        const b = await corps(req)
        const c = candidature(id)
        relancable(c)
        if (!c.relance_objet || !c.relance_corps) throw new Erreur(400, "Rédige d'abord la relance")
        if (!c.email) throw new Erreur(400, "Indique d'abord une adresse e-mail")
        if (b.confirme !== c.email) throw new Erreur(409, "L'adresse a changé, vérifie-la avant d'envoyer")
        if (relancesEnCours.has(id)) throw new Erreur(409, 'Envoi déjà en cours')
        if (envoyesAujourdhui() + envois.size + relancesEnCours.size >= ENVOIS_PAR_JOUR) throw new Erreur(429, `${ENVOIS_PAR_JOUR} envois aujourd'hui : reprends demain, pour ne pas passer en indésirable`)
        relancesEnCours.add(id)
        try {
          await externe(async () => outils.envoyer({ a: c.email, objet: c.relance_objet, corps: c.relance_corps, repondA: c.message_id }))
          noter(db, id, `Relance envoyée à ${c.email} : ${c.relance_objet}`)
          changerStatut(db, id, 'relancee')
          return candidature(id)
        } finally { relancesEnCours.delete(id) }
      }
      case 'GET candidatures': return (db.prepare('SELECT id FROM candidatures ORDER BY COALESCE(relance_le, ?), id DESC').all('9999') as any[]).map(c => candidature(c.id))
      case 'POST candidatures': {
        const b = await corps(req)
        if (!b.entreprise?.trim() || !b.titre?.trim()) throw new Erreur(400, "L'entreprise et le poste sont obligatoires")
        if (b.url && !/^https?:\/\//i.test(b.url)) throw new Erreur(400, 'Le lien doit commencer par http:// ou https://')
        const n = Number(db.prepare("INSERT INTO candidatures (entreprise, titre, lieu, url, statut, creee_le) VALUES (?,?,?,?,'a_postuler',?)")
          .run(b.entreprise.trim(), b.titre.trim(), b.lieu ?? '', b.url ?? '', new Date().toISOString()).lastInsertRowid)
        noter(db, n, 'Ajoutée à la main')
        if (b.statut && b.statut !== 'a_postuler' && STATUTS.includes(b.statut)) changerStatut(db, n, b.statut)
        return candidature(n)
      }
      case 'PATCH candidatures/:id': {
        const b = await corps(req)
        candidature(id)
        if (b.statut !== undefined) { if (!STATUTS.includes(b.statut)) throw new Erreur(400, 'Statut inconnu'); changerStatut(db, id, b.statut as Statut) }
        if (b.notes !== undefined) db.prepare('UPDATE candidatures SET notes = ? WHERE id = ?').run(String(b.notes), id)
        if (b.relance_le !== undefined) {
          if (b.relance_le && !/^\d{4}-\d{2}-\d{2}$/.test(b.relance_le)) throw new Erreur(400, 'Date invalide')
          db.prepare('UPDATE candidatures SET relance_le = ? WHERE id = ?').run(b.relance_le || null, id)
        }
        if (b.email && !EMAIL.test(String(b.email).trim())) throw new Erreur(400, 'Adresse e-mail invalide')
        for (const n of ['email', 'relance_objet', 'relance_corps']) if (b[n] !== undefined) db.prepare(`UPDATE candidatures SET ${n} = ? WHERE id = ?`).run(String(b[n]).trim() || null, id)
        if (b.suggestion === null) db.prepare('UPDATE candidatures SET suggestion = NULL WHERE id = ?').run(id)
        return candidature(id)
      }
      case 'DELETE candidatures/:id': {
        const c = candidature(id)
        db.prepare('DELETE FROM candidatures WHERE id = ?').run(id)
        if (c.offre_id) db.prepare("UPDATE offres SET decision = 'reprise' WHERE id = ?").run(c.offre_id)
        return { ok: true }
      }
    }
    throw new Erreur(404, 'Route inconnue')
  }

  const serveur = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const repondre = (code: number, x: unknown) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(x)) }
    try {
      // Refuse les requêtes venant d'un autre site ouvert dans le navigateur.
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) throw new Erreur(403, 'Accès local uniquement')
      const origine = req.headers.origin
      if (origine && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origine)) throw new Erreur(403, 'Origine refusée')
      if (url.pathname.startsWith('/api/')) {
        const r = await api(req.method ?? 'GET', url, req)
        if (Buffer.isBuffer(r)) { res.writeHead(200, { 'content-type': 'application/pdf' }).end(r); return }
        return repondre(200, r)
      }
      const dist = join(RACINE, 'dist')
      const chemin = normalize(join(dist, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)))
      if (!chemin.startsWith(dist)) throw new Erreur(403, 'Interdit')
      const contenu = await readFile(chemin).catch(() => { throw new Erreur(404, "Fichier absent. Lance d'abord npm run build.") })
      res.writeHead(200, { 'content-type': TYPES[extname(chemin)] ?? 'application/octet-stream' }).end(contenu)
    } catch (e) {
      if (!(e instanceof Erreur)) console.error(e)
      repondre(e instanceof Erreur ? e.code : 500, { erreur: e instanceof Erreur ? e.message : 'Erreur interne' })
    }
  })
  serveur.on('listening', () => { const a = serveur.address(); if (a && typeof a === 'object') port = a.port })
  return serveur
}

if (import.meta.main) {
  chargerEnv()
  creerServeur(ouvrirBase()).listen(PORT, '127.0.0.1', () => console.log(`Assistant alternance : http://localhost:${PORT} (${dansJours(0)})`))
}
