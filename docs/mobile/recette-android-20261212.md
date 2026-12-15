# Recette Android du 12 decembre 2026

Mise a jour : une [APK de recette a ete compilee le 15 decembre](build-android-20261215.md)
sur demande explicite de Bah. Les resultats ci-dessous decrivent le lot du 12 ;
les gates fonctionnels et le statut non livrable commercialement restent ouverts.

## Etat de livraison

NON LIVRABLE. Gate A incomplet (conflits outbox et contrat de recette), Gate B
bloque (aucun appareil accessible), Gate C non execute. Les tests Node ci-dessous
ne sont pas une recette Android. Aucun build natif, publication, fusion master,
GitHub Actions ou test de production n'a ete lance.

Branche : `release/android-stabilisation-20261212`.
Point de depart : `c01bee0ebfb91027091731537ff35ee6558d52bd`.
`git merge-base --is-ancestor origin/fix/sync-integrity-20261204 HEAD` : code 0.
Les corrections du 4 decembre sont donc conservees.

Commits de ce lot :

- `4aff127` : dependances du pull, appartenance des variantes et regressions sync.
- `89d4409` : point de reprise SQLite atomique et regressions de migration.

## Environnement et commandes executees

Windows 11 Professionnel, RAM totale environ 16 Gio, RAM libre environ 3,8 Gio
au diagnostic ; environ 10 Gio libres sur C: au dernier controle.
Node 24.16.0, OpenJDK Temurin 17.0.19, SDK `C:\Android`, build-tools 37.0.0.
Documentation Expo SDK 57 consultee : https://docs.expo.dev/versions/v57.0.0/.
Dependances installees depuis le lockfile, sans modification de versions declarees.

| Commande | Resultat reel |
| --- | --- |
| `npm ci --legacy-peer-deps --no-audit --no-fund` | Code 0, 608 paquets ; corrige la dependance locale manquante expo-web-browser |
| `npm ls --depth=0` | Code 0, aucune dependance directe manquante |
| `node --test tests/*.test.cjs` avant corrections | 112 PASS, 0 FAIL |
| `node --test tests/*.test.cjs` apres corrections | 140 PASS, 0 FAIL, 0 ignore ; 14,37 s |
| `node node_modules/typescript/bin/tsc --noEmit` | Code 0, aucun diagnostic |
| `npm run test:branding` | 3 PASS, 0 FAIL |
| `git diff --check` | Code 0 ; avertissements LF/CRLF seulement |
| `adb devices -l` | Aucun appareil |
| `C:\Android\emulator\emulator.exe -list-avds` | Pixel_6_API_34 existe localement ; non demarre, conformement a la mission |

Les trois machines Desktop Commander recensees sont hors ligne lors du controle.
Aucun outil Android distant actif n'a ete trouve dans les outils exposes.
Pas d'emulateur supplementaire sur le PC ni de compilation sur un VPS.

## Anomalies reproduites et corrigees

Fixture : donnees fictives en SQLite memoire (`node:sqlite`), migrations reelles,
requetes SQL reelles, transport HTTP et bridge Expo simules. Aucun appareil/API
Android pour ces preuves. Aucune base commerciale utilisee.

| ID | Priorite | Reproduction avant fix | Correction et preuve apres fix |
| --- | --- | --- | --- |
| SYNC-01 | P0 | Vente avec client ou vendeur reference mais absent : relation devenue NULL, curseur avance ; deux tests rouges | Refus de la page, rollback et curseur conserve ; deux tests verts |
| SYNC-02 | P0 | Achat sans fournisseur reference ou commande sans client reference : relation perdue ; deux tests rouges | Refus explicite et conservation de la page ; deux tests verts |
| SYNC-03 | P0 | Vente liee a une variante d'un autre produit : acceptee ; test rouge | Recherche par id_local ET produit_id ; rollback conserve les anciennes lignes ; test vert |
| DB-01 | P1 | Interruption migration 16 apres depart schema 7 : user_version reste 7 malgre migrations 8-15 deja commitees ; test rouge | user_version ecrit dans chaque transaction ; reste 15, migration 16 annulee, reprise sans perte ; test vert |

Regressions supplementaires executees : 501 clients en deux pages, rollback d'une
page apres insertion d'un client, ACK incomplet puis retry, reprise SENDING apres
crash, ACK perdu et ecriture modifiee pendant push. Les tests existants de vente,
reglements, annulation, stock et identite restent verts.

Migration : bases de test de chaque version 0 a 17, reouverture repetee,
conservation du PIN fictif, utilisateurs, photo produit, stock, vente, lignes et
outbox quand presente ; `PRAGMA integrity_check` et `foreign_key_check` verifies.
Test d'interruption et reprise compris : 19 PASS. Cela ne prouve pas le
comportement du bridge SQLite Android sous fermeture forcee ou pression memoire.

## Contrat Web et artefact de reference local

Lecture seule de la branche serveur `fix/sync-server-integrity-20261204`, SHA
`c26d5daaf5c701ebfca23079a41e658ba7dbfd41` : `operations_vente`, ACK explicites,
`has_more` et `stock_snapshot_authoritative` sont presents dans la source.
Cela ne prouve ni deploiement ni comportement du serveur reel. Le depot Web local
contient du travail non commite, laisse intact ; seul un fetch a ajoute la ref distante.
Aucun serveur de recette isole et aucun compte/appareil de test n'est configure
dans cette session pour une preuve bout en bout a deux appareils.

APK deja present localement, pas une nouvelle livraison :

- Chemin : `android/app/build/outputs/apk/release/app-release.apk`.
- Horodatage fichier : 3 octobre 2026, taille 62 219 444 octets.
- `aapt dump badging` : package `tech.saheltech.sahelpos`, 1.2.4/versionCode 8,
  min SDK 24, target SDK 36, ARMv7 et ARM64.
- `apksigner verify --print-certs` : code 0, certificat SahelPOS/SahelTech.
- Certificat SHA256 : `e72cde0127b7db6b3a37a278b92782ea2bc7d5f785cec4c5f5dda6d568ebd40e`.
- APK SHA256 : `9b7f90857eab5fbd76ad0520eed6fbcb0803752087d07f6f72e6516924ffe60a`.
- Source : 1.3.0/versionCode 9. La derniere distribution effective est inconnue ;
  aucune incrementation arbitraire. Configuration de signature locale presente,
  contenu et secrets non affiches. Aucun APK ajoute au depot.

## Risques encore ouverts

- P0 SYNC-04 : la garde globale d'appliquerPull differe toute page metier tant
  qu'une outbox reste non confirmee. Le serveur de reference renvoie boutique a
  chaque page : une ecriture durablement interdite par les droits peut donc
  empecher la reception indefiniment. Les tests prouvent la conservation, pas la
  convergence. Il reste a isoler les conflits et verifier les dependances avec le
  serveur de recette, sans purger les ecritures ni ecraser leurs stocks.
- Contrat de l'API effectivement servie et compatibilite ancienne API non valides.
- Atomicite/reprise du bridge Android, ecritures concurrentes natives et traitement
  des erreurs NativeDatabase restent a exercer sur appareil ; le driver Node ne
  permet pas de conclure sur ces risques.
- Le binaire local est ancien ; la configuration native generee et le certificat
  de la derniere APK distribuee doivent etre rapproches avant un build.

## Matrice de recette : 31 cas qualifies, recette native non executee

Un statut BLOQUE peut contenir des sous-controles Node reussis. Il ne signifie
jamais PASS Android. Aucun cas N/A sans verification des capabilities effectives.

| ID | Etat | Preuve disponible ou condition manquante |
| --- | --- | --- |
| A01 | BLOQUE | Source et ancien APK inspectes ; derniere distribution et appareil absents |
| A02 | BLOQUE | 19 tests migrations Node PASS ; installation/mise a jour Android manquantes |
| A03 | BLOQUE | Tests Accounts Node PASS ; navigateur Android et compte de recette requis |
| A04 | BLOQUE | Tests QR Node PASS ; scan, liens froid/chaud et serveur reel requis |
| A05 | BLOQUE | Tests PIN Node PASS ; vrai prompt biometrie et redemarrage requis |
| A06 | BLOQUE | Tests roles/licences Node PASS ; revocation serveur et droits offline a exercer |
| A07 | BLOQUE | Tests ventes Node PASS ; encaissement reel hors ligne sur appareil requis |
| A08 | BLOQUE | Tests credit/reglements/annulation Node PASS ; parcours Android requis |
| A09 | BLOQUE | Tests stock/variantes Node PASS ; lots et concurrence native a verifier |
| A10 | BLOQUE | ACK incomplet/perdu, SENDING et single-flight Node PASS ; crash Android requis |
| A11 | FAIL | Pagination 501 et rollback Node PASS ; SYNC-04 encore ouvert |
| A12 | BLOQUE | Deux appareils, boutique de test et serveur isole absents |
| A13 | BLOQUE | Rollback Node PASS ; kill natif et restauration sauvegarde non testes |
| A14 | BLOQUE | Source serveur inspectee ; contrat reel de recette non demontre |
| B01 | BLOQUE | Aucun appareil accessible pour navigation et retour Android |
| B02 | BLOQUE | Tests profil habillement PASS ; parcours natif et captures absents |
| B03 | BLOQUE | Tests profil vrac PASS ; parcours natif et mesures absents |
| B04 | BLOQUE | Tests electricite/quincaillerie PASS ; parcours natif absent |
| B05 | BLOQUE | 11 secteurs reconnus dans tests ; parcours des 7 autres secteurs non testes |
| B06 | BLOQUE | Reception, fournisseurs et inventaires Android a exercer |
| B07 | BLOQUE | Test repository photo PASS ; persistance native et sync photo a tester |
| B08 | BLOQUE | Tests ecritures commerce PASS ; import, scan et image natifs a tester |
| B09 | BLOQUE | Reimpression et partage PDF natifs non executes |
| B10 | BLOQUE | Imprimantes, camera et appareil absents |
| B11 | BLOQUE | Autorisations et notifications locales Android non testees |
| B12 | BLOQUE | Aucun PSS, demarrage, catalogue volumineux ou ANR mesure sur Android |
| B13 | BLOQUE | Aucune capture Android, clavier ou petit ecran inspecte |
| C01 | BLOQUE | Gates A/B non acquis ; aucun build release execute |
| C02 | BLOQUE | Appareil de recette avec ancienne version et donnees fictives absent |
| C03 | BLOQUE | Nouvelle APK non compilee ; autonomie sans Metro non verifiee |
| C04 | BLOQUE | Rapport source disponible ; remise commerciale attend Gates A/B/C |

## Reprise

Traiter SYNC-04 avec fixtures de conflits et contrat serveur isole. Fournir un
appareil Android de recette accessible a ADB, puis deux environnements de test
pour la convergence et l'isolation. Reutiliser l'environnement Android distant
habituel lorsqu'il est disponible ; ne pas lancer l'AVD local sans changement de
consigne. Executer les cas de la matrice avec captures/logs expurges, puis seulement
compiler, verifier la signature et tester install -r avec donnees fictives.
