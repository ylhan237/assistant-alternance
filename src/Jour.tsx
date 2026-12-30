import { useEffect, useState } from 'react'
import { api, aujourdhui, dateCourte } from './api.ts'
import { Relance, type Agir, type Candidature } from './Candidatures.tsx'
import { selectionDuMatin, type Offre } from './selection.ts'
import { ville, type Donnees, type Entreprise } from './Spontanees.tsx'

type Compte = { jour: number; semaine: number }
const OBJECTIF = { alternance: 3, stage: 5, mails: 3, semaine: Number(import.meta.env.VITE_OBJECTIF_SEMAINE) || 15 }

/** Mail déjà prêt, métier informatique, adresse de recrutement, puis Île-de-France. */
const interet = (e: Entreprise) => (e.objet ? 8 : 0) + (/informati|logiciel|données|télécom/i.test(e.secteur) ? 4 : 0) + (e.type_email === 'recrutement' ? 2 : 0) + (/\b(75|77|78|91|92|93|94|95)\d{3}\b/.test(e.adresse) ? 1 : 0)

export function Jour({ offres, candidatures, agir }: { offres: Offre[]; candidatures: Candidature[]; agir: Agir }) {
  const [compte, setCompte] = useState<{ alternances: Compte; stages: Compte; mails: Compte; relances: Compte } | null>(null)
  const [entreprises, setEntreprises] = useState<Entreprise[]>([])
  useEffect(() => {
    api<typeof compte>('jour').then(setCompte, () => {})
    api<Donnees>('entreprises').then(d => setEntreprises(d.liste), () => {})
  }, [candidatures])
  if (!compte) return <p className="vide">Chargement…</p>

  const relances = candidatures.filter(c => c.relance_le && c.relance_le <= aujourdhui() && ['envoyee', 'relancee'].includes(c.statut))
  const resteMails = Math.max(0, OBJECTIF.mails - compte.mails.jour)
  const mails = entreprises.filter(e => e.email && !e.envoye_le).sort((a, b) => interet(b) - interet(a)).slice(0, resteMails)
  const semaine = compte.alternances.semaine + compte.stages.semaine + compte.mails.semaine
  const postule = (o: Offre) => agir(async () => { const c = await api<Candidature>(`offres/${o.id}/suivre`, 'POST'); await api(`candidatures/${c.id}`, 'PATCH', { statut: 'envoyee' }) }, `Candidature chez ${o.entreprise} notée, relance dans 7 jours.`)

  const section = (contrat: 'alternance' | 'stage', titre: string, faites: number) => {
    const choisies = candidatures.filter(c => c.statut === 'a_postuler' && c.contrat === contrat)
    const reste = Math.max(0, OBJECTIF[contrat] - faites)
    const proposees = selectionDuMatin(offres.filter(o => o.contrat === contrat)).slice(0, Math.max(0, reste - choisies.length))
    return <>
      <h2>{titre} <span className="sous">{faites} sur {OBJECTIF[contrat]}</span></h2>
      {!choisies.length && !proposees.length ? (reste === 0 ? <p className="fait">Objectif atteint.</p> : <p className="sous">Aucune offre à proposer pour le moment.</p>) : <ul className="taches">
        {choisies.map(c => <li key={`c${c.id}`}><div><b>{c.titre}</b><p className="sous">{c.entreprise}, dans ta liste à postuler</p></div>
          <div className="actions">{c.offre_id && <a href={`#cv/${c.offre_id}`}>Adapter mon CV</a>}{c.url && <a href={c.url} target="_blank" rel="noreferrer">Annonce</a>}<button onClick={() => agir(() => api(`candidatures/${c.id}`, 'PATCH', { statut: 'envoyee' }), 'Candidature notée, relance dans 7 jours.')}>J'ai postulé</button></div></li>)}
        {proposees.map(o => <li key={o.id}><div><b>{o.titre}</b><p className="sous">{o.entreprise}{o.lieu && !o.lieu.startsWith('Annonce') && `, ${o.lieu.split(',')[0]}`}</p><p className="etiquettes"><i className={o.contrat ?? ''}>{o.contrat}</i>{o.alertes.map(a => <i className="alerte" key={a}>{a}</i>)}</p></div>
          <div className="actions"><a href={`#cv/${o.id}`}>Adapter mon CV</a><a href={o.url} target="_blank" rel="noreferrer">Annonce</a><button onClick={() => postule(o)}>J'ai postulé</button><button onClick={() => agir(() => api(`offres/${o.id}/ignorer`, 'POST'), 'Offre rangée dans Écartées.')}>Écarter</button></div></li>)}
      </ul>}
    </>
  }

  return (
    <section className="page jour">
      <h1>À faire aujourd'hui</h1>
      <div className="semaine"><p><b>{semaine} candidature{semaine > 1 ? 's' : ''} cette semaine</b>, objectif {OBJECTIF.semaine}{compte.relances.semaine > 0 && `, et ${compte.relances.semaine} relance${compte.relances.semaine > 1 ? 's' : ''}`}</p><progress aria-label="Candidatures de la semaine" value={Math.min(semaine, OBJECTIF.semaine)} max={OBJECTIF.semaine} /></div>

      <h2>Relances <span className="sous">{relances.length ? `${relances.length} à faire` : 'aucune due'}</span></h2>
      {relances.length > 0 && <ul className="taches">{relances.map(c => <li key={c.id}><div><b>{c.entreprise}</b><p className="sous">{c.titre}, envoyée le {dateCourte(c.envoyee_le)}</p></div><Relance c={c} agir={agir} /></li>)}</ul>}

      {section('alternance', 'Alternances', compte.alternances.jour)}
      {section('stage', 'Stages', compte.stages.jour)}

      <h2>Mails spontanés <span className="sous">{compte.mails.jour} sur {OBJECTIF.mails}</span></h2>
      {resteMails === 0 ? <p className="fait">Objectif atteint.</p> : !mails.length ? <p className="sous">Aucune entreprise avec e-mail. <a href="#spontanees">Lancer une recherche</a></p> : <ul className="taches">
        {mails.map(e => <li key={e.id}><div><b>{e.nom}</b><p className="sous">{e.secteur}, {ville(e)}</p></div><div className="actions"><a href={`#spontanees/${e.id}`}>{e.objet ? 'Relire et envoyer' : 'Rédiger le mail'}</a></div></li>)}</ul>}
    </section>
  )
}
