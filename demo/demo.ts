// Démonstration : données fictives en mémoire, aucun accès réseau, aucun mail envoyé, aucune clé nécessaire.
import { changerStatut, dansJours, enregistrerOffre, ouvrirBase } from '../serveur/base.ts'
import { assembler, signature, type CV, type Proposition } from '../serveur/cv.ts'
import { analyser, type OffreBrute } from '../serveur/filtre.ts'
import { imprimerPdf } from '../serveur/envoi.ts'
import { creerServeur } from '../serveur/serveur.ts'

const PORT = 4322
const ilYA = (jours: number) => new Date(Date.now() - jours * 864e5).toISOString()

const cv: CV = {
  nom: 'Camille Exemple', titre: 'Alternance ingénieur DevOps et cloud',
  contact: [{ texte: 'camille@exemple.example', lien: 'mailto:camille@exemple.example' }, { texte: '01 99 00 00 00' }, { texte: 'Paris' }],
  profil: "Étudiant en informatique, je conteneurise et je déploie des applications web. Dernière réalisation : une chaîne d'intégration continue complète pour une API Python.",
  experiences: [{ id: 'exp1', titre: 'Stagiaire administration systèmes', organisation: 'Atelier Fictif', dates: '2026', lieu: 'Paris', stack: 'Linux, Docker, GitLab CI, Python', puces: [
    { id: 'exp1a', texte: "Conteneurisation de 3 applications internes avec Docker" }, { id: 'exp1b', texte: 'Scripts Python de sauvegarde lancés chaque nuit sur des serveurs Linux' },
    { id: 'exp1c', texte: "Pipeline GitLab CI : tests, construction de l'image et publication" }] }],
  projets: [
    { id: 'biblio', titre: 'API de bibliothèque', organisation: '', stack: 'Python, Docker, GitHub Actions, PostgreSQL', puces: [{ id: 'b1', texte: 'API de prêt de livres en Python avec base PostgreSQL' }, { id: 'b2', texte: 'Tests et image Docker construits par GitHub Actions' }, { id: 'b3', texte: "Documentation d'installation en 5 étapes" }] },
    { id: 'meteo', titre: 'Tableau de bord météo', organisation: '', stack: 'React, TypeScript', puces: [{ id: 'm1', texte: 'Interface React qui compare les prévisions de 2 sources' }, { id: 'm2', texte: 'Composants testés et typés avec TypeScript' }] },
    { id: 'infra', titre: 'Infrastructure de test', organisation: '', stack: 'Terraform, Ansible, AWS, Linux', puces: [{ id: 'i1', texte: 'Réseau et serveur AWS décrits avec Terraform' }, { id: 'i2', texte: 'Configuration Linux automatisée avec Ansible' }, { id: 'i3', texte: "Destruction de l'environnement en 1 commande pour limiter les coûts" }] },
  ],
  competences: [{ categorie: 'Développement', elements: ['Python', 'TypeScript', 'React'] }, { categorie: 'DevOps', elements: ['Docker', 'GitLab CI', 'GitHub Actions', 'Terraform', 'Ansible'] }, { categorie: 'Systèmes et cloud', elements: ['Linux', 'AWS', 'PostgreSQL'] }],
  certifications: ['Certification fictive de démonstration'], formations: [{ titre: 'Master informatique, École Exemple', dates: '2026 à 2028' }], langues: ['Français', 'Anglais B2'],
}

/** Réponse d'IA préparée à l'avance. La mention de Kubernetes est volontaire : elle montre le contrôle des inventions. */
const proposition: Proposition = {
  titre: 'Alternance ingénieur DevOps, automatisation cloud',
  profil: "Étudiant en informatique, j'automatise l'infrastructure avec Terraform et Ansible et je livre avec Docker. Dernière réalisation : une chaîne d'intégration continue complète pour une API Python.",
  puces: [{ id: 'exp1c', texte: "Pipeline CI/CD GitLab CI : tests, construction de l'image et publication" }, { id: 'exp1a', texte: 'Déploiement de 3 applications internes sur Kubernetes' }, { id: 'exp1b', texte: '' }, { id: 'i1', texte: 'Infrastructure as Code : réseau et serveur AWS décrits avec Terraform' }],
  competences: [{ categorie: 'DevOps', elements: ['Terraform', 'Ansible', 'Docker'] }, { categorie: 'Systèmes et cloud', elements: ['AWS', 'Linux'] }],
  projets: [{ id: 'infra', raison: "Prouve Terraform, Ansible et AWS, au cœur de l'offre" }, { id: 'biblio', raison: 'Montre une chaîne CI/CD complète avec Docker' }, { id: 'meteo', raison: 'Ajoute une preuve en développement' }],
  projetsEnPremier: true, raisonOrdre: "Le projet d'infrastructure prouve mieux Terraform et AWS que le stage.",
  motsCles: ['Terraform', 'Ansible', 'AWS', 'Docker', 'CI/CD', 'Linux', 'Infrastructure as Code', 'Kubernetes', 'Prometheus'],
  manques: ['Kubernetes', 'Prometheus'], conseils: ["Prépare une démonstration de 5 minutes de l'infrastructure de test.", 'Déploie une petite application sur un cluster Kubernetes local.', "Relis la documentation de Prometheus avant l'entretien."],
  message: "Bonjour,\n\nVotre offre associe Terraform, Ansible et AWS, trois outils que j'ai utilisés pour décrire et configurer un environnement de test complet. Pendant mon stage, j'ai aussi mis en place un pipeline GitLab CI qui teste, construit et publie les images Docker.\n\nJe serais heureux d'en parler avec vous.\n\nCordialement,",
}

const annonce = "Rejoins l'équipe plateforme. Tu participes à l'Infrastructure as Code avec Terraform et Ansible sur AWS, aux pipelines CI/CD, aux images Docker et à la supervision Prometheus d'un cluster Kubernetes sous Linux."
const offre = (entreprise: string, titre: string, lieu: string, jours: number, description = annonce): OffreBrute => ({ source: 'Démonstration', entreprise, titre, lieu, url: 'https://exemple.example/offre', description, publieeLe: ilYA(jours) })
const offres = [
  offre('Nuagia', 'Alternance ingénieur DevOps', 'Paris', 1), offre('Orbitech Démo', 'Alternance ingénieur cloud AWS', 'Lyon', 2, 'Automatisation AWS avec Terraform, scripts Python et pipelines GitLab CI.'),
  offre('Pixel & Fils', 'Alternance développeur full stack', 'Nantes', 3, 'Développement React et TypeScript, API Python, tests et Docker.'), offre('Banque Imaginaire', 'Alternance analyste cybersécurité', 'Paris', 5, 'Analyse des alertes, scripts Python, durcissement Linux. Habilitation possible.'),
  offre('Nuagia', 'Stage ingénieur SRE', 'Paris', 1), offre('Datalune', 'Stage développeur Python', 'Lille', 4, 'API Python, Docker et PostgreSQL.'), offre('Rail Fictif', 'Stage ingénieur systèmes et réseaux', 'Toulouse', 6, 'Administration Linux et Ansible.'),
  offre('Défense Démo', 'Alternance développeur logiciel', 'Rennes', 2, 'Développement Python. Nationalité française requise.'),
]

const db = ouvrirBase(':memory:')
for (const o of offres) enregistrerOffre(db, o, analyser(o), new Date().toISOString())
db.prepare('INSERT INTO sources (nom, date, lues, erreur) VALUES (?,?,?,NULL)').run('Démonstration', new Date().toISOString(), offres.length)
db.prepare('INSERT INTO cv_adaptes (offre_id, contenu, date) VALUES (1,?,?)').run(JSON.stringify(assembler(cv, proposition, annonce)), new Date().toISOString())

const suivre = (entreprise: string, titre: string, etapes: Parameters<typeof changerStatut>[2][], envoi: number, relance: number | null) => {
  const id = Number(db.prepare("INSERT INTO candidatures (entreprise, titre, statut, creee_le) VALUES (?,?,'a_postuler',?)").run(entreprise, titre, ilYA(-envoi)).lastInsertRowid)
  for (const e of etapes) changerStatut(db, id, e)
  db.prepare('UPDATE candidatures SET envoyee_le = ?, relance_le = ? WHERE id = ?').run(dansJours(envoi), relance === null ? null : dansJours(relance), id)
}
suivre('Studio Boréal', 'Alternance DevOps', ['envoyee'], -7, 0)
suivre('Cartographe SA', 'Alternance développeur back-end', ['envoyee'], -2, 5)
suivre('Hôtel des Données', 'Stage data et cloud', ['envoyee', 'entretien'], -12, null)

const mail = { objet: 'Candidature spontanée : alternance DevOps', projets: ['infra', 'biblio'], alertes: [],
  corps: `Bonjour,\n\nVous hébergez des applications pour des collectivités. C'est le type d'environnement que j'aime automatiser : j'ai décrit un réseau et un serveur AWS avec Terraform, puis configuré Linux avec Ansible.\n\nMon CV est joint. Seriez-vous disponible pour un échange de 15 minutes ?\n\nCordialement,\n${signature(cv)}` }
const ajouterEntreprise = db.prepare("INSERT INTO entreprises (siret, nom, taille, secteur, adresse, site, email, type_email, page, preuve, objet, corps, projets) VALUES (?,?,?,?,?,?,?,?,?,'SIREN',?,?,?)")
const entreprises = [['Hébergeur Fictif', '20-49', 'Hébergement informatique', '1 rue de la Démo 75000 Paris', 'hebergeur'], ['Logiciels Imaginaires', '50-99', 'Édition de logiciels', '2 rue de la Démo 69000 Lyon', 'logiciels'], ['Réseaux Inventés', '10-19', 'Télécommunications', '3 rue de la Démo 44000 Nantes', 'reseaux']]
entreprises.forEach(([nom, taille, secteur, adresse, d], i) => ajouterEntreprise.run(`demo-${i}`, nom, taille, secteur, adresse, `https://${d}.example`, `recrutement@${d}.example`, 'recrutement', `https://${d}.example/contact`,
  i ? null : mail.objet, i ? null : mail.corps, i ? '[]' : JSON.stringify(mail.projets)))

// Valeurs factices : elles masquent seulement l'aide de configuration. Tous les appels externes sont remplacés ci-dessous.
Object.assign(process.env, { LBA_JETON: 'demo', FT_CLIENT_ID: 'demo', GMAIL_ADRESSE: 'demo@exemple.example', GMAIL_MOT_DE_PASSE_APP: 'demo' })
creerServeur(db, async () => ({ retenues: 0, erreurs: 0 }) as any, async () => proposition, () => cv, {
  rediger: async () => mail, relance: async () => ({ objet: 'Suite à ma candidature', corps: `Bonjour,\n\nAvez-vous pu étudier ma candidature ? Je reste disponible pour un échange de 15 minutes.\n\nCordialement,\n${signature(cv)}` }),
  chercherSites: async () => [], contact: async () => null, imprimer: imprimerPdf, envoyer: async () => 'demo', actualiser: async () => {},
}).listen(PORT, '127.0.0.1', () => console.log(`Démonstration : http://localhost:${PORT}`))
