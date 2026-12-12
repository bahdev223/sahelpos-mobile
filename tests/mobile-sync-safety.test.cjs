const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { DatabaseSync } = require('node:sqlite');

function chargerSynchronisation(options = {}) {
  const chemin = resolve(__dirname, '../src/services/synchronisation.ts');
  const parametres = new Map([
    ['sync.boutique', 'boutique-A'],
    ['sync.bootstrap_effectue', '1'],
    ['sync.protocole', '2'],
  ]);
  const mutations = [];
  const base = {
    lirePremier: async (sql, ...args) => {
      const cle = args[0];
      if (sql.includes('FROM parametre')) return { valeur: parametres.get(cle) ?? null };
      if (sql.includes('FROM sync_outbox')) return { n: 2 };
      if (sql.includes('FROM vente WHERE id_local')) return null;
      if (sql.includes('FROM produit WHERE id_local')) return options.produit ?? null;
      if (sql.includes('FROM mouvement_stock WHERE id_local')) return null;
      if (sql.includes('FROM mouvement_stock')) return options.mouvementDoublon?.(sql, args) ?? null;
      throw new Error(`Lecture inattendue: ${sql}`);
    },
    executer: async (sql, ...args) => {
      mutations.push({ sql, args });
      if (sql.includes('INSERT INTO parametre')) parametres.set(args[0], args[1]);
    },
    dansTransaction: async (operation) => operation(),
    lireTout: async () => [],
    maintenant: () => '2026-09-30T12:00:00Z',
    ...options.base,
  };
  const imports = {
    '../db/repositories/base': base,
    'expo-file-system': { File: class {}, Paths: {} },
    'expo-file-system/legacy': {},
    './notifications/journal': { deposer: async () => {} },
    './abonnement': {
      jetonAppareil: async () => options.jeton ?? null,
      rafraichir: async () => options.abonnement ?? {
        peutEcrire: true,
        message: '',
        droit: { peutEcrire: true, commerce: { ecritures_autorisees: ['utilisateurs','produits','clients','fournisseurs','achats','boutique','ventes','mouvements'] } },
      },
      ecritureMobileAutorisee: (etat, type) =>
        Boolean(etat?.droit?.peutEcrire && etat?.droit?.commerce?.ecritures_autorisees?.includes(type)),
    },
  };
  const moduleCharge = new Module(chemin, module);
  moduleCharge.paths = Module._nodeModulePaths(resolve(__dirname, '..'));
  moduleCharge.require = (nom) => nom in imports ? imports[nom] : require(nom);
  moduleCharge._compile(ts.transpileModule(readFileSync(chemin, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, chemin);
  return { bootstrapInitial: moduleCharge.exports.bootstrapInitial, synchroniser: moduleCharge.exports.synchroniser, marquerChangement: moduleCharge.exports.marquerChangement, parametres, mutations };
}

test('a linked phone never clears local data to switch to another shop', async () => {
  const { bootstrapInitial, parametres, mutations } = chargerSynchronisation();
  await assert.rejects(() => bootstrapInitial('boutique-B'), /boutique|espace/i);
  assert.equal(parametres.get('sync.boutique'), 'boutique-A');
  assert.equal(parametres.get('sync.cursor'), undefined);
  assert.equal(mutations.some(({ sql }) => /DELETE FROM (sync_outbox|vente|utilisateur)/i.test(sql)), false);
});

test('a changed commerce profile keeps blocked writes pending while allowing pull', async () => {
  const { synchroniser, mutations } = chargerSynchronisation({
    jeton: 'test-token',
    abonnement: {
      peutEcrire: true,
      message: 'Profil partiel.',
      droit: { peutEcrire: true, commerce: { ecritures_autorisees: ['clients'] } },
    },
    base: { lireTout: async () => [{ type_objet: 'vente', id_local: 'v1', statut: 'PENDING' }] },
  });
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return { ok: true, json: async () => ({ cursor: 'cursor-1' }) };
  };
  try {
    const resultat = await synchroniser();
    assert.equal(resultat.pousses, 0);
    assert.ok(calls >= 1);
    assert.equal(mutations.some(({ sql }) => /DELETE FROM sync_outbox/.test(sql)), false);
    assert.equal(mutations.some(({ sql }) => /SET statut = 'SENDING'/.test(sql)), false);
  } finally { global.fetch = originalFetch; }
});

test('SQLite keeps every movement and reconciles the legacy outgoing quantity sign', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE parametre (cle TEXT PRIMARY KEY, valeur TEXT, date_modification TEXT);
    CREATE TABLE sync_outbox (id INTEGER PRIMARY KEY, type_objet TEXT, id_local TEXT,
      statut TEXT, date_creation TEXT, derniere_erreur TEXT, tentatives INTEGER);
    CREATE TABLE produit (
      id INTEGER PRIMARY KEY,
      id_local TEXT UNIQUE,
      quantite_base REAL NOT NULL DEFAULT 0,
      date_modification TEXT
    );
    CREATE TABLE variante_produit (id INTEGER PRIMARY KEY, id_local TEXT UNIQUE, produit_id INTEGER, actif INTEGER, stock_actuel REAL);
    CREATE TABLE mouvement_stock (id INTEGER PRIMARY KEY, id_local TEXT UNIQUE, produit_id INTEGER,
      variante_id INTEGER, nature TEXT, source_operation TEXT, quantite REAL, unite TEXT, quantite_base REAL,
      stock_avant REAL, stock_apres REAL, prix_unitaire REAL, reference TEXT, motif TEXT,
      utilisateur TEXT, date_mouvement TEXT);
    INSERT INTO produit (id, id_local, quantite_base) VALUES
      (1, 'p1', 10), (2, 'p2', 5);
    INSERT INTO mouvement_stock (id_local, produit_id, nature, source_operation,
      quantite_base, stock_avant, stock_apres, reference)
      VALUES ('local-1', 1, 'SORTIE', 'VENTE', 2, 10, 8, 'V-1');
  `);
  const { synchroniser } = chargerSynchronisation({
    jeton: 'test-token',
    base: {
      lirePremier: async (sql, ...args) => db.prepare(sql).get(...args),
      lireTout: async (sql, ...args) => db.prepare(sql).all(...args),
      executer: async (sql, ...args) => db.prepare(sql).run(...args),
      dansTransaction: async (operation) => {
        db.exec('BEGIN');
        try { const resultat = await operation(); db.exec('COMMIT'); return resultat; }
        catch (erreur) { db.exec('ROLLBACK'); throw erreur; }
      },
    },
  });
  const mouvement = (id, produit, avant, apres) => ({
    id_local: id, produit_id_local: produit, nature: 'SORTIE', source: 'VENTE',
    quantite: avant - apres, quantite_base: apres - avant,
    stock_avant: avant, stock_apres: apres, reference: 'V-1',
    date_mouvement: '2026-09-30T12:00:00Z',
  });
  const precedent = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({
    cursor: 'cursor-1', mouvements: [
      mouvement('web-1', 'p1', 10, 8),
      mouvement('web-2', 'p2', 5, 4),
      mouvement('web-3', 'p1', 8, 7),
    ],
  }) });
  try {
    await synchroniser();
    await synchroniser();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM mouvement_stock').get().n, 3);
  } finally {
    global.fetch = precedent;
    db.close();
  }
});

test('a sale with a missing product cannot advance the pull cursor', async () => {
  const { synchroniser, parametres, mutations } = chargerSynchronisation({ jeton: 'test-token' });
  const precedent = global.fetch;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      cursor: 'cursor-1',
      ventes: [{
        id_local: 'vente-1', numero: 'V-1', date_vente: '2026-09-30T12:00:00Z',
        total: 100, montant_paye: 100, mode_paiement: 'ESPECES', statut: 'PAYEE', benefice_total: 20,
        lignes: [{ produit_id_local: 'produit-absent', libelle: 'Article', unite: 'Unite', facteur: 1,
          quantite: 1, quantite_base: 1, prix_unitaire: 100, cout_unitaire: 80, total: 100, benefice_total: 20 }],
      }],
    }),
  });
  try {
    await assert.rejects(() => synchroniser(), /produit-absent/);
    assert.equal(parametres.get('sync.cursor'), undefined);
    assert.equal(mutations.some(({ sql }) => sql.includes('INSERT INTO vente')), false);
  } finally {
    global.fetch = precedent;
  }
});

test('a second product movement sharing a sale reference is not discarded', async () => {
  const { synchroniser, mutations } = chargerSynchronisation({
    jeton: 'test-token',
    produit: { id: 2 },
    mouvementDoublon: (_sql, args) => args.includes(2) ? null : { id: 1 },
  });
  const precedent = global.fetch;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      cursor: 'cursor-1',
      mouvements: [{
        id_local: 'mouvement-2', produit_id_local: 'produit-2', nature: 'SORTIE',
        source: 'VENTE', quantite: 1, quantite_base: 1, stock_avant: 5, stock_apres: 4,
        reference: 'V-1', date_mouvement: '2026-09-30T12:00:00Z',
      }],
    }),
  });
  try {
    await synchroniser();
    assert.equal(mutations.filter(({ sql }) => sql.includes('INSERT INTO mouvement_stock')).length, 1);
  } finally {
    global.fetch = precedent;
  }
});

test('membership changes and licence-refresh role promotion pull hidden history again while retaining the outbox', async () => {
  const abonnement = { peutEcrire: true, droit: { boutique: 'boutique-A', membre: { id_local: 'member-a', role: 'vendeur' }, commerce: { ecritures_autorisees: [] } } };
  const { synchroniser, parametres, mutations } = chargerSynchronisation({ jeton: 'device', abonnement });
  parametres.set('sync.protocole', '6');
  parametres.set('sync.cursor', 'legacy-cursor');
  const previous = global.fetch, paths = [];
  global.fetch = async (url) => {
    paths.push(new URL(url).searchParams.get('cursor'));
    return { ok: true, json: async () => ({ cursor: 'new-cursor' }) };
  };
  try {
    await synchroniser(); // A formerly unscoped phone must fully fetch this seller's scope.
    await synchroniser(); // Same member/role remains incremental.
    abonnement.droit.membre.role = 'gerant';
    await synchroniser(); // Unchanged old costs and purchases were invisible to the seller.
    abonnement.droit.membre.id_local = 'member-b';
    await synchroniser(); // A different member has a different visible sales history.
    assert.deepEqual(paths, [null, 'new-cursor', null, null]);
    assert.equal(mutations.some(({ sql }) => /DELETE FROM (sync_outbox|vente|utilisateur|produit)/i.test(sql)), false);
  } finally { global.fetch = previous; }
});


test('concurrent sync requests share one network cycle', async () => {
  const { synchroniser } = chargerSynchronisation({ jeton: 'device' });
  const precedent = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return { ok: true, json: async () => ({ cursor: 'cursor-1' }) };
  };
  try {
    const a = synchroniser(), b = synchroniser();
    assert.equal(a, b);
    await Promise.all([a, b]);
    assert.equal(calls, 1);
  } finally { global.fetch = precedent; }
});

test('a missing variant parent cannot silently advance the cursor', async () => {
  const { synchroniser, parametres } = chargerSynchronisation({ jeton: 'device' });
  const precedent = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({
    cursor: 'cursor-1', variantes: [{ id_local: 'v1', produit_id_local: 'absent' }],
  }) });
  try {
    await assert.rejects(() => synchroniser(), /absent/);
    assert.equal(parametres.get('sync.cursor'), undefined);
  } finally { global.fetch = precedent; }
});

test('an unconfirmed local sale defers a business pull without changing its cursor', async () => {
  const { synchroniser, mutations, parametres } = chargerSynchronisation({
    jeton: 'device',
    abonnement: { droit: { peutEcrire: true, commerce: { ecritures_autorisees: ['clients'] } } },
    base: { lireTout: async () => [{ type_objet: 'vente', id_local: 'v1', statut: 'PENDING' }] },
  });
  const precedent = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({
    cursor: 'cursor-1', produits: [{ id_local: 'p1', quantite_base: 100 }],
  }) });
  try {
    await assert.rejects(() => synchroniser(), /différée/);
    assert.equal(parametres.get('sync.cursor'), undefined);
    assert.equal(mutations.some(({ sql }) => sql.includes('INSERT INTO produit')), false);
    assert.equal(mutations.some(({ sql }) => /DELETE FROM sync_outbox/.test(sql)), false);
  } finally { global.fetch = precedent; }
});

test('an ACK for an older snapshot cannot delete a new pending write', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE parametre (cle TEXT PRIMARY KEY, valeur TEXT, date_modification TEXT);
    CREATE TABLE sync_outbox (id INTEGER PRIMARY KEY, type_objet TEXT, id_local TEXT,
      statut TEXT, date_creation TEXT, derniere_erreur TEXT, tentatives INTEGER);
    INSERT INTO sync_outbox VALUES (1, 'boutique', 'configuration', 'PENDING', '2026-09-30', NULL, 0);
  `);
  // The boutique payload uses parameter reads; the real SQLite outbox tests
  // the conditional DELETE, while the network is controlled.
  const { synchroniser } = chargerSynchronisation({
    jeton: 'device',
    base: {
      lirePremier: async (sql, ...args) => db.prepare(sql).get(...args),
      lireTout: async (sql, ...args) => db.prepare(sql).all(...args),
      executer: async (sql, ...args) => db.prepare(sql).run(...args),
      dansTransaction: async (operation) => {
        db.exec('BEGIN');
        try { const result = await operation(); db.exec('COMMIT'); return result; }
        catch (error) { db.exec('ROLLBACK'); throw error; }
      },
    },
  });
  const precedent = global.fetch;
  global.fetch = async (url, options) => {
    if (options.method === 'POST') {
      db.exec("UPDATE sync_outbox SET statut = 'PENDING' WHERE id = 1");
      return { ok: true, json: async () => ({ appliques: [{ type: 'boutique', id_local: 'configuration' }] }) };
    }
    return { ok: true, json: async () => ({ cursor: 'cursor-1' }) };
  };
  try {
    await synchroniser();
    assert.equal(db.prepare('SELECT statut FROM sync_outbox WHERE id = 1').get().statut, 'PENDING');
    assert.equal(db.prepare("SELECT valeur FROM parametre WHERE cle = 'sync.dernier_succes'").get(), undefined);
  } finally { global.fetch = precedent; db.close(); }
});


// Utilise les migrations réelles et une base SQLite en mémoire : aucun compte réel.
function chargerTypeScript(cheminRelatif, imports = {}) {
  const chemin = resolve(__dirname, '..', cheminRelatif);
  const m = new Module(chemin, module);
  m.paths = Module._nodeModulePaths(resolve(__dirname, '..'));
  m.require = nom => nom in imports ? imports[nom] : require(nom);
  m._compile(ts.transpileModule(readFileSync(chemin, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, chemin);
  return m.exports;
}

function fixtureFinance() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const { MIGRATIONS } = chargerTypeScript('src/db/schema.ts');
  for (const sql of MIGRATIONS.flat()) {
    try { db.exec(sql); }
    catch (error) { if (!/duplicate column name|already exists/i.test(error.message)) throw error; }
  }
  // La migration 8 est volontairement réparée à l'ouverture sur Android.
  for (const sql of [
    'ALTER TABLE utilisateur ADD COLUMN id_local TEXT',
    'ALTER TABLE utilisateur ADD COLUMN date_modification TEXT',
    'ALTER TABLE utilisateur ADD COLUMN caisse_ouvre_a TEXT',
    'ALTER TABLE utilisateur ADD COLUMN caisse_ferme_a TEXT',
  ]) db.exec(sql);
  db.exec(`
    INSERT INTO utilisateur (id, id_local, login, code_pin, role, date_creation) VALUES (1, 'member-a', 'test', 'pin', 'admin', '2026-12-04');
    INSERT INTO client (id, id_local, nom, date_creation) VALUES (1, 'c1', 'Client test', '2026-12-04');
    INSERT INTO produit (id, id_local, nom, quantite_base, date_creation) VALUES (1, 'p1', 'Article', 8, '2026-12-04');
    INSERT INTO variante_produit (id, id_local, produit_id, sku, stock_actuel) VALUES (1, 'var1', 1, 'M', 8);
    INSERT INTO vente (id, id_local, numero, utilisateur_id, client_id, date_vente, total, montant_paye, statut)
      VALUES (1, 'sale1', 'V-1', 1, 1, '2026-12-04', 1000, 100, 'partielle');
    INSERT INTO ligne_vente (vente_id, produit_id, variante_id, libelle, unite, quantite, quantite_base, prix_unitaire, total)
      VALUES (1, 1, 1, 'Article M', 'Unite', 2, 2, 500, 1000);
  `);
  let id = 0;
  const base = {
    lirePremier: async (sql, ...args) => db.prepare(sql).get(...args),
    lireTout: async (sql, ...args) => db.prepare(sql).all(...args),
    executer: async (sql, ...args) => db.prepare(sql).run(...args),
    maintenant: () => '2026-12-04T13:00:00Z',
    genererIdLocal: () => 'op' + (++id),
    dansTransaction: async (op) => {
      db.exec('BEGIN');
      try { const result = await op(); db.exec('COMMIT'); return result; }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    },
  };
  const acteur = { id: 1, idLocal: 'member-a', actif: true, role: 'admin' };
  const sync = chargerSynchronisation({ jeton: 'device', base });
  const ventes = chargerTypeScript('src/db/repositories/vente.ts', {
    './base': base,
    '../../services/abonnement': { exigerEcriture: async () => {} },
    '../../services/auth': {
      verifierAccesCaisse: async () => {},
      obtenirUtilisateurParId: async () => acteur,
      aLeDroit: (role, droit) => role === 'admin' || (role === 'vendeur' && droit === 'vendre'),
    },
    '../../services/synchronisation': { marquerChangement: sync.marquerChangement },
  });
  return { db, base, acteur, sync, ventes };
}

for (const [nom, table, page] of [
  ['sale client', 'vente', { ventes: [{ id_local: 'remote-sale', numero: 'REMOTE', client_id_local: 'missing', lignes: [] }] }],
  ['sale seller', 'vente', { ventes: [{ id_local: 'remote-sale', numero: 'REMOTE', vendeur_id_local: 'missing', lignes: [] }] }],
  ['purchase supplier', 'achat', { achats: [{ id_local: 'remote-purchase', numero: 'REMOTE', fournisseur_id_local: 'missing', lignes: [] }] }],
  ['order client', 'commande_client', { commandes_clients: [{ id_local: 'remote-order', numero: 'REMOTE', client_id_local: 'missing', lignes: [] }] }],
]) {
  test(`missing ${nom} defers the page without losing the relation or advancing the cursor`, async () => {
    const { db, sync } = fixtureFinance();
    const previous = global.fetch;
    const before = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
    const completePage = Object.fromEntries(Object.entries(page).map(([key, rows]) => [key, rows.map(row => ({
      date_vente: '2026-12-12', date_achat: '2026-12-12', date_creation: '2026-12-12',
      statut: 'partielle', mode_paiement: 'especes', total: 1000, montant_paye: 100, benefice_total: 0,
      ...row,
    }))]));
    global.fetch = async () => ({ ok: true, json: async () => ({ cursor: 'must-not-advance', ...completePage }) });
    try {
      await assert.rejects(() => sync.synchroniser(), /absent|manquant/i);
      assert.equal(db.prepare("SELECT valeur FROM parametre WHERE cle = 'sync.cursor'").get(), undefined);
      assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, before);
    } finally { global.fetch = previous; db.close(); }
  });
}

test('a pulled sale cannot attach a variant belonging to another product', async () => {
  const { db, sync } = fixtureFinance();
  db.exec(`
    INSERT INTO produit (id, id_local, nom, date_creation) VALUES (2, 'p2', 'Other product', '2026-12-12');
    INSERT INTO variante_produit (id_local, produit_id, sku) VALUES ('foreign-variant', 2, 'OTHER');
  `);
  const previous = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({
    cursor: 'must-not-advance', ventes: [{ id_local: 'sale1', numero: 'V-1',
      date_vente: '2026-12-12', total: 1000, montant_paye: 100, mode_paiement: 'especes',
      statut: 'partielle', benefice_total: 0,
      lignes: [{ produit_id_local: 'p1', variante_id_local: 'foreign-variant',
        libelle: 'Article', unite: 'Unite', facteur: 1, quantite: 2, quantite_base: 2,
        prix_unitaire: 500, cout_unitaire: 0, total: 1000, benefice_total: 1000 }],
    }],
  }) });
  try {
    await assert.rejects(() => sync.synchroniser(), /variante.*absente/i);
    assert.equal(db.prepare('SELECT variante_id FROM ligne_vente WHERE vente_id = 1').get().variante_id, 1);
    assert.equal(db.prepare("SELECT valeur FROM parametre WHERE cle = 'sync.cursor'").get(), undefined);
  } finally { global.fetch = previous; db.close(); }
});

test('credit payment is journalled atomically, rejects overpayment and keeps a stable operation id after ACK loss', async () => {
  const { db, ventes, sync } = fixtureFinance();
  const precedent = global.fetch;
  const payloads = [];
  try {
    await ventes.encaisser(1, 300, 1, 'mobile_money');
    await assert.rejects(() => ventes.encaisser(1, 601, 1), /reste dû/);
    await assert.rejects(() => ventes.encaisser(1, Infinity, 1), /entier/);
    assert.equal(db.prepare('SELECT montant_paye FROM vente').get().montant_paye, 400);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM operation_vente').get().n, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sync_outbox').get().n, 1);
    global.fetch = async (_url, options) => {
      if (options.method === 'POST') {
        const body = JSON.parse(options.body);
        payloads.push(body.operations_vente);
        if (payloads.length === 1) throw new Error('Connexion perdue après commit distant');
        return { ok: true, json: async () => ({ appliques: body.operations_vente.map(o => ({ type: 'operation_vente', id_local: o.id_local })) }) };
      }
      return { ok: true, json: async () => ({ cursor: 'cursor-1' }) };
    };
    await assert.rejects(() => sync.synchroniser(), /Connexion perdue/);
    await sync.synchroniser();
    assert.deepEqual(payloads[0], payloads[1]);
    assert.equal(payloads[0][0].montant, 300);
    assert.equal(payloads[0][0].mode_paiement, 'mobile_money');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sync_outbox').get().n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM operation_vente').get().n, 1);
  } finally { global.fetch = precedent; db.close(); }
});

test('cancellation restores variant and parent once, keeps journal, denies sellers', async () => {
  const { db, acteur, ventes } = fixtureFinance();
  try {
    acteur.role = 'vendeur';
    await assert.rejects(() => ventes.annulerVente(1, 'test', 1), /profil/);
    acteur.role = 'admin';
    await ventes.annulerVente(1, 'test', 1);
    await assert.rejects(() => ventes.annulerVente(1, 'test', 1), /annulée/);
    assert.equal(db.prepare('SELECT stock_actuel FROM variante_produit').get().stock_actuel, 10);
    assert.equal(db.prepare('SELECT quantite_base FROM produit').get().quantite_base, 10);
    assert.equal(db.prepare('SELECT statut FROM vente').get().statut, 'annulee');
    assert.equal(db.prepare('SELECT nature FROM operation_vente').get().nature, 'ANNULATION');
    assert.equal(db.prepare('SELECT source_operation FROM mouvement_stock').get().source_operation, 'ANNULATION_VENTE');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sync_outbox').get().n, 1);
  } finally { db.close(); }
});

test('a newly created offline sale sends its initial amount before its separate later payment', async () => {
  const { db, ventes, sync } = fixtureFinance();
  const precedent = global.fetch;
  try {
    await sync.marquerChangement('vente', 'sale1');
    await ventes.encaisser(1, 300, 1);
    global.fetch = async (_url, options) => {
      if (options.method === 'POST') {
        const body = JSON.parse(options.body);
        assert.equal(body.ventes[0].montant_paye, 100);
        assert.equal(body.operations_vente[0].montant, 300);
        return { ok: true, json: async () => ({ appliques: [
          { type: 'vente', id_local: 'sale1' },
          { type: 'operation_vente', id_local: body.operations_vente[0].id_local },
        ] }) };
      }
      return { ok: true, json: async () => ({ cursor: 'cursor-1' }) };
    };
    await sync.synchroniser();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sync_outbox').get().n, 0);
  } finally { global.fetch = precedent; db.close(); }
});


test('authoritative stock snapshot is not overwritten by a historical movement', async () => {
  const { db, sync } = fixtureFinance();
  const precedent = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({
    cursor: 'stock-cursor', stock_snapshot_authoritative: true,
    produits: [{ id_local: 'p1', nom: 'Article', unite_base: 'Unite', quantite_base: 6,
      prix_unitaire: 500, prix_achat: 200, gestion_stock: true, actif: true,
      date_creation: '2026-12-04', date_modification: '2026-12-04T13:10:00Z' }],
    mouvements: [{ id_local: 'old-mov', produit_id_local: 'p1', nature: 'SORTIE',
      source: 'VENTE', quantite: 2, quantite_base: -2, stock_avant: 10,
      stock_apres: 8, date_mouvement: '2026-12-04T12:00:00Z' }],
  }) });
  try {
    await sync.synchroniser();
    assert.equal(db.prepare('SELECT quantite_base FROM produit WHERE id = 1').get().quantite_base, 6);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM mouvement_stock WHERE id_local = 'old-mov'").get().n, 1);
    await sync.synchroniser();
    assert.equal(db.prepare('SELECT quantite_base FROM produit WHERE id = 1').get().quantite_base, 6);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM mouvement_stock WHERE id_local = 'old-mov'").get().n, 1);
  } finally { global.fetch = precedent; db.close(); }
});

test('first product push transmits initial stock separately from the post-sale balance', async () => {
  const { db, sync } = fixtureFinance();
  db.exec(`
    UPDATE ligne_vente SET variante_id = NULL;
    DELETE FROM variante_produit;
    INSERT INTO mouvement_stock (id_local, produit_id, nature, source_operation, quantite,
      quantite_base, stock_avant, stock_apres, date_mouvement)
    VALUES ('mv1', 1, 'SORTIE', 'VENTE', 2, 2, 10, 8, '2026-12-04');
  `);
  await sync.marquerChangement('produit', 'p1');
  await sync.marquerChangement('vente', 'sale1');
  const precedent = global.fetch;
  global.fetch = async (_url, options) => {
    if (options.method === 'POST') {
      const body = JSON.parse(options.body);
      assert.equal(body.produits[0].stock_initial, 10);
      assert.equal(body.produits[0].quantite_base, 8);
      return { ok: true, json: async () => ({ appliques: [
        { type: 'produit', id_local: 'p1' }, { type: 'vente', id_local: 'sale1' },
      ] }) };
    }
    return { ok: true, json: async () => ({ cursor: 'stock-cursor' }) };
  };
  try {
    await sync.synchroniser();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sync_outbox').get().n, 0);
  } finally { global.fetch = precedent; db.close(); }
});

test('pull traverses 501 clients and persists the final cursor without skipping a page', async () => {
  const { db, sync } = fixtureFinance();
  const previous = global.fetch;
  const cursors = [];
  global.fetch = async url => {
    const cursor = new URL(url).searchParams.get('cursor');
    cursors.push(cursor);
    const start = cursor === 'page-1' ? 500 : 0;
    return { ok: true, json: async () => ({
      cursor: start ? 'page-2' : 'page-1', has_more: !start,
      clients: Array.from({ length: start ? 1 : 500 }, (_, i) => ({
        id_local: `remote-client-${start + i}`, nom: `Test ${start + i}`,
      })),
    }) };
  };
  try {
    const result = await sync.synchroniser();
    assert.deepEqual(cursors, [null, 'page-1']);
    assert.equal(result.recus, 501);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM client').get().n, 502);
    assert.equal(db.prepare("SELECT valeur FROM parametre WHERE cle = 'sync.cursor'").get().valeur, 'page-2');
  } finally { global.fetch = previous; db.close(); }
});

test('a failed pull rolls back its earlier clients and keeps the old cursor', async () => {
  const { db, sync } = fixtureFinance();
  const previous = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({
    cursor: 'rejected-page', clients: [{ id_local: 'rolled-back-client', nom: 'Test' }],
    ventes: [{ id_local: 'remote-sale', numero: 'REMOTE',
      lignes: [{ produit_id_local: 'missing-product' }] }],
  }) });
  try {
    await assert.rejects(() => sync.synchroniser(), /produit absent/);
    assert.equal(db.prepare("SELECT id FROM client WHERE id_local = 'rolled-back-client'").get(), undefined);
    assert.equal(db.prepare("SELECT valeur FROM parametre WHERE cle = 'sync.cursor'").get(), undefined);
  } finally { global.fetch = previous; db.close(); }
});

test('incomplete ACK keeps the outbox and a later retry confirms the same operation', async () => {
  const { db, sync } = fixtureFinance();
  const previous = global.fetch;
  await sync.marquerChangement('boutique', 'configuration');
  let attempts = 0;
  global.fetch = async (_url, options) => ({ ok: true, json: async () => options.method === 'POST'
    ? { appliques: ++attempts === 1 ? [] : [{ type: 'boutique', id_local: 'configuration' }] }
    : { cursor: 'confirmed' } });
  try {
    await assert.rejects(() => sync.synchroniser(), /incomplet/);
    assert.equal(db.prepare('SELECT statut FROM sync_outbox').get().statut, 'FAILED');
    await sync.synchroniser();
    assert.equal(attempts, 2);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sync_outbox').get().n, 0);
  } finally { global.fetch = previous; db.close(); }
});

test('a crash-left SENDING entry is replayed and confirmed after restart', async () => {
  const { db, sync } = fixtureFinance();
  const previous = global.fetch;
  await sync.marquerChangement('boutique', 'configuration');
  db.exec("UPDATE sync_outbox SET statut = 'SENDING'");
  let pushes = 0;
  global.fetch = async (_url, options) => {
    if (options.method === 'POST') {
      pushes++;
      assert.ok(JSON.parse(options.body).boutique);
      return { ok: true, json: async () => ({ appliques: [{ type: 'boutique', id_local: 'configuration' }] }) };
    }
    return { ok: true, json: async () => ({ cursor: 'recovered' }) };
  };
  try {
    await sync.synchroniser();
    assert.equal(pushes, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sync_outbox').get().n, 0);
  } finally { global.fetch = previous; db.close(); }
});
