# Post-mortem

## 2026-12-29 : la collecte du matin échoue sur les 58 sources

- **Symptôme :** `fetch failed` sur toutes les sources, aucune nouvelle offre. La tâche planifiée affichait pourtant un résultat 0.
- **Pistes testées :** l'accès à l'API SmartRecruiters, testé plus tard dans la journée, fonctionne. L'heure de lancement (12 h 56 au lieu de 7 h) montre une exécution en rattrapage.
- **Cause racine (probable, non reproduite) :** la tâche est partie avant que le réseau soit utilisable, sans doute au réveil du PC. L'option `RunOnlyIfNetworkAvailable` n'a pas suffi.
- **Solution :** `attendreReseau` dans `serveur/collecte.ts` teste la connexion avant la collecte, 10 minutes au maximum. Relance : 57 sources sur 58 lues, 17 nouvelles offres.
- **Prévention :** deux tests automatisés dans `tests/reseau.test.ts`.
- **Leçon :** une tâche planifiée doit vérifier elle-même ses dépendances. Un code de retour 0 ne prouve pas que le travail a été fait.

## 2026-12-29 : La bonne alternance ne renvoie presque rien

- **Symptôme :** clé valide, réponses 200, mais 9 offres lues et 5 retenues pour toute la France.
- **Pistes testées :** recherche par zone et par niveau de diplôme, puis sans code métier. Cette dernière a montré des offres informatiques classées sous des codes absents de notre liste (M1852, M1839).
- **Cause racine :** liste de 6 codes ROME écrite en dur et dépassée, le référentiel ayant de nouveaux codes.
- **Solution :** interrogation de toute la famille M18, plus I1401 et I1404, par lots de 10 codes. Résultat : 44 offres lues, 16 retenues.
- **Prévention :** le filtre local fait le tri, la requête reste large.
- **Leçon :** une réponse 200 avec peu de résultats peut cacher une mauvaise requête. Comparer avec une recherche sans filtre.
