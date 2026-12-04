/**
 * Depot des ventes : consultation du journal, encaissement d'un reste a payer,
 * annulation.
 *
 * L'ENREGISTREMENT d'une vente n'est pas ici : il vit dans services/vente.ts,
 * parce qu'il touche aussi le stock et doit rester une seule transaction.
 */
import type { LigneVente, ModePaiement, StatutVente } from '../../domain/types';
import { dansTransaction, executer, genererIdLocal, lirePremier, lireTout, maintenant } from './base';
import { exigerEcriture } from '../../services/abonnement';
import { aLeDroit, obtenirUtilisateurParId, verifierAccesCaisse } from '../../services/auth';
import { marquerChangement } from '../../services/synchronisation';

export interface VenteResume {
  id: number;
  numero: string;
  dateVente: string;
  clientId: number | null;
  clientNom: string | null;
  total: number;
  montantPaye: number;
  modePaiement: ModePaiement;
  statut: StatutVente;
  beneficeTotal: number;
}

export interface FiltreVente {
  /** Bornes ISO. Le journal du jour passe la date du jour aux deux. */
  debut?: string;
  fin?: string;
  clientId?: number;
  utilisateurId?: number;
  statut?: StatutVente;
  modePaiement?: ModePaiement;
  recherche?: string;
  limite?: number;
  avant?: { dateVente: string; id: number };
}

export async function listerVentes(filtre: FiltreVente = {}): Promise<VenteResume[]> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filtre.debut) {
    conditions.push('v.date_vente >= ?');
    params.push(filtre.debut);
  }
  if (filtre.fin) {
    conditions.push('v.date_vente <= ?');
    params.push(filtre.fin);
  }
  if (filtre.clientId) {
    conditions.push('v.client_id = ?');
    params.push(filtre.clientId);
  }
  if (filtre.avant) {
    conditions.push('(v.date_vente < ? OR (v.date_vente = ? AND v.id < ?))');
    params.push(filtre.avant.dateVente, filtre.avant.dateVente, filtre.avant.id);
  }
  if (filtre.utilisateurId) {
    conditions.push('v.utilisateur_id = ?');
    params.push(filtre.utilisateurId);
  }
  if (filtre.statut) {
    conditions.push('v.statut = ?');
    params.push(filtre.statut);
  }
  if (filtre.modePaiement) {
    conditions.push('v.mode_paiement = ?');
    params.push(filtre.modePaiement);
  }
  if (filtre.recherche?.trim()) {
    conditions.push('(v.numero LIKE ? OR c.nom LIKE ?)');
    const motif = `%${filtre.recherche.trim()}%`;
    params.push(motif, motif);
  }

  const ou = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
  return lireTout<VenteResume>(
    `SELECT v.id, v.numero, v.date_vente AS dateVente, v.client_id AS clientId,
            c.nom AS clientNom, v.total, v.montant_paye AS montantPaye,
            v.mode_paiement AS modePaiement, v.statut,
            v.benefice_total AS beneficeTotal
     FROM vente v LEFT JOIN client c ON c.id = v.client_id${ou}
     ORDER BY v.date_vente DESC, v.id DESC LIMIT ?`,
    ...params,
    filtre.limite ?? 200,
  );
}

export async function obtenirVente(id: number): Promise<VenteResume | null> {
  return lirePremier<VenteResume>(
    `SELECT v.id, v.numero, v.date_vente AS dateVente, v.client_id AS clientId,
            c.nom AS clientNom, v.total, v.montant_paye AS montantPaye,
            v.mode_paiement AS modePaiement, v.statut,
            v.benefice_total AS beneficeTotal
     FROM vente v LEFT JOIN client c ON c.id = v.client_id
     WHERE v.id = ?`,
    id,
  );
}

export async function listerLignes(venteId: number): Promise<LigneVente[]> {
  return lireTout<LigneVente>(
    `SELECT produit_id AS produitId, libelle, unite, facteur, quantite,
            quantite_base AS quantiteBase, prix_unitaire AS prixUnitaire,
            cout_unitaire AS coutUnitaire, total,
            benefice_total AS beneficeTotal
     FROM ligne_vente WHERE vente_id = ? ORDER BY id`,
    venteId,
  );
}

export interface TotauxPeriode {
  nbVentes: number;
  chiffreAffaires: number;
  encaisse: number;
  benefice: number;
  /** Ventes a credit non soldees : ce que la boutique attend encore. */
  resteDu: number;
}

export async function totauxPeriode(debut: string, fin: string, utilisateurId?: number): Promise<TotauxPeriode> {
  const l = await lirePremier<{
    n: number;
    ca: number | null;
    paye: number | null;
    benef: number | null;
  }>(
    `SELECT COUNT(*) AS n, SUM(total) AS ca, SUM(montant_paye) AS paye,
            SUM(benefice_total) AS benef
     FROM vente
     WHERE date_vente >= ? AND date_vente <= ? AND statut <> 'annulee'
       ${utilisateurId ? 'AND utilisateur_id = ?' : ''}`,
    debut,
    fin,
    ...(utilisateurId ? [utilisateurId] : []),
  );

  const ca = Math.round(l?.ca ?? 0);
  const encaisse = Math.round(l?.paye ?? 0);
  return {
    nbVentes: l?.n ?? 0,
    chiffreAffaires: ca,
    encaisse,
    benefice: Math.round(l?.benef ?? 0),
    resteDu: Math.max(0, ca - encaisse),
  };
}

export interface ProduitVendu {
  produitId: number;
  libelle: string;
  quantite: number;
  total: number;
  benefice: number;
}

export async function meilleuresVentes(
  debut: string,
  fin: string,
  limite = 10,
  utilisateurId?: number,
): Promise<ProduitVendu[]> {
  return lireTout<ProduitVendu>(
    `SELECT lv.produit_id AS produitId, lv.libelle,
            SUM(lv.quantite) AS quantite, SUM(lv.total) AS total,
            SUM(lv.benefice_total) AS benefice
     FROM ligne_vente lv JOIN vente v ON v.id = lv.vente_id
     WHERE v.date_vente >= ? AND v.date_vente <= ? AND v.statut <> 'annulee'
       ${utilisateurId ? 'AND v.utilisateur_id = ?' : ''}
     GROUP BY lv.produit_id, lv.libelle
     ORDER BY total DESC LIMIT ?`,
    debut,
    fin,
    ...(utilisateurId ? [utilisateurId] : []),
    limite,
  );
}

export interface GroupeVentes {
  cle: string;
  nbVentes: number;
  chiffreAffaires: number;
  benefice: number;
}

export async function regrouperVentes(debut: string, fin: string, mensuel: boolean, utilisateurId?: number): Promise<GroupeVentes[]> {
  return lireTout<GroupeVentes>(
    `SELECT strftime(?, date_vente, 'localtime') AS cle, COUNT(*) AS nbVentes,
            COALESCE(SUM(total), 0) AS chiffreAffaires,
            COALESCE(SUM(benefice_total), 0) AS benefice
     FROM vente WHERE date_vente >= ? AND date_vente <= ? AND statut <> 'annulee'
       ${utilisateurId ? 'AND utilisateur_id = ?' : ''}
     GROUP BY cle ORDER BY cle`,
    mensuel ? '%Y-%m' : '%Y-%m-%d', debut, fin, ...(utilisateurId ? [utilisateurId] : []),
  );
}

/**
 * Encaisse tout ou partie du reste du sur une vente a credit.
 *
 * Le statut est recalcule a partir des montants, jamais passe en parametre :
 * c'est la seule facon qu'il ne mente pas sur ce qui a reellement ete paye.
 */
type VenteFinanciere = { id: number; id_local: string; numero: string; total: number; montant_paye: number; statut: string; utilisateur_id: number | null };

async function acteurFinancier(utilisateurId: number | null | undefined, annulation: boolean) {
  await exigerEcriture('ventes');
  if (!utilisateurId) throw new Error('Ouvrez votre session avant cette opération.');
  await verifierAccesCaisse(utilisateurId);
  const acteur = await obtenirUtilisateurParId(utilisateurId);
  if (!acteur?.actif || !aLeDroit(acteur.role, annulation ? 'annuler_vente' : 'vendre')) {
    throw new Error('Ce profil ne peut pas réaliser cette opération.');
  }
  return acteur;
}

async function lireVenteFinanciere(venteId: number): Promise<VenteFinanciere> {
  const v = await lirePremier<VenteFinanciere>(
    'SELECT id, id_local, numero, total, montant_paye, statut, utilisateur_id FROM vente WHERE id = ?', venteId,
  );
  if (!v) throw new Error('Vente introuvable.');
  if (v.statut === 'annulee') throw new Error('Cette vente est déjà annulée.');
  return v;
}

async function journaliser(v: VenteFinanciere, acteur: string, nature: 'REGLEMENT' | 'ANNULATION',
  montant: number, mode: string, motif: string): Promise<void> {
  const id = genererIdLocal();
  await executer(
    `INSERT INTO operation_vente (id_local, vente_id, acteur_id_local, nature, montant,
       mode_paiement, motif, montant_avant, statut_avant, date_operation)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, v.id, acteur, nature, montant, mode, motif, v.montant_paye, v.statut, maintenant(),
  );
  await marquerChangement('operation_vente', id);
}

export async function encaisser(venteId: number, montant: number,
  utilisateurId?: number | null, mode: 'especes' | 'mobile_money' = 'especes'): Promise<void> {
  if (!Number.isSafeInteger(montant) || montant <= 0) throw new Error('Le montant doit être un nombre entier positif de francs CFA.');
  if (mode !== 'especes' && mode !== 'mobile_money') throw new Error('Mode de paiement invalide.');
  const acteur = await acteurFinancier(utilisateurId, false);
  await dansTransaction(async () => {
    const v = await lireVenteFinanciere(venteId);
    if (acteur.role === 'vendeur' && v.utilisateur_id !== acteur.id) throw new Error('Cette vente appartient à un autre vendeur.');
    const paye = Math.round(v.montant_paye) + montant;
    if (paye > Math.round(v.total)) throw new Error('Le montant dépasse le reste dû.');
    const statut: StatutVente = paye === Math.round(v.total) ? 'payee' : 'partielle';
    await journaliser(v, acteur.idLocal, 'REGLEMENT', montant, mode, '');
    await executer('UPDATE vente SET montant_paye = ?, statut = ? WHERE id = ?', paye, statut, venteId);
  });
}

/** Le stock et l'annulation sont enregistrés avec le journal, dans une seule transaction. */
export async function annulerVente(venteId: number, motif = '', utilisateurId?: number | null): Promise<void> {
  const acteur = await acteurFinancier(utilisateurId, true);
  const raison = (motif || 'Annulation Android').slice(0, 250);
  await dansTransaction(async () => {
    const v = await lireVenteFinanciere(venteId);
    const lignes = await lireTout<{
      produit_id: number; variante_id: number | null; quantite: number; unite: string; quantite_base: number;
    }>('SELECT produit_id, variante_id, quantite, unite, quantite_base FROM ligne_vente WHERE vente_id = ?', venteId);
    const date = maintenant();
    for (const l of lignes) {
      const p = await lirePremier<{ quantite_base: number; gestion_stock: number }>(
        'SELECT quantite_base, gestion_stock FROM produit WHERE id = ?', l.produit_id,
      );
      if (!p) throw new Error('Produit de la vente introuvable.');
      if (!p.gestion_stock) continue;
      let avant = p.quantite_base;
      if (l.variante_id !== null) {
        const variante = await lirePremier<{ stock_actuel: number }>(
          'SELECT stock_actuel FROM variante_produit WHERE id = ? AND produit_id = ?', l.variante_id, l.produit_id,
        );
        if (!variante) throw new Error('Variante de la vente introuvable.');
        avant = variante.stock_actuel;
        await executer('UPDATE variante_produit SET stock_actuel = ?, date_modification = ? WHERE id = ?',
          avant + l.quantite_base, date, l.variante_id);
      }
      await executer('UPDATE produit SET quantite_base = ?, date_modification = ? WHERE id = ?',
        p.quantite_base + l.quantite_base, date, l.produit_id);
      await executer(
        `INSERT INTO mouvement_stock (id_local, produit_id, variante_id, nature, source_operation,
          quantite, unite, quantite_base, stock_avant, stock_apres, reference, motif, date_mouvement)
         VALUES (?, ?, ?, 'ENTREE', 'ANNULATION_VENTE', ?, ?, ?, ?, ?, ?, ?, ?)`,
        genererIdLocal(), l.produit_id, l.variante_id, l.quantite, l.unite, l.quantite_base,
        avant, avant + l.quantite_base, v.numero, raison, date,
      );
    }
    await journaliser(v, acteur.idLocal, 'ANNULATION', 0, '', raison);
    await executer("UPDATE vente SET statut = 'annulee' WHERE id = ?", venteId);
  });
}
