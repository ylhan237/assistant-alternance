# Assistant alternance

Application web locale qui automatise la partie répétitive d'une recherche d'alternance : collecter les offres, les trier, adapter le CV à chaque annonce et suivre les candidatures. **Rien n'est envoyé sans relecture ni confirmation.**

**Stack :** TypeScript, Node.js 24, React 19, SQLite, Vite. Pas de framework serveur.

![Page d'accueil : tâches du jour](docs/captures/jour.png)

## Essayer en 1 minute

Il faut Node.js 24 ou plus récent. La démonstration utilise des données fictives en mémoire : ni clé, ni collecte, ni mail envoyé.

```bash
git clone https://github.com/ylhan237/assistant-alternance.git
cd assistant-alternance
npm install
npm run build
npm run demo
```

Puis ouvrir http://localhost:4322

## Fonctionnalités

- **Collecte quotidienne** depuis des API publiques, les sites carrières d'une cinquantaine d'entreprises et les alertes reçues par e-mail
- **Tri** par contrat, domaine, compétences et fraîcheur, avec une note sur 100 et la raison de chaque mise à l'écart
- **CV adapté par IA**, avec un contrôle automatique des inventions
- **Candidatures spontanées** vers les adresses de service publiées par les entreprises
- **Suivi** des candidatures et relances à 7 jours, deux au maximum

### CV adapté

L'IA choisit les projets, réordonne et reformule. Le code compare ensuite chaque texte à l'original : si une technologie connue ou un chiffre n'y figure pas, la version d'origine est remise. Ci-dessous, une mention de Kubernetes a été refusée.

![CV adapté et reformulation refusée](docs/captures/cv.png)

### Candidatures spontanées

![Mail de candidature à relire](docs/captures/spontanees.png)

## Architecture

```mermaid
flowchart LR
  S[API d'offres et sites carrières] --> C[Collecte]
  G[Alertes Gmail] --> C
  C --> F[Filtre et note]
  F --> B[(SQLite)]
  B <--> A[API locale Node.js]
  A <--> R[Interface React]
  A <--> I[IA en ligne de commande]
  A --> M[Envoi Gmail après confirmation]
```

| Fichier | Rôle |
|---|---|
| `serveur/sources.ts` | Lecture des API et des sites carrières |
| `serveur/gmail.ts` | Lecture seule des alertes et des réponses |
| `serveur/filtre.ts` | Contrat, domaine, note et exclusions |
| `serveur/cv.ts` | Appels à l'IA et contrôle des inventions |
| `serveur/ats.ts` | Mots-clés de l'offre retrouvés dans le CV |
| `serveur/spontanees.ts` | Recherche des entreprises et de leur contact |
| `serveur/envoi.ts` | CV en PDF et envoi par Gmail |
| `serveur/serveur.ts` | API locale |
| `serveur/base.ts` | Base SQLite |
| `src/` | Interface React |
| `demo/` | Démonstration aux données fictives |

## Choix techniques

| Choix | Raison |
|---|---|
| Application locale, écoute sur `127.0.0.1` | Le CV et les échanges restent sur le PC. Les requêtes venant d'un autre site sont refusées |
| SQLite intégré à Node.js | Un seul utilisateur : un fichier suffit, sans serveur à administrer |
| Serveur HTTP natif | Peu de routes, donc une dépendance de moins à maintenir |
| Contrôle de l'IA par du code | Une consigne ne garantit rien, une comparaison se teste |
| IA sans outil, sauf la recherche web d'un site d'entreprise | Un texte piégé dans une annonce ne peut déclencher aucune action sur le PC |

**Données personnelles :** clés, CV et base sont exclus du dépôt. Le nom et les coordonnées ne sont pas transmis à l'IA. Seules les adresses de service (recrutement@, contact@) sont retenues, jamais celle d'une personne, et le fichier `robots.txt` est respecté.

## Utilisation avec de vraies données

L'usage complet est prévu pour Windows.

1. Copier `.env.example` en `.env` et remplir les clés voulues. Une source sans clé est ignorée.
2. Créer `donnees/cv.json` en suivant l'interface `CV` de `serveur/cv.ts`. Un exemple complet se trouve dans `demo/demo.ts`.
3. Installer et connecter la commande `claude`, utilisée pour la rédaction.
4. Lancer `npm run collecte`, puis `npm start`, et ouvrir http://localhost:4321
5. Facultatif, planifier la collecte du matin : `powershell -ExecutionPolicy Bypass -File scripts/planifier.ps1 -Heure 07:00`

## Tests

`npm test` lance les tests automatisés : filtre, contrôle des inventions, parcours d'adaptation, envoi unique et relances. Les problèmes rencontrés sont analysés dans le [post-mortem](docs/POSTMORTEM.md).

## Limites

- LinkedIn, Indeed, HelloWork et Welcome to the Jungle bloquent la lecture automatique : leurs offres passent par les alertes e-mail ou un copier-coller.
- Le contrôle repère les technologies connues et les chiffres, pas une formulation exagérée. La relecture reste nécessaire.
- La liste des compétences qui sert à noter les offres est écrite dans `serveur/filtre.ts` : elle est à adapter à chaque profil.
