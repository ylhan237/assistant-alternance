// Mots-clés de l'offre retrouvés dans le CV. Fonctions pures, partagées avec l'interface.
import type { CV } from './cv.ts'
import { normaliser } from './filtre.ts'

/** Recherche littérale, comme un ATS simple : mot entier, accents, casse et pluriel ignorés. Les synonymes ne comptent pas. */
export function contient(texte: string, mot: string): boolean {
  const mots = normaliser(mot).split(/[\s/-]+/).filter(Boolean).map(m => m.replace(/(?<=\w{3})[sx]$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[sx]?')
  return mots.length > 0 && new RegExp(`(?<![a-z0-9])${mots.join('[\\s/-]+')}(?![a-z0-9+#])`).test(normaliser(texte))
}

const texteBloc = (b: CV['projets'][number]) => [b.titre, b.organisation, b.stack, ...b.puces.map(p => p.texte)].join(' . ')
export const texteCV = (cv: CV) => [cv.titre, cv.profil, ...cv.experiences.map(texteBloc), ...cv.projets.map(texteBloc),
  ...cv.competences.map(c => `${c.categorie} : ${c.elements.join(', ')}`), ...cv.certifications, ...cv.formations.map(f => f.titre), ...cv.langues].join(' . ')

export function couverture(cv: CV, motsCles: string[]) {
  const texte = texteCV(cv)
  return { presents: motsCles.filter(m => contient(texte, m)), absents: motsCles.filter(m => !contient(texte, m)) }
}
