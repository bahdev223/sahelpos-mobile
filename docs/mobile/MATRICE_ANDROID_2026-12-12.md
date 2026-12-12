# Matrice de recette Android — 12 décembre 2026

Tous les cas démarrent À FAIRE. Cette matrice n'est pas un résultat de test. Reporter SHA, appareil/OS/ABI, fixture, commande exacte, résultat, preuve privée nettoyée, défaut et correctif dans `recette-android-20261212.md`. PASS / FAIL / BLOQUE / N/A justifié. P0 et P1 applicables doivent être PASS avant livraison. Les preuves matériel ne peuvent pas être remplacées par Expo Go ou une maquette.

| ID | Priorité | Domaine | Scénario | Attendu | État | Preuve |
|---|---|---|---|---|---|---|
| A01 | P0 | Installation / version | Source, APK de référence, package, signature, ABI et versionCode | Identité inchangée, version supérieure seulement à la livraison | À FAIRE | — |
| A02 | P0 | Migrations | Installation neuve et mise à jour sur copie ancienne avec données et outbox | Aucune perte ; migration répétée sans erreur | À FAIRE | — |
| A03 | P0 | Accounts | Google, voie historique, création boutique, retour navigateur, annulation | Enrôlement correct, droit signé lié au Membre | À FAIRE | — |
| A04 | P0 | QR | Invitation valide, expirée, rejouée, mauvaise boutique, QR de connexion | Aucun droit arbitraire ; navigation contrôlée | À FAIRE | — |
| A05 | P0 | PIN / biométrie | PIN initial, redémarrage, erreur, biométrie annulée | Hash, prompt Android réel, secours PIN | À FAIRE | — |
| A06 | P0 | Rôles / licence | Vendeur, gérant, droit révoqué/expiré, changement profil | Aucun accès croisé ; droits préservés | À FAIRE | — |
| A07 | P0 | Caisse hors ligne | Vente espèces + monnaie, prix, unité, quantité invalide | Stock, caisse et facture cohérents ; pas de réseau nécessaire | À FAIRE | — |
| A08 | P0 | Crédit / règlements | Client, acompte, paiement partiel, trop-perçu, annulation | Solde exact, restitution stock, journal cohérent | À FAIRE | — |
| A09 | P0 | Stock | Lots, variantes, conversions, stock insuffisant, transaction interrompue | SKU et lots exacts ; rollback | À FAIRE | — |
| A10 | P0 | Sync ACK | Perte ACK, réponse incomplète, crash, retry, écriture pendant push | Pas de doublon ni suppression non confirmée | À FAIRE | — |
| A11 | P0 | Sync pull | Pagination 500+, dépendances, curseur, snapshot vs delta | Aucune donnée sautée ; stock convergent | À FAIRE | — |
| A12 | P0 | Deux appareils | A et B même boutique, offline simultané, autre boutique | Convergence ou conflit explicite ; aucune fuite | À FAIRE | — |
| A13 | P0 | Reprise et sauvegarde | App tuée pendant transaction/sync, sauvegarde/restauration test | Base intacte, outbox récupérable | À FAIRE | — |
| A14 | P0 | Compatibilité API | Contrat réel de recette Web avec operations_vente, ACK, snapshot | Compatibilité démontrée sans purge ni déploiement sauvage | À FAIRE | — |
| B01 | P1 | Navigation | Toutes routes autorisées, retour Android, clavier, scroll | Pas de crash ni écran bloqué | À FAIRE | — |
| B02 | P1 | Habillement | Modèles, tailles/couleurs, matrice, commandes, échanges, inventaire | Stock par variante et parcours actifs corrects | À FAIRE | — |
| B03 | P1 | Vrac | Kg, sacs, poids fractionnaires, tarifs et achats | Conversions et montants exacts | À FAIRE | — |
| B04 | P1 | Électricité / quincaillerie | Références, dimensions, unités, prix | Caractéristiques et recherche correctes | À FAIRE | — |
| B05 | P1 | Autres profils | 7 autres secteurs, modes/capabilities supportés | Interfaces adaptées ; N/A explicites | À FAIRE | — |
| B06 | P1 | Achats / stock | Fournisseurs, réception, crédit, lots, seuils, inventaire | Écritures et alertes cohérentes | À FAIRE | — |
| B07 | P1 | Clients / photos | Création, détail, historique, photo durable, synchronisation | Photo conservée après reprise | À FAIRE | — |
| B08 | P1 | Produits / import | Création, catégorie plate, scan, image, modification, import | Pas de doublon silencieux ou données perdues | À FAIRE | — |
| B09 | P1 | Reçus / PDF | Ticket, réimpression, partage PDF | Contenu et montants cohérents | À FAIRE | — |
| B10 | P1 | Matériel réel | Bluetooth 58/80 mm, refus permission, imprimante éteinte, caméra | Vente non bloquée ; preuve imprimante/caméra réelle | À FAIRE | — |
| B11 | P1 | Notifications | Stock faible, péremption, autorisation/refus | Alertes locales fiables | À FAIRE | — |
| B12 | P1 | Performance | Petit écran, 500/2000 références, démarrage, mémoire, vente, veille | Mesures comparables ; aucun ANR | À FAIRE | — |
| B13 | P1 | UI et erreurs | Captures avant/après, petits écrans, états vides/chargement/erreurs | Aucune erreur brute ni action inaccessible | À FAIRE | — |
| C01 | P0 | Build release | Gate A/B, Gradle, R8, ABI, APK, SHA256, certificat | BUILD SUCCESSFUL et APK vérifiée | À FAIRE | — |
| C02 | P0 | Installation mise à jour | adb install -r sur ancienne version de test | Signature compatible ; données et licence préservées | À FAIRE | — |
| C03 | P0 | APK autonome | Sans Metro, démarrage hors ligne, vraie vente et sync reprise | Recette release réussie | À FAIRE | — |
| C04 | P1 | Remise | Changelog, captures, logs, rapport, version, hash, limites | Remise à Bah ; pas de diffusion non autorisée | À FAIRE | — |
