export async function api<T>(chemin: string, methode = 'GET', corps?: unknown): Promise<T> {
  const r = await fetch(`/api/${chemin}`, methode === 'GET' ? {} : { method: methode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(corps ?? {}) })
  const j = await r.json()
  if (!r.ok) throw new Error(j.erreur ?? 'Erreur inconnue')
  return j
}
export const dateCourte = (d: string | null) => d ? new Date(d.length === 10 ? `${d}T12:00` : d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
export const aujourdhui = () => new Date().toLocaleDateString('sv-SE')
