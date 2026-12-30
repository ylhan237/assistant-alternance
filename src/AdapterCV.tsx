import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import type { Adaptation, Bloc, CV } from '../serveur/cv.ts'
import { couverture } from '../serveur/ats.ts'
import { api, dateCourte } from './api.ts'
import type { Offre } from './selection.ts'

interface Dossier { offre: Offre; adaptation: Adaptation | null; original: CV }
interface Entree { id: number; titre: string; entreprise: string; adapte_le: string | null }
interface Props { setMessage: (m: string) => void; recharger: () => Promise<void> }
type Remplissage = 'pleine' | 'deborde' | 'vide'
const idDansUrl = () => Number(location.hash.split('/')[1]) || null

export function AdapterCV({ setMessage, recharger }: Props) {
  const [id, setId] = useState(idDansUrl)
  const [liste, setListe] = useState<Entree[]>([])
  const [dossier, setDossier] = useState<Dossier | null>(null)
  const [occupe, setOccupe] = useState(false)
  const [remplissage, setRemplissage] = useState<Remplissage>('pleine')
  const idCourant = useRef(id)
  idCourant.current = id

  useEffect(() => { const f = () => setId(idDansUrl()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  const essayer = useCallback(async (f: () => Promise<void>) => { try { await f() } catch (e) { setMessage((e as Error).message) } }, [setMessage])
  useEffect(() => {
    essayer(async () => setListe(await api('cv')))
    setDossier(null)
    if (id) essayer(async () => { const d = await api<Dossier>(`cv/${id}`); if (idCourant.current === id) setDossier(d) })
  }, [id, essayer])

  const adapter = (n: number) => essayer(async () => {
    setOccupe(true); setMessage('')
    try {
      const d = await api<Dossier>(`cv/${n}`, 'POST')
      if (idCourant.current === n) setDossier(d)
      setListe(await api('cv'))
    } finally { setOccupe(false) }
  })
  const coller = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget))
    essayer(async () => {
      const r = await api<{ id: number; exclusion: string | null }>('offres', 'POST', f)
      if (r.exclusion) setMessage(`Attention : ${r.exclusion.toLowerCase()}.`)
      await recharger()
      location.hash = `cv/${r.id}`
    })
  }
  const completer = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const description = new FormData(e.currentTarget).get('description')
    essayer(async () => {
      const r = await api<{ exclusion: string | null }>(`offres/${id}/texte`, 'POST', { description })
      if (r.exclusion) setMessage(`Attention : ${r.exclusion.toLowerCase()}.`)
      setDossier(await api(`cv/${id}`)); await recharger()
    })
  }
  const enregistrer = (adaptation: Adaptation) => {
    setDossier(d => d && { ...d, adaptation })
    essayer(async () => { await api(`cv/${id}`, 'PUT', adaptation) })
  }

  if (!id) return (
    <section className="page">
      <h1>Adapter mon CV</h1>
      <p className="sous">Choisis une offre, ou colle une annonce trouvée sur LinkedIn, Indeed, HelloWork ou Welcome to the Jungle.</p>
      {liste.length > 0 && <><h2>Tes offres</h2><ul className="choix">{liste.map(o => <li key={o.id}><a href={`#cv/${o.id}`}><b>{o.titre}</b></a><span className="sous">{o.entreprise}{o.adapte_le ? `, CV adapté le ${dateCourte(o.adapte_le)}` : ', CV à adapter'}</span></li>)}</ul></>}
      <h2>Coller une annonce</h2>
      <form className="coller" onSubmit={coller}>
        <label>Poste<input name="titre" required /></label><label>Entreprise<input name="entreprise" required /></label>
        <label>Ville<input name="lieu" /></label><label>Lien<input name="url" type="url" /></label>
        <label className="large">Texte de l'annonce<textarea name="description" required minLength={80} /></label>
        <button className="principal">Continuer</button>
      </form>
    </section>
  )
  if (!dossier) return <p className="vide">Chargement…</p>

  const { offre, adaptation, original } = dossier
  // Sans adaptation, le CV de base montre les 2 premiers projets du catalogue.
  const depart: CV = { ...original, projets: original.projets.slice(0, 2) }
  const cv = adaptation?.cv ?? depart
  const motsCles = adaptation?.motsCles ?? []
  const ats = couverture(cv, motsCles)
  const modifier = (nouveau: CV) => adaptation && enregistrer({ ...adaptation, cv: nouveau })
  const basculer = (b: Bloc) => modifier({ ...cv, projets: cv.projets.some(x => x.id === b.id) ? cv.projets.filter(x => x.id !== b.id) : [...cv.projets, { ...b, puces: b.puces.slice(0, 3) }] })
  return (
    <div className="atelier">
      <aside>
        <a href="#cv">Toutes les offres</a>
        <h1>{offre.titre}</h1>
        <p className="sous">{offre.entreprise}{offre.lieu && `, ${offre.lieu.split(',')[0]}`}</p>
        {!offre.description ? <form onSubmit={completer}><label>Cette offre vient d'un e-mail. Colle ici le texte de l'annonce.<textarea name="description" required minLength={80} /></label><button className="principal">Enregistrer le texte</button></form>
          : <div className="actions"><button className={adaptation ? '' : 'principal'} disabled={occupe} onClick={() => (!adaptation || confirm('Refaire une version ? Tes retouches seront remplacées.')) && adapter(offre.id)}>{occupe ? 'Adaptation en cours, environ 30 s…' : adaptation ? 'Refaire' : 'Adapter mon CV'}</button>
            {adaptation && <button className="principal" onClick={() => imprimer(original.nom, offre.entreprise)}>Enregistrer en PDF</button>}</div>}
        {adaptation ? <>
          <p className="sous">Clique dans le CV pour corriger un texte. Les passages surlignés ont changé, le surlignage n'apparaît pas dans le PDF.</p>
          {remplissage === 'deborde' && <div className="alerte bloc">Le CV dépasse une page. Retire un projet ou raccourcis un texte avant de l'enregistrer.</div>}
          {remplissage === 'vide' && <div className="alerte bloc">Il reste du vide en bas de page. Ajoute un projet.</div>}
          {motsCles.length > 0 && <>
            <h3>Mots-clés de l'offre : {ats.presents.length} sur {motsCles.length}</h3>
            <p className="sous">{couverture(depart, motsCles).presents.length} avec ton CV de base. Recherche au mot exact, comme un logiciel de tri.</p>
            <p className="etiquettes mots">{ats.presents.map(m => <i className="alternance" key={m}>{m}</i>)}{ats.absents.map(m => <i key={m}>{m} (absent)</i>)}</p>
          </>}
          <h3>Projets sur le CV</h3>
          <ul className="choix-projets">{original.projets.map(b => { const mis = cv.projets.some(x => x.id === b.id); return (
            <li key={b.id}><label><input type="checkbox" checked={mis} disabled={mis ? cv.projets.length === 1 : cv.projets.length >= 3} onChange={() => basculer(b)} /><span><b>{b.titre}</b>{mis && adaptation.raisons?.[b.id] && <span className="sous">{adaptation.raisons[b.id]}</span>}</span></label></li>) })}</ul>
          <label className="ordre">Ordre<select value={cv.projetsEnPremier ? 'projets' : 'experiences'} onChange={e => modifier({ ...cv, projetsEnPremier: e.target.value === 'projets' })}><option value="experiences">Expériences, puis projets</option><option value="projets">Projets, puis expériences</option></select></label>
          {adaptation.raisonOrdre && <p className="sous">{adaptation.raisonOrdre}</p>}
          {adaptation.corrections.length > 0 && <div className="alerte bloc"><b>Reformulations refusées</b><ul>{adaptation.corrections.map(c => <li key={c}>{c}</li>)}</ul></div>}
          <h3>Demandé, absent de ton CV</h3>
          {adaptation.manques.length ? <ul className="puces">{adaptation.manques.map(m => <li key={m}>{m}</li>)}</ul> : <p>Rien de notable.</p>}
          <h3>Avant de postuler</h3><ul className="puces">{adaptation.conseils.map(c => <li key={c}>{c}</li>)}</ul>
          <h3>Message de candidature</h3>
          <textarea className="message-candidature" aria-label="Message de candidature" key={adaptation.message} defaultValue={adaptation.message} onBlur={e => e.target.value !== adaptation.message && enregistrer({ ...adaptation, message: e.target.value })} />
          <button onClick={() => navigator.clipboard.writeText(adaptation.message).then(() => setMessage('Message copié.'), () => setMessage('Copie impossible, sélectionne le texte.'))}>Copier le message</button>
        </> : <p className="sous">Claude choisit tes projets les plus proches de l'offre, réordonne et reformule ton CV. Dates, entreprises, formations et certifications ne changent jamais.</p>}
      </aside>
      <div className="cadre-feuille"><Feuille cv={cv} original={original} modifier={adaptation ? modifier : undefined} surRemplissage={setRemplissage} /></div>
    </div>
  )
}

function imprimer(nom: string, entreprise: string) {
  const titre = document.title
  document.title = `CV ${nom} - ${entreprise}`.replace(/[\\/:*?"<>|]/g, ' ')
  addEventListener('afterprint', () => { document.title = titre }, { once: true })
  print()
}

/** Remplit exactement une page A4 : la plus grande police qui tient, puis des espacements élargis jusqu'en bas. */
function remplir(el: HTMLElement): Remplissage {
  const page = 297 * 96 / 25.4
  const tient = (corps: number, air: number) => {
    el.style.setProperty('--corps', `${corps}pt`); el.style.setProperty('--air', String(air))
    return el.getBoundingClientRect().height <= page
  }
  const maximum = (min: number, max: number, essai: (x: number) => boolean) => {
    if (essai(max)) return max
    for (let i = 0; i < 12; i++) { const m = (min + max) / 2; if (essai(m)) min = m; else max = m }
    return min
  }
  el.style.height = 'auto'
  try {
    if (!tient(CORPS_MIN, AIR_MIN)) return 'deborde'
    const corps = tient(CORPS_MIN, 1) ? maximum(CORPS_MIN, CORPS_MAX, c => tient(c, 1)) : CORPS_MIN
    const air = maximum(AIR_MIN, AIR_MAX, a => tient(corps, a))
    tient(corps, air)
    return page - el.getBoundingClientRect().height > 15 ? 'vide' : 'pleine'
  } finally { el.style.height = '' }
}
const CORPS_MIN = 9, CORPS_MAX = 10.8, AIR_MIN = 0.5, AIR_MAX = 2.4
const lienCourt = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')

export function Feuille({ cv, original, modifier, surRemplissage }: { cv: CV; original: CV; modifier?: (cv: CV) => void; surRemplissage: (r: Remplissage) => void }) {
  const feuille = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { if (feuille.current) surRemplissage(remplir(feuille.current)) }, [cv, surRemplissage])
  const texte = (valeur: string, avant: string, poser: (t: string) => CV) => (
    <span key={valeur} className={valeur !== avant ? 'change' : ''} contentEditable={!!modifier} suppressContentEditableWarning spellCheck={false}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
      onBlur={e => { const t = (e.currentTarget.textContent ?? '').replace(/\s+/g, ' ').trim(); if (t && t !== valeur) modifier?.(poser(t)); else e.currentTarget.textContent = valeur }}>{valeur}</span>
  )
  const bloc = (cle: 'experiences' | 'projets') => (b: Bloc) => (
    <div className="bloc-cv" key={b.id}>
      <p className="ligne-cv"><span><b>{b.titre}</b>{b.organisation && ` | ${b.organisation}`}{b.lien && <> | <a href={b.lien}>{lienCourt(b.lien)}</a></>}</span><span>{[b.dates, b.lieu].filter(Boolean).join(' | ')}</span></p>
      <ul>{b.puces.map(p => <li key={p.id}>{texte(p.texte, original[cle].find(x => x.id === b.id)?.puces.find(x => x.id === p.id)?.texte ?? '',
        t => ({ ...cv, [cle]: cv[cle].map(x => x.id !== b.id ? x : { ...x, puces: x.puces.map(y => y.id === p.id ? { ...y, texte: t } : y) }) }))}</li>)}</ul>
      {b.stack && <p><b>Stack :</b> {b.stack}</p>}
    </div>
  )
  const experiences = <><h2>Expérience professionnelle</h2>{cv.experiences.map(bloc('experiences'))}</>
  const projets = <><h2>Projets</h2>{cv.projets.map(bloc('projets'))}</>
  return (
    <div className="feuille" ref={feuille} aria-label="Aperçu du CV">
      <h1>{cv.nom}</h1>
      <p className="titre-cv">{texte(cv.titre, original.titre, t => ({ ...cv, titre: t }))}</p>
      <p className="contact">{cv.contact.map((c, i) => <span key={c.texte}>{i > 0 && ' | '}{c.lien ? <a href={c.lien}>{c.texte}</a> : c.texte}</span>)}</p>
      <h2>Profil</h2><p>{texte(cv.profil, original.profil, t => ({ ...cv, profil: t }))}</p>
      {cv.projetsEnPremier ? <>{projets}{experiences}</> : <>{experiences}{projets}</>}
      <h2>Compétences</h2>{cv.competences.map(c => <p key={c.categorie}><b>{c.categorie} :</b> {c.elements.join(', ')}</p>)}
      <h2>Formation</h2>{cv.formations.map(f => <p className="ligne-cv" key={f.titre}><span>{f.titre}</span><span>{f.dates}</span></p>)}
      <h2>Certifications</h2><p>{cv.certifications.join(' | ')}</p>
      <h2>Langues</h2><p>{cv.langues.join(' | ')}</p>
    </div>
  )
}
