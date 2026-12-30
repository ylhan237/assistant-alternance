import { useState, type FormEvent } from 'react'
import { api, aujourdhui, dateCourte } from './api.ts'

const STATUTS = { a_postuler: 'À postuler', envoyee: 'Envoyée', relancee: 'Relancée', entretien: 'Entretien', acceptee: 'Acceptée', refusee: 'Refusée' }
type Statut = keyof typeof STATUTS
export interface Candidature {
  id: number; offre_id: number | null; contrat: 'alternance' | 'stage'; entreprise: string; titre: string; lieu: string; url: string; statut: Statut; envoyee_le: string | null; relance_le: string | null; notes: string
  email: string | null; relance_objet: string | null; relance_corps: string | null; relances: number
  suggestion: { statut: Statut; sujet: string } | null; evenements: { date: string; texte: string }[]
}
export type Agir = (f: () => Promise<unknown>, ok?: string) => Promise<void>

export function Candidatures({ liste, agir }: { liste: Candidature[]; agir: Agir }) {
  const [filtre, setFiltre] = useState<Statut | ''>('')
  const [ajout, setAjout] = useState(false)
  const aRelancer = liste.filter(c => c.relance_le && c.relance_le <= aujourdhui())
  const ajouter = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget))
    agir(async () => { await api('candidatures', 'POST', f); setAjout(false) }, 'Candidature ajoutée.')
  }
  return (
    <section className="page">
      <div className="entete"><h1>Candidatures</h1><button onClick={() => setAjout(!ajout)}>{ajout ? 'Annuler' : 'Ajouter à la main'}</button></div>
      {ajout && <form className="ajout" onSubmit={ajouter}>
        <label>Entreprise<input name="entreprise" required autoFocus /></label><label>Poste<input name="titre" required /></label>
        <label>Lien de l'annonce<input name="url" type="url" /></label>
        <label>Statut<select name="statut">{Object.entries(STATUTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <button className="principal">Ajouter</button></form>}
      {aRelancer.length > 0 && <p className="alerte bloc">À relancer : {aRelancer.map(c => c.entreprise).join(', ')}.</p>}
      <div className="etapes" role="group" aria-label="Filtrer par statut">{(Object.keys(STATUTS) as Statut[]).map(s => (
        <button key={s} aria-pressed={filtre === s} onClick={() => setFiltre(filtre === s ? '' : s)}><b>{liste.filter(c => c.statut === s).length}</b>{STATUTS[s]}</button>
      ))}</div>
      {!liste.length && <p className="vide">Aucune candidature suivie. Ajoute une offre depuis ta sélection du matin.</p>}
      <ul className="suivi">{liste.filter(c => !filtre || c.statut === filtre).map(c => <Fiche key={c.id} c={c} agir={agir} />)}</ul>
    </section>
  )
}

/** Relance rédigée par Claude, corrigée puis envoyée par l'utilisateur. Sans adresse, le texte se copie. */
export function Relance({ c, agir }: { c: Candidature; agir: Agir }) {
  const [occupe, setOccupe] = useState('')
  const lancer = async (nom: string, f: () => Promise<unknown>, ok?: string) => { setOccupe(nom); await agir(f, ok); setOccupe('') }
  const garder = (champ: 'email' | 'relance_objet' | 'relance_corps') => (e: { target: { value: string } }) => { if (e.target.value.trim() !== (c[champ] ?? '')) agir(() => api(`candidatures/${c.id}`, 'PATCH', { [champ]: e.target.value })) }
  const rediger = () => lancer('texte', () => api(`candidatures/${c.id}/relance`, 'POST'))
  if (!c.relance_corps) return <button disabled={!!occupe} onClick={rediger}>{occupe ? 'Rédaction en cours…' : 'Préparer la relance'}</button>
  return (
    <div className="courrier relance">
      <label>Destinataire<input type="email" key={c.email} defaultValue={c.email ?? ''} placeholder="Adresse du recruteur, si tu l'as" onBlur={garder('email')} /></label>
      <label>Objet<input key={c.relance_objet} defaultValue={c.relance_objet ?? ''} onBlur={garder('relance_objet')} /></label>
      <label>Message<textarea key={c.relance_corps} defaultValue={c.relance_corps} onBlur={garder('relance_corps')} /></label>
      <div className="actions">
        {c.email && <button className="principal" disabled={!!occupe} onClick={() => confirm(`Envoyer cette relance à ${c.entreprise}, à l'adresse ${c.email} ?`) && lancer('envoi', () => api(`candidatures/${c.id}/relancer`, 'POST', { confirme: c.email }), `Relance envoyée à ${c.email}.`)}>{occupe === 'envoi' ? 'Envoi…' : 'Envoyer la relance'}</button>}
        {!c.email && <button className="principal" onClick={() => agir(() => navigator.clipboard.writeText(c.relance_corps!), 'Relance copiée.')}>Copier le message</button>}
        {!c.email && <button onClick={() => agir(() => api(`candidatures/${c.id}`, 'PATCH', { statut: 'relancee' }), 'Relance notée.')}>Je l'ai relancée</button>}
        <button disabled={!!occupe} onClick={() => confirm('Refaire la relance ? Tes retouches seront remplacées.') && rediger()}>{occupe === 'texte' ? 'Rédaction en cours…' : 'Refaire'}</button>
      </div>
    </div>
  )
}

function Fiche({ c, agir }: { c: Candidature; agir: Agir }) {
  const maj = (x: object, ok?: string) => agir(() => api(`candidatures/${c.id}`, 'PATCH', x), ok)
  const retard = !!c.relance_le && c.relance_le <= aujourdhui()
  return (
    <li>
      <div className="tete">
        <div><b>{c.titre}</b><p className="sous">{c.entreprise}{c.lieu && `, ${c.lieu.split(',')[0]}`}{c.envoyee_le && `, envoyée le ${dateCourte(c.envoyee_le)}`}</p></div>
        <label>Statut<select value={c.statut} onChange={e => maj({ statut: e.target.value }, 'Statut mis à jour.')}>{Object.entries(STATUTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className={retard ? 'retard' : ''}>Relance<input type="date" key={c.relance_le} defaultValue={c.relance_le ?? ''} onBlur={e => e.target.value !== (c.relance_le ?? '') && maj({ relance_le: e.target.value })} /></label>
        {c.offre_id && <a href={`#cv/${c.offre_id}`}>CV adapté</a>}
        {c.url && <a href={c.url} target="_blank" rel="noreferrer">Annonce</a>}
      </div>
      {c.suggestion && <p className="alerte bloc">Mail reçu : « {c.suggestion.sujet} ». Passer en {STATUTS[c.suggestion.statut]} ?{' '}
        <button onClick={() => maj({ statut: c.suggestion!.statut })}>Oui</button> <button onClick={() => maj({ suggestion: null })}>Non</button></p>}
      {['envoyee', 'relancee'].includes(c.statut) && c.relances < 2 && (retard || c.relance_corps) && <Relance c={c} agir={agir} />}
      <details><summary>Notes et historique</summary>
        <textarea aria-label="Notes" defaultValue={c.notes} placeholder="Contact, questions à poser, retour d'entretien" onBlur={e => e.target.value !== c.notes && maj({ notes: e.target.value }, 'Notes enregistrées.')} />
        <ol>{c.evenements.map((e, i) => <li key={i}>{dateCourte(e.date)} : {e.texte}</li>)}</ol>
        <button onClick={() => confirm(`Retirer ${c.entreprise} du suivi ?`) && agir(() => api(`candidatures/${c.id}`, 'DELETE'), 'Candidature retirée.')}>Retirer du suivi</button>
      </details>
    </li>
  )
}
