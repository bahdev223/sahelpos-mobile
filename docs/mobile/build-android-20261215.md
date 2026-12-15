# APK de recette Android - 15 decembre 2026

Compilation demandee explicitement par Bah pour reprendre les essais sur telephone.
Cette build ne leve pas les gates fonctionnels ouverts dans la
[recette du 12 decembre](recette-android-20261212.md).

## Provenance

- Branche : `release/android-stabilisation-20261212`.
- Revision compilee : `0b491345c0f2b384ed97aef1dce42c5ed80a2d91`.
- Source metier inchangee pendant la compilation.
- 140 tests Node PASS, 0 FAIL ; TypeScript sans diagnostic, code 0.
- Generation Android : `npx --no-install expo prebuild --platform android --no-install`.
  Expo a regenere le dossier natif ignore par Git. Version native alignee sur
  app.json ; plugin de signature et module ESC/POS reappliques.
- Commande depuis android :
  `gradlew.bat assembleRelease --no-daemon --max-workers=1 --no-parallel --console=plain`.
- Resultat : code 0, `BUILD SUCCESSFUL in 45m 23s`, 833 taches executees.
- Journal local ignore : `build-recette-20261215.log`.
- Aucun CI, VPS, deploiement ou changement de production.

## Artefact verifie

- Fichier de remise local : `dist/SahelPOS-1.3.0-v9-recette.apk`.
- Sortie Gradle : `android/app/build/outputs/apk/release/app-release.apk`.
- Version : 1.3.0 ; versionCode : 9 ; package : `tech.saheltech.sahelpos`.
- Taille : 62 777 711 octets.
- Horodatage de sortie observe : 15 decembre 2026, 12:58:52 UTC.
- SDK minimum 24, cible 36 ; ABI armeabi-v7a et arm64-v8a.
- SHA256 : `164c64e901ab704a371d7a787b92727ec6c4246f8ace4163eac5075dda5e010a`.
- `apksigner verify --print-certs` : code 0, certificat SahelPOS/SahelTech.
- SHA256 certificat : `e72cde0127b7db6b3a37a278b92782ea2bc7d5f785cec4c5f5dda6d568ebd40e`.
  Identique au certificat de l'APK locale 1.2.4/versionCode 8 inspectee precedemment.
- Bundle JavaScript embarque : `assets/index.android.bundle`, 3 818 644 octets.
  Metro a assemble 1 593 modules et 32 ressources pendant le build.
- Verification `aapt dump badging` et manifeste compile : version/package/ABI
  conformes ; aucun attribut debuggable actif observe.
- R8 et reduction des ressources actifs ; avertissements de deprecation non bloquants.
- Aucun APK ou secret ajoute au depot Git.

## Reste a tester

ADB ne detecte toujours aucun appareil. Aucune installation, mise a jour,
capture Android ou execution hors ligne native n'a ete realisee dans ce lot.
Le certificat identique ne remplace pas un test de mise a jour avec donnees.
Ne pas desinstaller l'application pour une erreur de signature ou de version.

SYNC-04 (pull differe avec outbox durablement bloquee), la convergence sur deux
appareils et les autres cas de la matrice restent ouverts. APK de recette,
pas une version validee pour distribution commerciale.
