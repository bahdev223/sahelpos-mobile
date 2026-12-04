# Recette synchronisation et finances — 4 décembre 2026

Branche : `fix/sync-integrity-20261204`. Révision effectivement testée : `a2d261a6445e78da6f11ecf8654e48add3b6ac17`.

## Contrôles exécutés
- VPS de test : vmi3682840, répertoire temporaire isolé, Node.js 24.22.3, TypeScript 6.0.3 installé séparément, SQLite en mémoire et serveur HTTP simulé.
- `node --test tests/mobile-sync-safety.test.cjs` : 13/13 réussis (b999d80).
- `node --test tests/*.test.cjs` : 110/110 réussis, 0 échec, 0 ignoré sur a2d261a. Durée rapportée 9769.8 ms.
- Les quatre tests de lecture historique nécessitaient des mocks des dépendances financières ; assertions métier conservées.

## Modifications
- Cycle de sync unique, ACK conditionnel, réception différée avec écritures locales non confirmées, contrôle des dépendances.
- Migration SQLite additive 17 : journal operation_vente, identifiant stable et montant initial conservé pour la création avant règlement. Règlements espèces/Mobile Money et annulations transmises au contrat operations_vente déjà présent dans le code Web.
- Rôle et compte contrôlés, refus du trop-perçu, restauration du stock parent et variante.

## Limites et gates de livraison
- Aucun déploiement, build APK, GitHub Actions ni fusion. Aucun Desktop modifié. Aucune base commerciale utilisée.
- Installation complète des dépendances non confirmée ; vérification tsc --noEmit non obtenue. Les tests transpileront le code mais ne remplacent pas ce contrôle.
- Le serveur Web réellement déployé et la présence de operations_vente en production ne sont pas vérifiés. Faire recette Django et bout-en-bout sur base de test avec deux appareils, perte ACK et coupure.
- La réception est conservatoirement différée dès qu'une page métier arrive alors que l'outbox reste non vide. Affiner l'isolation des conflits ; ne pas purger une file bloquée.
- Les paiements/annulations des anciennes builds sans journal ne sont pas rétroactivement inventés ni corrigés. Prévoir réconciliation manuelle des historiques.
- Restent à traiter la pagination et les dépendances serveur, l'autorité des snapshots de stock, les conflits multi-appareils, l'atomicité native Android (tests SQLite simulés) et la recette sur APK signé.
