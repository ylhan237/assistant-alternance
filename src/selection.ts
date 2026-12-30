import { CONTRAT_A_VERIFIER, estSupport } from '../serveur/filtre.ts'

export interface Offre {
  id: number; source: string; entreprise: string; titre: string; lieu: string; url: string; publiee_le: string | null
  contrat: 'alternance' | 'stage' | null; domaine: string | null; score: number; competences: string[]; alertes: string[]
  exclusion: string | null; trouvee_le: string; description: string
}

/** Sélection du matin : les alternances d'abord, puis des stages, puis le support, puis les contrats à vérifier, avec au plus 2 offres par entreprise. */
export function selectionDuMatin(offres: Offre[], taille = 10): Offre[] {
  const parEntreprise = new Map<string, number>()
  const res: Offre[] = []
  const rang = (o: Offre) => o.alertes?.some(a => a.startsWith(CONTRAT_A_VERIFIER)) ? 'incertain' : estSupport(o.titre ?? '') ? 'support' : o.contrat
  for (const groupe of ['alternance', 'stage', 'support', 'incertain']) {
    for (const o of offres.filter(x => rang(x) === groupe).sort((a, b) => b.score - a.score)) {
      const n = parEntreprise.get(o.entreprise) ?? 0
      if (res.length >= taille || (n >= 2 && !o.entreprise.startsWith('Voir sur') && !o.entreprise.startsWith('Entreprise non'))) continue
      parEntreprise.set(o.entreprise, n + 1)
      res.push(o)
    }
  }
  return res
}

const HEURES_24 = 864e5
export const estNouvelle = (o: Offre, maintenant = Date.now()) => maintenant - Date.parse(o.trouvee_le) < HEURES_24
