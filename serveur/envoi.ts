// Envoi d'un mail avec le CV en pièce jointe, uniquement à la demande de l'utilisateur.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTransport } from 'nodemailer'

export interface Courrier { a: string; objet: string; corps: string; pdf?: Buffer; nomPdf?: string; /** Message auquel répondre, pour rester dans le même fil. */ repondA?: string | null }

export async function envoyerParGmail(c: Courrier, env = process.env): Promise<string> {
  if (!env.GMAIL_ADRESSE || !env.GMAIL_MOT_DE_PASSE_APP) throw new Error('Gmail n’est pas configuré dans le fichier .env')
  const t = createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: env.GMAIL_ADRESSE, pass: env.GMAIL_MOT_DE_PASSE_APP.replace(/\s/g, '') } })
  const r = await t.sendMail({ from: env.GMAIL_ADRESSE, to: { name: '', address: c.a }, subject: c.objet, text: c.corps,
    ...(c.repondA ? { inReplyTo: c.repondA, references: c.repondA } : {}), attachments: c.pdf ? [{ filename: c.nomPdf, content: c.pdf, contentType: 'application/pdf' }] : [] })
  return r.messageId
}

const NAVIGATEURS = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe']

/** Imprime une page de l'application en PDF avec Edge, sans fenêtre. */
export async function imprimerPdf(url: string): Promise<Buffer> {
  const navigateur = NAVIGATEURS.find(existsSync)
  if (!navigateur) throw new Error('Edge ou Chrome est introuvable, le CV ne peut pas être créé')
  const dossier = mkdtempSync(join(tmpdir(), 'cv-pdf-')), fichier = join(dossier, 'cv.pdf')
  const p = spawn(navigateur, ['--headless', '--disable-gpu', '--no-first-run', '--no-pdf-header-footer', `--user-data-dir=${join(dossier, 'profil')}`, '--virtual-time-budget=6000', `--print-to-pdf=${fichier}`, url], { windowsHide: true, stdio: 'ignore' })
  let erreur: Error | null = null
  p.on('error', e => { erreur = e })
  try {
    for (let i = 0; i < 100; i++) {
      if (erreur) throw erreur
      await new Promise(r => setTimeout(r, 300))
      if (!existsSync(fichier)) continue
      const pdf = readFileSync(fichier)
      if (!pdf.subarray(-32).includes('%%EOF')) continue
      const pages = pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length
      if (pages !== 1) throw new Error(`Le CV fait ${pages ?? 0} pages au lieu d'une`)
      return pdf
    }
    throw new Error('La création du PDF a pris trop de temps')
  } finally { p.kill(); setTimeout(() => { try { rmSync(dossier, { recursive: true, force: true }) } catch { /* profil encore verrouillé, dossier temporaire */ } }, 3000).unref() }
}
