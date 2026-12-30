import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { cleOffre, type Analyse, type OffreBrute } from './filtre.ts'

export const RACINE = join(import.meta.dirname, '..')
export const STATUTS = ['a_postuler', 'envoyee', 'relancee', 'entretien', 'acceptee', 'refusee'] as const
export type Statut = (typeof STATUTS)[number]

export function ouvrirBase(chemin?: string) {
  if (!chemin) {
    mkdirSync(join(RACINE, 'donnees'), { recursive: true })
    chemin = join(RACINE, 'donnees', 'alternance.db')
  }
  const db = new DatabaseSync(chemin)
  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS offres (
      id INTEGER PRIMARY KEY, cle TEXT UNIQUE NOT NULL, source TEXT NOT NULL, entreprise TEXT NOT NULL,
      titre TEXT NOT NULL, lieu TEXT NOT NULL, url TEXT NOT NULL, description TEXT NOT NULL, publiee_le TEXT,
      contrat TEXT, domaine TEXT, score INTEGER NOT NULL, competences TEXT NOT NULL, alertes TEXT NOT NULL,
      exclusion TEXT, trouvee_le TEXT NOT NULL, vue_le TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
      decision TEXT);
    CREATE TABLE IF NOT EXISTS candidatures (
      id INTEGER PRIMARY KEY, offre_id INTEGER UNIQUE REFERENCES offres(id), entreprise TEXT NOT NULL,
      titre TEXT NOT NULL, lieu TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', statut TEXT NOT NULL,
      envoyee_le TEXT, relance_le TEXT, notes TEXT NOT NULL DEFAULT '', creee_le TEXT NOT NULL, suggestion TEXT);
    CREATE TABLE IF NOT EXISTS evenements (
      id INTEGER PRIMARY KEY, candidature_id INTEGER NOT NULL REFERENCES candidatures(id) ON DELETE CASCADE,
      date TEXT NOT NULL, texte TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sources (nom TEXT PRIMARY KEY, date TEXT NOT NULL, lues INTEGER NOT NULL, erreur TEXT);
    CREATE TABLE IF NOT EXISTS cv_adaptes (offre_id INTEGER PRIMARY KEY REFERENCES offres(id), contenu TEXT NOT NULL, date TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS offres_url ON offres(url);
    CREATE TABLE IF NOT EXISTS entreprises (
      id INTEGER PRIMARY KEY, siret TEXT UNIQUE, nom TEXT NOT NULL, taille TEXT NOT NULL DEFAULT '', secteur TEXT NOT NULL DEFAULT '', adresse TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '',
      site TEXT, email TEXT, type_email TEXT, page TEXT, carriere TEXT, preuve TEXT, extrait TEXT NOT NULL DEFAULT '', cherche_le TEXT, web_le TEXT, ecartee INTEGER NOT NULL DEFAULT 0,
      objet TEXT, corps TEXT, projets TEXT NOT NULL DEFAULT '[]', alertes TEXT NOT NULL DEFAULT '[]', envoye_le TEXT, candidature_id INTEGER REFERENCES candidatures(id) ON DELETE SET NULL);
    CREATE TABLE IF NOT EXISTS mails_vus (id TEXT PRIMARY KEY);
  `)
  const ajouter = (table: string, colonnes: Record<string, string>) => {
    const la = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(c => c.name))
    for (const [nom, type] of Object.entries(colonnes)) if (!la.has(nom)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${nom} ${type}`)
  }
  ajouter('candidatures', { email: 'TEXT', message_id: 'TEXT', mail_objet: 'TEXT', mail_corps: 'TEXT', relance_objet: 'TEXT', relance_corps: 'TEXT', relances: 'INTEGER NOT NULL DEFAULT 0' })
  return db
}
export type Base = ReturnType<typeof ouvrirBase>

/** Ajoute l'offre, ou rafraîchit celle qui existe déjà. Renvoie true si elle est nouvelle. */
export function enregistrerOffre(db: Base, o: OffreBrute, a: Analyse, date: string): boolean {
  const cle = cleOffre(o)
  const existe = db.prepare('SELECT id FROM offres WHERE cle = ?').get(cle) as { id: number } | undefined
  if (existe) {
    db.prepare(`UPDATE offres SET vue_le = ?, active = 1, score = ?, contrat = ?, domaine = ?, competences = ?, alertes = ?, exclusion = ?,
      description = ? WHERE id = ? AND (length(?) > 0 OR length(description) = 0)`)
      .run(date, a.score, a.contrat, a.domaine, JSON.stringify(a.competences), JSON.stringify(a.alertes), a.exclusion, o.description, existe.id, o.description)
    return false
  }
  db.prepare(`INSERT INTO offres (cle, source, entreprise, titre, lieu, url, description, publiee_le, contrat, domaine, score, competences, alertes, exclusion, trouvee_le, vue_le)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(cle, o.source, o.entreprise, o.titre, o.lieu, o.url, o.description, o.publieeLe, a.contrat, a.domaine, a.score,
      JSON.stringify(a.competences), JSON.stringify(a.alertes), a.exclusion, date, date)
  return true
}

const jour = (d: Date) => d.toLocaleDateString('sv-SE')
export const dansJours = (n: number, d = new Date()) => { const r = new Date(d); r.setDate(r.getDate() + n); return jour(r) }

export function noter(db: Base, id: number, texte: string) {
  db.prepare('INSERT INTO evenements (candidature_id, date, texte) VALUES (?,?,?)').run(id, new Date().toISOString(), texte)
}

const LIBELLES: Record<Statut, string> = { a_postuler: 'À postuler', envoyee: 'Envoyée', relancee: 'Relancée', entretien: 'Entretien', acceptee: 'Acceptée', refusee: 'Refusée' }

export const RELANCES_MAX = 2

/** Change le statut et cale la prochaine relance : 7 jours après un envoi, 10 après une première relance, puis plus rien. */
export function changerStatut(db: Base, id: number, statut: Statut) {
  if (statut === 'relancee') db.prepare('UPDATE candidatures SET relances = relances + 1, relance_objet = NULL, relance_corps = NULL WHERE id = ?').run(id)
  const { relances } = db.prepare('SELECT relances FROM candidatures WHERE id = ?').get(id) as { relances: number }
  const relance = statut === 'envoyee' ? dansJours(7) : statut === 'relancee' && relances < RELANCES_MAX ? dansJours(10) : null
  db.prepare(`UPDATE candidatures SET statut = ?, relance_le = ?, suggestion = NULL,
    envoyee_le = CASE WHEN ? = 'envoyee' THEN COALESCE(envoyee_le, ?) ELSE envoyee_le END WHERE id = ?`)
    .run(statut, relance, statut, dansJours(0), id)
  noter(db, id, `Statut : ${LIBELLES[statut]}`)
}
