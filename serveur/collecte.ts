import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { enregistrerOffre, ouvrirBase, RACINE, type Base } from './base.ts'
import { analyser, type OffreBrute } from './filtre.ts'
import { lireGmail } from './gmail.ts'
import { enParallele, listerSources, type Source } from './sources.ts'

export function chargerEnv() { const f = join(RACINE, '.env'); if (existsSync(f)) process.loadEnvFile(f) }

export async function collecter(db: Base, sources?: Source[]) {
  const debut = new Date().toISOString()
  const env = process.env
  const liste = sources ?? [
    ...listerSources(),
    ...(env.GMAIL_ADRESSE && env.GMAIL_MOT_DE_PASSE_APP ? [{ nom: 'Gmail', exhaustive: false, lire: () => lireGmail(db) }] : []),
  ]
  const chercher = db.prepare('SELECT * FROM offres WHERE url = ?')
  const dejaLue = (url: string): OffreBrute | null => {
    const o = chercher.get(url) as any
    return o ? { source: o.source, entreprise: o.entreprise, titre: o.titre, lieu: o.lieu, url, description: o.description, publieeLe: o.publiee_le, contratBrut: o.contrat ?? '', horsFrance: o.exclusion === 'Hors de France' } : null
  }
  let nouvelles = 0, retenues = 0, erreurs = 0
  await enParallele(liste, 6, async s => {
    let lues = 0, erreur: string | null = null
    try {
      const offres = await s.lire(dejaLue)
      lues = offres.length
      db.exec('BEGIN')
      try {
        for (const o of offres) {
          if (!/^https?:\/\//i.test(o.url)) continue
          const a = analyser(o)
          if (enregistrerOffre(db, o, a, debut)) { nouvelles++; if (!a.exclusion) retenues++ }
        }
        if (s.exhaustive) db.prepare('UPDATE offres SET active = 0 WHERE source = ? AND vue_le < ?').run(s.nom, debut)
        db.exec('COMMIT')
      } catch (e) { db.exec('ROLLBACK'); throw e }
    } catch (e) { erreur = e instanceof Error ? e.message : String(e); erreurs++ }
    db.prepare('INSERT INTO sources (nom, date, lues, erreur) VALUES (?,?,?,?) ON CONFLICT(nom) DO UPDATE SET date = excluded.date, lues = excluded.lues, erreur = excluded.erreur').run(s.nom, debut, lues, erreur)
  })
  // Les agrégateurs et les mails ne signalent pas les retraits : au-delà de 30 jours sans nouvelles, l'offre est rangée.
  db.prepare('UPDATE offres SET active = 0 WHERE vue_le < ?').run(new Date(Date.now() - 30 * 864e5).toISOString())
  return { sources: liste.length, erreurs, nouvelles, retenues }
}

// Au réveil du PC, la tâche planifiée peut partir avant que le réseau soit prêt : on attend une réponse, quel que soit son code HTTP.
export async function attendreReseau(essais = 40, pauseMs = 10_000, tester: () => Promise<unknown> = () => fetch('https://api.smartrecruiters.com', { method: 'HEAD', signal: AbortSignal.timeout(5000) })) {
  for (let i = 1; i <= essais; i++) {
    try { await tester(); return true } catch { if (i < essais) await new Promise(r => setTimeout(r, pauseMs)) }
  }
  return false
}

if (import.meta.main) {
  chargerEnv()
  // 40 essais : 10 min au plus (5 s de délai et 10 s de pause par essai).
  if (!await attendreReseau(40)) console.log('Réseau toujours indisponible après plusieurs minutes, collecte tentée quand même.')
  const db = ouvrirBase()
  const r = await collecter(db)
  console.log(`${r.sources} sources lues (${r.erreurs} en erreur), ${r.nouvelles} nouvelles offres dont ${r.retenues} retenues.`)
  for (const s of db.prepare('SELECT nom, erreur FROM sources WHERE erreur IS NOT NULL').all()) console.log(`  ${s.nom} : ${s.erreur}`)
}
