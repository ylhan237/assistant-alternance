import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { CV } from '../serveur/cv.ts'
import { Feuille } from './AdapterCV.tsx'
import { api, dateCourte } from './api.ts'

export interface Entreprise {
  id: number; siret: string | null; nom: string; taille: string; secteur: string; adresse: string; url: string; site: string | null; email: string | null; type_email: string | null; page: string | null
  carriere: string | null; preuve: string | null; cherche_le: string | null; web_le: string | null; objet: string | null; corps: string | null; projets: string[]; alertes: string[]; envoye_le: string | null
}
export interface Donnees { travail: { enCours: boolean; fait: number; total: number; erreur: string | null }; restants: number; liste: Entreprise[] }
const FILTRES: Record<string, [string, (e: Entreprise) => boolean]> = {
  email: ['Avec e-mail', e => !e.envoye_le && !!e.email], page: ['Page recrutement', e => !e.envoye_le && !e.email && !!e.carriere],
  chercher: ['Sans contact', e => !e.envoye_le && !e.email && !e.carriere], envoyees: ['Envoyées', e => !!e.envoye_le],
}
export const ville = (e: Entreprise) => e.adresse.match(/\d{5} (.+)$/)?.[1] ?? e.adresse
const rien = () => {}

/** Page sans menu, imprimée par le serveur pour créer la pièce jointe. */
export function Apercu() {
  const [cv, setCv] = useState<CV | null>(null)
  useEffect(() => {
    api<CV>('cv-base').then(base => {
      const ids = decodeURIComponent(location.hash.split('/')[1] ?? '').split(',')
      const choisis = ids.flatMap(id => base.projets.find(p => p.id === id) ?? [])
      setCv({ ...base, projets: [...choisis, ...base.projets.filter(p => !choisis.includes(p))].slice(0, 2).map(p => ({ ...p, puces: p.puces.slice(0, 3) })) })
    }, rien)
  }, [])
  return cv && <Feuille cv={cv} original={cv} surRemplissage={rien} />
}

export function Spontanees({ setMessage, recharger }: { setMessage: (m: string) => void; recharger: () => Promise<void> }) {
  const [d, setD] = useState<Donnees | null>(null)
  const [filtre, setFiltre] = useState('email')
  const [choix, setChoix] = useState<number | null>(() => Number(location.hash.split('/')[1]) || null)
  const [ajout, setAjout] = useState(false)
  const [recherche, setRecherche] = useState('')
  const charger = useCallback(async () => { try { setD(await api('entreprises')) } catch (e) { setMessage((e as Error).message) } }, [setMessage])
  useEffect(() => { charger() }, [charger])
  useEffect(() => { if (!d?.travail.enCours) return; const t = setTimeout(charger, 2500); return () => clearTimeout(t) }, [d, charger])
  const agir = async (f: () => Promise<unknown>, ok = '') => { setMessage(''); try { await f(); setMessage(ok) } catch (e) { setMessage((e as Error).message) } await charger() }
  if (!d) return <p className="vide">Chargement…</p>
  const simple = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/-/g, ' ')
  const mots = simple(recherche).split(' ').filter(Boolean)
  const visibles = d.liste.filter(FILTRES[filtre][1]).filter(x => { const t = ` ${simple(`${x.nom} ${x.secteur} ${x.adresse}`)}`; return mots.every(m => t.includes(` ${m}`)) })
  const e = visibles.find(x => x.id === choix) ?? visibles[0]
  const ajouter = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    const f = Object.fromEntries(new FormData(ev.currentTarget))
    agir(async () => { const n = await api<Entreprise>('entreprises', 'POST', f); setAjout(false); setFiltre('email'); setChoix(n.id) }, 'Entreprise ajoutée.')
  }
  return (
    <section>
      <div className="entete"><h1>Candidatures spontanées</h1><div className="actions"><button onClick={() => setAjout(!ajout)}>{ajout ? 'Annuler' : 'Ajouter une entreprise'}</button>
        <button className="principal" disabled={d.travail.enCours} onClick={() => agir(() => api('recherche-entreprises', 'POST'))}>{d.travail.enCours ? `Recherche… ${d.travail.fait} sur ${d.travail.total || '?'}` : 'Chercher des entreprises'}</button></div></div>
      <p className="sous">Entreprises de La bonne alternance dans les grandes villes de France, informatique et ingénierie, 10 salariés et plus. Seules les adresses de service publiées sur leur propre site sont proposées. {d.restants} envois possibles aujourd'hui.</p>
      {d.travail.erreur && <p className="alerte bloc">La recherche a échoué : {d.travail.erreur}</p>}
      {ajout && <form className="ajout" onSubmit={ajouter}><label>Entreprise<input name="nom" required autoFocus /></label><label>E-mail<input name="email" type="email" required /></label><label>Activité<input name="secteur" placeholder="Hébergeur cloud, éditeur…" /></label><button className="principal">Ajouter</button></form>}
      <div className="etapes" role="group" aria-label="Filtrer">{Object.entries(FILTRES).map(([k, [nom, f]]) => <button key={k} aria-pressed={filtre === k} onClick={() => { setFiltre(k); setChoix(null) }}><b>{d.liste.filter(f).length}</b>{nom}</button>)}</div>
      <div className="filtres"><input type="search" aria-label="Filtrer les entreprises" placeholder="Ville, département (69, 31…), nom ou activité" value={recherche} onChange={ev => setRecherche(ev.target.value)} /></div>
      {!visibles.length ? <p className="vide">{d.liste.length ? 'Aucune entreprise ici.' : 'Lance une première recherche.'}</p> : <div className="offres">
        <div className="liste"><ul>{visibles.map(x => <li key={x.id}><button className="ligne" aria-pressed={x.id === e?.id} onClick={() => setChoix(x.id)}><span className="infos"><b>{x.nom}</b><span>{[ville(x), x.taille && `${x.taille} salariés`].filter(Boolean).join(', ')}</span>{x.objet && !x.envoye_le && <span className="etiquettes"><i className="alternance">Mail prêt</i></span>}</span></button></li>)}</ul></div>
        {e && <Detail key={e.id} e={e} agir={agir} recharger={recharger} />}
      </div>}
    </section>
  )
}

function Detail({ e, agir, recharger }: { e: Entreprise; agir: (f: () => Promise<unknown>, ok?: string) => Promise<void>; recharger: () => Promise<void> }) {
  const [occupe, setOccupe] = useState('')
  const lancer = async (nom: string, f: () => Promise<unknown>, ok?: string) => { setOccupe(nom); await agir(f, ok); setOccupe('') }
  const poster = (action: string, corps?: object) => api(`entreprises/${e.id}/${action}`, 'POST', corps)
  const garder = (champ: 'email' | 'objet' | 'corps') => (ev: { target: { value: string } }) => { if (ev.target.value.trim() !== (e[champ] ?? '')) agir(() => api(`entreprises/${e.id}`, 'PATCH', { [champ]: ev.target.value })) }
  const envoyer = () => confirm(`Envoyer ce mail et ton CV à ${e.nom}, à l'adresse ${e.email} ?`) && lancer('envoi', async () => { await poster('envoyer', { confirme: e.email }); await recharger() }, `Mail envoyé à ${e.email}. La candidature est suivie, relance dans 7 jours.`)
  return (
    <article>
      <h2>{e.nom}</h2>
      <p className="sous">{[e.secteur, e.adresse].filter(Boolean).join(', ')}</p>
      <div className="actions">{e.site && <a href={e.site} target="_blank" rel="noreferrer">Site officiel</a>}{e.carriere && <a href={e.carriere} target="_blank" rel="noreferrer">Page recrutement</a>}{e.url && <a href={e.url} target="_blank" rel="noreferrer">La bonne alternance</a>}</div>
      {e.preuve && <p className="sous">Site confirmé par {e.preuve === 'SIREN' ? 'le numéro SIREN' : 'le nom et la ville'}.</p>}
      {e.envoye_le ? <p className="bloc">Mail envoyé le {dateCourte(e.envoye_le)} à {e.email}. <a href="#candidatures">Voir le suivi</a></p> : <>
        {!e.email && <p className="alerte bloc">{e.carriere ? 'Pas d’adresse publiée : postule depuis leur page recrutement.' : 'Aucun contact trouvé pour le moment.'}</p>}
        <div className="courrier">
          <label>Destinataire<input type="email" key={e.email} defaultValue={e.email ?? ''} placeholder="Adresse trouvée par toi" onBlur={garder('email')} /></label>
          {e.page && e.email && <p className="sous">Publiée sur <a href={e.page} target="_blank" rel="noreferrer">{e.page.replace(/^https?:\/\//, '').slice(0, 60)}</a></p>}
          {e.objet && <><label>Objet<input key={e.objet} defaultValue={e.objet} onBlur={garder('objet')} /></label>
            <label>Message<textarea className="message-candidature" key={e.corps} defaultValue={e.corps ?? ''} onBlur={garder('corps')} /></label>
            {e.alertes.map(a => <p className="alerte bloc" key={a}>{a}</p>)}
            <p className="sous">Pièce jointe : <a href={`/api/cv-pdf?projets=${e.projets.join(',')}`} target="_blank" rel="noreferrer">voir le CV</a></p></>}
        </div>
        <div className="actions">
          <button className={e.objet ? '' : 'principal'} disabled={!!occupe} onClick={() => (!e.objet || confirm('Refaire le mail ? Tes retouches seront remplacées.')) && lancer('mail', () => poster('rediger'))}>{occupe === 'mail' ? 'Rédaction en cours…' : e.objet ? 'Refaire le mail' : 'Rédiger le mail'}</button>
          {e.objet && <button disabled={!!occupe} onClick={() => lancer('test', () => poster('tester'), 'Test envoyé dans ta boîte Gmail.')}>{occupe === 'test' ? 'Envoi…' : "M'envoyer un test"}</button>}
          {e.objet && e.email && <button className="principal" disabled={!!occupe} onClick={envoyer}>{occupe === 'envoi' ? 'Envoi…' : "Envoyer à l'entreprise"}</button>}
          {e.siret && !e.email && <button disabled={!!occupe} onClick={() => lancer('web', () => poster('chercher'), 'Recherche terminée.')}>{occupe === 'web' ? 'Recherche…' : e.web_le ? 'Rechercher encore sur le web' : 'Chercher sur le web'}</button>}
          <button disabled={!!occupe} onClick={() => agir(() => poster('ecarter'), `${e.nom} est écartée.`)}>Écarter</button>
        </div></>}
    </article>
  )
}
