import { useMemo, useState } from 'react'
import { dateCourte } from './api.ts'
import { estNouvelle, selectionDuMatin, type Offre } from './selection.ts'

const DOMAINES: Record<string, string> = { devops: 'DevOps et cloud', cyber: 'Cybersécurité', sysreseau: 'Systèmes et réseaux', ia: 'IA et automatisation', dev: 'Développement' }
const TITRES = { matin: 'Ta sélection du matin', toutes: 'Toutes les offres', ecartees: 'Offres écartées' }
interface Props { vue: keyof typeof TITRES; offres: Offre[]; actions: Record<'suivre' | 'ignorer' | 'reprendre', (o: Offre) => void> }

export function Offres({ vue, offres, actions }: Props) {
  const [contrat, setContrat] = useState('')
  const [domaine, setDomaine] = useState('')
  const [texte, setTexte] = useState('')
  const [choisie, setChoisie] = useState<number | null>(null)
  const liste = useMemo(() => vue === 'matin' ? selectionDuMatin(offres) : offres.filter(o =>
    (!contrat || o.contrat === contrat) && (!domaine || o.domaine === domaine) &&
    (!texte || `${o.titre} ${o.entreprise} ${o.lieu}`.toLowerCase().includes(texte.toLowerCase()))), [vue, offres, contrat, domaine, texte])
  const offre = liste.find(o => o.id === choisie) ?? liste[0]
  const nouvelles = offres.filter(o => estNouvelle(o)).length

  return (
    <div className="offres">
      <section className="liste" aria-label="Liste des offres">
        <h1>{TITRES[vue]}</h1>
        {vue === 'matin' ? <p className="sous">Les alternances passent en premier, puis les stages. {nouvelles} offres trouvées depuis 24 h, 2 au plus par entreprise ici.</p>
          : <div className="filtres">
            <input type="search" placeholder="Poste, entreprise ou ville" aria-label="Rechercher" value={texte} onChange={e => setTexte(e.target.value)} />
            <select aria-label="Contrat" value={contrat} onChange={e => setContrat(e.target.value)}><option value="">Tous les contrats</option><option value="alternance">Alternance</option><option value="stage">Stage</option></select>
            <select aria-label="Domaine" value={domaine} onChange={e => setDomaine(e.target.value)}><option value="">Tous les domaines</option>{Object.entries(DOMAINES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </div>}
        {!liste.length && <p className="vide">{vue === 'ecartees' ? 'Rien ici pour le moment.' : 'Aucune offre à traiter. Lance une recherche ou élargis les filtres.'}</p>}
        <ul>{liste.map(o => (
          <li key={o.id}><button className="ligne" aria-pressed={offre?.id === o.id} onClick={() => { setChoisie(o.id); if (innerWidth < 900) document.getElementById('detail')?.scrollIntoView() }}>
            <span className="score" title="Correspondance sur 100">{o.score}</span>
            <span className="infos"><b>{o.titre}</b><span>{o.entreprise}{o.lieu && `, ${o.lieu.split(',')[0]}`}</span>
              <span className="etiquettes"><i className={o.contrat ?? ''}>{o.contrat ?? 'autre contrat'}</i>{estNouvelle(o) && <i>nouvelle</i>}{o.exclusion && <i className="alerte">{o.exclusion}</i>}{!o.exclusion && o.alertes.length > 0 && <i className="alerte">à vérifier</i>}</span></span>
          </button></li>
        ))}</ul>
      </section>
      {offre && (
        <article id="detail" key={offre.id}>
          <p className="sous">{offre.entreprise}{offre.lieu && `, ${offre.lieu}`}</p>
          <h2>{offre.titre}</h2>
          <p className="sous">{[offre.contrat === 'alternance' ? 'Alternance' : offre.contrat && 'Stage', offre.domaine && DOMAINES[offre.domaine], offre.publiee_le && `publiée le ${dateCourte(offre.publiee_le)}`, offre.source].filter(Boolean).join(' · ')}</p>
          <div className="actions">
            {vue === 'ecartees' ? <button className="principal" onClick={() => actions.reprendre(offre)}>Remettre dans la liste</button>
              : <><button className="principal" onClick={() => actions.suivre(offre)}>Ajouter à mes candidatures</button><button onClick={() => actions.ignorer(offre)}>Écarter</button></>}
            <a className="bouton" href={`#cv/${offre.id}`}>Adapter mon CV</a>
            {offre.url && <a href={offre.url} target="_blank" rel="noreferrer">Voir l'annonce</a>}
          </div>
          {offre.alertes.map(a => <p key={a} className="alerte bloc">{a}.</p>)}
          {offre.competences.length > 0 && <><h3>Déjà sur ton CV</h3><p className="competences">{offre.competences.map(c => <span key={c}>{c}</span>)}</p></>}
          {offre.description && <><h3>Annonce</h3><div className="description">{offre.description}{offre.description.length >= 3000 && '…'}</div></>}
        </article>
      )}
    </div>
  )
}
