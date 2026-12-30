import { useCallback, useEffect, useRef, useState } from 'react'
import { api, dateCourte } from './api.ts'
import { Candidatures, type Candidature } from './Candidatures.tsx'
import { AdapterCV } from './AdapterCV.tsx'
import { Apercu, Spontanees } from './Spontanees.tsx'
import { Jour } from './Jour.tsx'
import { Offres } from './Offres.tsx'
import type { Offre } from './selection.ts'

interface Etat { enCours: boolean; dernierBilan: { erreur?: string; retenues?: number; erreurs?: number } | null; sources: { nom: string; date: string; lues: number; erreur: string | null }[]; manquantes: string[] }
const VUES = { jour: 'À faire', matin: 'Ce matin', toutes: 'Toutes les offres', candidatures: 'Candidatures', spontanees: 'Spontanées', cv: 'Adapter mon CV', ecartees: 'Écartées', sources: 'Sources' }
type Vue = keyof typeof VUES

export const App = () => location.hash.startsWith('#apercu') ? <Apercu /> : <Application />

function Application() {
  const lireVue = () => { const h = location.hash.slice(1).split('/')[0]; return (h in VUES ? h : 'jour') as Vue }
  const [vue, setVue] = useState<Vue>(lireVue)
  const [offres, setOffres] = useState<Offre[] | null>(null)
  const [ecartees, setEcartees] = useState<Offre[]>([])
  const [candidatures, setCandidatures] = useState<Candidature[]>([])
  const [etat, setEtat] = useState<Etat | null>(null)
  const [message, setMessage] = useState('')

  const charger = useCallback(async () => {
    try {
      const [o, e, c, s] = await Promise.all([api<Offre[]>('offres'), api<Offre[]>('offres?vue=ecartees'), api<Candidature[]>('candidatures'), api<Etat>('etat')])
      setOffres(o); setEcartees(e); setCandidatures(c); setEtat(s)
    } catch (e) { setMessage(`Chargement impossible : ${(e as Error).message}`) }
  }, [])
  useEffect(() => { charger(); const f = () => setVue(lireVue()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [charger])

  const collecteEnCours = useRef(false)
  useEffect(() => {
    if (!etat?.enCours) {
      if (collecteEnCours.current) {
        collecteEnCours.current = false
        const b = etat?.dernierBilan
        setMessage(b?.erreur ? `La collecte a échoué : ${b.erreur}` : `Collecte terminée : ${b?.retenues ?? 0} nouvelles offres retenues${b?.erreurs ? `, ${b.erreurs} sources en erreur` : ''}.`)
        charger()
      }
      return
    }
    collecteEnCours.current = true
    const t = setTimeout(() => api<Etat>('etat').then(setEtat).catch(() => setEtat({ ...etat })), 1500)
    return () => clearTimeout(t)
  }, [etat, charger])

  const agir = async (f: () => Promise<unknown>, ok?: string) => {
    try { await f(); setMessage(ok ?? ''); await charger() } catch (e) { setMessage((e as Error).message) }
  }
  const actions = {
    suivre: (o: Offre) => agir(() => api(`offres/${o.id}/suivre`, 'POST'), `« ${o.titre} » est dans tes candidatures.`),
    ignorer: (o: Offre) => agir(() => api(`offres/${o.id}/ignorer`, 'POST'), 'Offre rangée dans Écartées.'),
    reprendre: (o: Offre) => agir(() => api(`offres/${o.id}/reprendre`, 'POST'), 'Offre remise dans la liste.'),
  }
  const nombres: Partial<Record<Vue, number>> = { toutes: offres?.length, candidatures: candidatures.length, ecartees: ecartees.length }
  const derniere = etat?.sources.map(s => s.date).sort().at(-1)

  return (
    <>
      <header>
        <strong className="marque">Assistant alternance</strong>
        <nav aria-label="Vues">{(Object.keys(VUES) as Vue[]).map(v => (
          <a key={v} href={`#${v}`} aria-current={vue === v ? 'page' : undefined}>{VUES[v]}{nombres[v] ? <span className="nombre">{nombres[v]}</span> : null}</a>
        ))}</nav>
        <button className="principal" disabled={!etat || etat.enCours} onClick={() => agir(async () => { await api('collecte', 'POST'); collecteEnCours.current = true })}>{etat?.enCours ? 'Collecte en cours…' : 'Chercher maintenant'}</button>
      </header>
      <p className="message" role="status" hidden={!message}>{message}<button onClick={() => setMessage('')}>Fermer</button></p>
      <main>
        {etat && etat.manquantes.length > 0 && (vue === 'matin' || vue === 'jour') && (
          <p className="conseil">Sources pas encore branchées : {etat.manquantes.join(', ')}. <a href="#sources">Les activer</a></p>
        )}
        {offres === null ? <p className="vide">Chargement…</p>
          : vue === 'jour' ? <Jour offres={offres} candidatures={candidatures} agir={agir} />
          : vue === 'candidatures' ? <Candidatures liste={candidatures} agir={agir} />
          : vue === 'spontanees' ? <Spontanees setMessage={setMessage} recharger={charger} />
          : vue === 'cv' ? <AdapterCV setMessage={setMessage} recharger={charger} />
          : vue === 'sources' && etat ? <Sources etat={etat} derniere={derniere} />
          : <Offres key={vue} vue={vue as 'matin' | 'toutes' | 'ecartees'} offres={vue === 'ecartees' ? ecartees : offres} actions={actions} />}
      </main>
    </>
  )
}

const AIDE: Record<string, [string, string, string]> = {
  'La bonne alternance': ['https://api.apprentissage.beta.gouv.fr', 'Crée un compte, génère un jeton et colle-le dans', 'LBA_JETON'],
  'France Travail': ['https://francetravail.io', "Crée une application, ajoute l'API Offres d'emploi v2 et remplis", 'FT_CLIENT_ID et FT_CLIENT_SECRET'],
  Gmail: ['https://myaccount.google.com/apppasswords', "Crée un mot de passe d'application et remplis", 'GMAIL_ADRESSE et GMAIL_MOT_DE_PASSE_APP'],
}
function Sources({ etat, derniere }: { etat: Etat; derniere?: string }) {
  return (
    <section className="page">
      <h1>Sources</h1>
      {etat.manquantes.length > 0 && <><h2>À activer dans le fichier .env</h2>
        <ul className="aide">{etat.manquantes.map(m => <li key={m}><b>{m}</b> {AIDE[m][1]} <code>{AIDE[m][2]}</code>. <a href={AIDE[m][0]} target="_blank" rel="noreferrer">Ouvrir le site</a></li>)}</ul></>}
      <h2>Dernière collecte{derniere ? ` : ${new Date(derniere).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' })}` : ''}</h2>
      <table><thead><tr><th>Source</th><th>Offres du domaine</th><th>État</th></tr></thead>
        <tbody>{etat.sources.map(s => <tr key={s.nom}><td>{s.nom}</td><td>{s.lues}</td><td className={s.erreur ? 'erreur' : ''}>{s.erreur ? `Erreur : ${s.erreur}` : `Lue le ${dateCourte(s.date)}`}</td></tr>)}</tbody></table>
    </section>
  )
}
