# Mission prioritaire — stabiliser et livrer SahelPOS Android
Date : 12 décembre 2026 (Africa/Bamako).
Responsable d'exécution : agent de développement disposant d'un environnement Android/ADB autorisé.
**Objectif : une APK Android stable, signée, installable en mise à jour sans perte de données, avec preuves de recette.** Ne pas s'arrêter à un rapport d'audit ou à des propositions : reproduire, corriger, tester, documenter, recommencer. La publication commerciale reste conditionnée aux critères ci-dessous.

## 0. Périmètre et source de vérité
- Dépôt Android : bahdev223/sahelpos-mobile. Branche de travail : `release/android-stabilisation-20261212`, issue de `fix/sync-integrity-20261204` au SHA `15969d37882500e30e486d3e9a46b5d9aeb1b5f9`. Master relevé : c9409c8a39e1409e04ba5c72b86b1082c70b5ed1.
- Serveur canonique : bahdev223/sahelpos_web ; branche de correction à examiner : fix/sync-server-integrity-20261204, SHA c26d5daaf5c701ebfca23079a41e658ba7dbfd41. Ces références ne prouvent ni fusion ni déploiement. Comparer le contrat réellement servi en environnement de recette, notamment operations_vente, ACK, pagination et snapshot autoritaire.
- Source actuelle app.json/package.json : 1.3.0, versionCode 9, package tech.saheltech.sahelpos, Expo 57, RN 0.86. Vérifier le dernier APK réellement distribué avant d'attribuer une version supérieure. Candidat 1.3.1 seulement si cohérent avec l'historique réel.
- Lire AGENTS.md, docs/agents/CONSOLIDATION_2026-10-08.md, docs/mobile/README_MOBILE_AGENT.md, docs/mobile/recette-sync-2026-12-04.md et les docs Expo versionnées v57.0.0. Les versions historiques du guide ne font pas foi. Préserver les commits utiles des branches concurrentes ; pas de fusion aveugle de toutes les branches.
- Desktop, nouveaux modules et refonte générale hors périmètre. Priorité aux bugs, aux écrans réellement utilisables, à l'intégrité des ventes et à la publication d'une version fiable.
- Mobile offline-first, pas offline-only. Accounts et serveur restent autorités d'identité, Membre, boutique, rôle et licence. Ne pas recopier les mécanismes Desktop ni modifier les règles de prix sans examiner le contrat Mobile/Web.
- Aucune GitHub Actions (commits [skip ci], pas de PR vers master avant accord), aucune modification ni test destructif de production. Pas de secret, base client ou clé de signature dans Git. Pas de compilation native sur les VPS de ce chat. Utiliser le poste de l'agent, en environnement autorisé. Ne compiler qu'après le gate de stabilisation source décrit plus bas.

## 1. Démarrage immédiat — état réel et environnement léger
1. Vérifier git status, branches distantes, SHA, changements locaux et leur auteur. Si travail local non commité, le protéger sans reset/clean forcé. Reprendre la branche dédiée.
2. Identifier le mécanisme Android déjà utilisé par l'agent (AVD existant, appareil distant, outil d'interaction Android, ADB). Relever OS hôte, Node/JDK/SDK, RAM libre, stockage, appareil, API Android et ABI. Réutiliser cet environnement au lieu de lancer un émulateur dans la machine de 4 Go.
3. Installer les dépendances du lock uniquement si nécessaire. Node 24 compatible avec la recette précédente ; vérifier les prérequis SDK. Pas de mise à niveau massive Expo/RN/Gradle. Conserver le cache existant.
4. Exécuter et conserver les sorties :
   ```sh
   git status --short
   git rev-parse HEAD
   node --version
   npm ci --legacy-peer-deps
   node --test tests/*.test.cjs
   npx --no-install tsc --noEmit
   npm run test:branding
   adb devices -l
   ```
   Si une commande échoue, réparer la cause réelle ; ne pas masquer une assertion, supprimer un test ou forcer une dépendance.
5. Le rapport du 4 décembre documente des tests Node isolés, sans tsc complet, sans APK signée ni recette Android. Refaire toute la recette sur le SHA courant. Inspecter migrations, versions natives, configuration Expo et plugin signature. Pas de `expo prebuild --clean` ou de réinitialisation destructive.
6. Si ADB n'est pas la méthode utilisée, employer l'outil d'inspection de l'agent qui permet interaction et captures réelles ; consigner l'équivalent. Si l'accès Android est indisponible, continuer les corrections source et marquer le gate appareil bloqué, pas de faux screenshots.

### Exemples ADB (sur appareil/AVD de test, choisir SERIAL)
```sh
adb -s SERIAL shell getprop ro.build.version.release
adb -s SERIAL shell getprop ro.product.cpu.abilist
adb -s SERIAL shell am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p tech.saheltech.sahelpos
adb -s SERIAL shell screencap -p /sdcard/sahelpos-recette.png
adb -s SERIAL pull /sdcard/sahelpos-recette.png preuves/CASE-01.png
adb -s SERIAL shell rm /sdcard/sahelpos-recette.png
adb -s SERIAL shell uiautomator dump /sdcard/sahelpos-ui.xml
adb -s SERIAL pull /sdcard/sahelpos-ui.xml preuves/CASE-01.xml
adb -s SERIAL shell rm /sdcard/sahelpos-ui.xml
adb -s SERIAL logcat -d -t 2000
adb -s SERIAL shell dumpsys meminfo tech.saheltech.sahelpos
adb -s SERIAL shell dumpsys gfxinfo tech.saheltech.sahelpos
```
Créer le dossier de preuves hors Git. Inspecter la capture et le XML avant conservation : retirer PIN, QR, jetons, informations personnelles. Ne jamais utiliser de coordonnées fixes non vérifiées ; préférer les éléments accessibles, labels et testID. Les captures servent au diagnostic avant/après et ne sont pas des preuves suffisantes de cohérence financière. Ne pas vider logcat global ni modifier réseau d'un appareil commercial.

## 2. Priorité P0 — intégrité, sécurité et disponibilité
Traiter chaque P0 jusqu'à reproduction + correctif + test de non-régression. Voir matrice associée.
- Premier démarrage : Google/Accounts, identifiant historique, invitations QR, inscription boutique, deep link à froid/à chaud, annulation et expiration, refus mauvaise boutique/mauvais rôle, vraie licence signée. Ne pas faire confiance à un rôle transmis par QR. PIN haché via creerUtilisateur, biométrie système, PIN de secours. Pas de liste de comptes avant connexion. Aucune fuite inter-boutiques.
- SQLite : migrations idempotentes sur copie d'une base ancienne et base neuve ; NativeDatabase.prepareAsync, colonnes, contraintes, transactions, rollback, reprise après fermeture forcée. Mettre à jour sans perdre utilisateurs, PIN, profils, photos, ventes, stocks, outbox. Ne pas supprimer la base pour corriger une erreur.
- Ventes : stock insuffisant, quantité/prix invalide, changement d'unité, tarif/override permis, variante exacte, lot si capability, crédit client obligatoire, acompte, monnaie, paiement partiel, règlements, annulation et restauration stock exact. Vérifier CA, marge, dettes et stock par requêtes/exports isolés.
- Sync : single-flight, ACK incomplet/perdu, crash après push, reprise SENDING, modification locale pendant push, dépendances et pagination (>500 objets), transaction pull+curseur, idempotence des mouvements/ventes/operations_vente, snapshot de stock autoritaire vs delta, backfill, absence de boucle de blocage avec outbox non vide. Vérifier le contrat du serveur, ne jamais effacer une outbox échouée. Tester l'ancienne API si elle reste supportée ou arrêter explicitement avec message/diagnostic compatible sans perte. Deux appareils de test même boutique et isolation autre boutique ; scénarios simultanés, rapprochement des chiffres, mode avion et reprise.
- Auth/licences : révocation/désactivation, changement Membre, droit offline, expiration réelle, session et rôle réévalués. Pas de contournement pour rendre les tests verts.
- Critères P0 : aucun crash/ANR sur scénario essentiel, aucune perte/duplication de donnée, aucun accès illégitime, aucune incohérence stock/facture/solde, aucune migration destructrice. Un seul P0 non résolu bloque la release.

## 3. Priorité P1 — recette de chaque écran et métier
Parcourir les routes réelles app/ et src/profile-ui/ ; noter les capabilities actives, ne pas prétendre qu'un écran non implémenté existe. Écrans : accueil, caisse, catalogue, détail produit, stock, lots, alertes, inventaires, achats, fournisseurs, clients, ventes, facture, synchronisation, sauvegarde, boutique, utilisateurs, abonnement et imprimante. Tester menu, retour Android, clavier numérique, erreurs lisibles, loading, empty state, écran petit, orientation portrait, scroll, actions, état sauvegardé après reprise. Captures avant/après chaque correction visible.
- Habillement : modèle, showroom, taille/couleur, grille d'approvisionnement, commande, échange, inventaire, prix et stock SKU. Céréales & vrac : kg/sac, conversions, fractions, coût et quantité. Électricité/quincaillerie : caractéristiques, références, longueur, conditionnements. Les sept autres secteurs : commerce général, alimentation, friperie, électronique, cosmétique, pièces détachées et autre ; ouvrir et tester les parcours disponibles, pas une promesse de parité Web totale.
- Modes de vente réellement disponibles : détail, gros, mixte selon configurations serveur ; vérifier les règles et l'affichage plutôt que forcer une capability. Tester chaque combinaison supportée, marquer N/A avec preuve de non-applicabilité.
- Photo produit/client : chemin durable après redémarrage, synchronisation image si prévue, permissions et refus. Caméra : scan code-barres, QR invitation, QR connexion distincts. Notifications : stock faible et péremption locales. Imprimante : absence/refus Bluetooth ne bloque pas la vente. PDF/reçu réimpression et partage.
- Écran appareil réel : sur téléphone modeste Android 14 si disponible (en plus de l'émulateur), mesurer démarrage à froid, RAM (PSS), scroll catalogue, panier, latence vente hors ligne, reprise après veille ; comparer avant/après sur même dataset (ex. 500/2000 produits et 1000 ventes). N'annoncer aucune mesure non exécutée ; cibler diminution des blocages, ne pas ajouter d'animations/bibliothèques lourdes. Un seul émulateur à la fois.
- Bluetooth ESC/POS 58 mm et 80/88 mm, vraie caméra, biométrie système, mises en veille et vrai appareil : l'émulateur ne suffit pas. Signaler un test matériel bloqué avec cause.

## 4. Boucle d'exécution et preuves
Pour chaque anomalie, ouvrir une entrée dans docs/mobile/recette-android-20261212.md (créer à partir de la matrice). Identifiant, P0/P1/P2, scénario, attendu/obtenu, SHA, appareil/API, fixture, log nettoyé, capture avant/après, fix, test et état. Exécuter les parcours, pas seulement inspecter le code. Réparer une famille de bugs cohérente, ajouter test, relancer cible puis régression, commit atomique [skip ci]. Conserver les preuves localement ou stockage privé autorisé ; le dépôt est public. Après chaque bloc, communiquer les résultats réels. Continuer les lots indépendants pendant les blocages, sans redemander « go » pour chaque micro-correction.
- P0 : bloque toute livraison.
- P1 : fonctionnalité importante ou parcours client cassé ; bloque release si dans périmètre.
- P2 : cosmétique non bloquant ; documenter et reporter explicitement. Pas d'ajout de fonctionnalités pour retarder la sortie.

## 5. Gates de livraison — pas de compilation prématurée
GATE A : source stabilisée : dépendances installées, tous tests passent, tsc propre, pas de P0/P1 source connu, migrations et contrat API vérifiés. Utiliser d'abord le dev client natif déjà disponible pour tester les écrans ; Expo Go ne couvre pas les modules natifs. Si le binaire compatible n'existe pas, préparer une build de recette native seulement après GATE A, sur le poste Android autorisé de l'agent. Pas de CI ni de build sur les VPS.
GATE B : recette fonctionnelle Android avec captures réelles et logs nettoyés ; cas critiques de la matrice PASS. Synchronisation bout en bout sur serveur isolé et deux appareils/profils, vérification matérielle. Les défauts observés relancent la boucle de correction. Build de recette ne signifie pas release commerciale.
GATE C : release Android signée, package inchangé, versionCode strictement supérieur à la dernière distribution réellement vérifiée. Config signature locale protégée ; aucune clé ni mot de passe journalisés. ABI production ARMv7/ARM64 inchangée ; si AVD x86_64, employer un environnement compatible ou build de recette séparée, ne pas modifier silencieusement les ABI de production. Vérifier R8/shrink, bundle et plugins natifs. Sur le poste Windows de build, après vérification de la configuration native :
```powershell
cd android
.\gradlew.bat assembleRelease
Get-Item .\app\build\outputs\apk\release\app-release.apk
Get-FileHash .\app\build\outputs\apk\release\app-release.apk -Algorithm SHA256
```
Sur Linux, utiliser ./gradlew assembleRelease si environnement autorisé. Vérifier certificat avec apksigner verify --print-certs et comparer à une APK de référence autorisée ; vérifier package/version/versionCode avec outils SDK. Si distribution Play, préparer AAB uniquement si nécessaire et autorisé. Sur un appareil de recette comportant l'ancienne version avec données fictives, installer `adb -s SERIAL install -r <apk>` : ne jamais désinstaller pour résoudre une incompatibilité de signature. Vérifier ventes, PIN, images, outbox, migration, reprise, impression et démarrage release sans Metro. Tester aussi installation neuve sur appareil dédié. Générer SHA256, taille, timestamp, commit, changelog et rapport. Ne publier ni déployer backend, ni fusionner master, ni distribuer à des clients tant que Bah n'a pas validé les preuves et autorisé cette action.

## 6. Livrables et définition de fini
- Branche corrigée + commits identifiables, tous tests et type-check.
- Matrice complétée avec PASS/FAIL/BLOQUE/N/A justifié et preuve par cas ; aucun P0/P1 ouvert. Captures Android réelles et logs expurgés, pas de maquettes présentées comme captures.
- Rapport de comparaison source/installé et contrat Web, liste des corrections, mesures RAM/performance, tests de mise à jour et hors ligne.
- APK release signée (ou blocage exact si absence de clé, environnement, API ou matériel), SHA256, version, note d'installation et preuve install -r sans perte de données. Ne pas committer APK dans le dépôt public ; fournir via canal de remise autorisé.
- Aucun pourcentage inventé. Distinguer développé, testé Node, testé SQLite natif, testé sur émulateur, testé téléphone, compilé, signé, installé, distribué. Aujourd'hui tout le chantier se concentre sur cette livraison ; ne pas déclarer la version prête avant les gates.
