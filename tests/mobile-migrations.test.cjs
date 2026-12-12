const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { DatabaseSync } = require('node:sqlite');

function charger(relative, imports = {}) {
  const filename = resolve(__dirname, '..', relative);
  const loaded = new Module(filename, module);
  loaded.paths = Module._nodeModulePaths(resolve(__dirname, '..'));
  loaded.require = name => name in imports ? imports[name] : require(name);
  loaded._compile(ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
  return loaded.exports;
}

const schema = charger('src/db/schema.ts');

function fixture(version, interrupt = () => false) {
  const db = new DatabaseSync(':memory:');
  for (const sql of schema.MIGRATIONS.slice(0, version).flat()) {
    try { db.exec(sql); }
    catch (error) { if (!/duplicate column name|already exists/i.test(error.message)) throw error; }
  }
  db.exec(`PRAGMA user_version = ${version}`);
  if (version) {
    db.exec(`
      INSERT INTO produit (id_local, nom, quantite_base, chemin_image, date_creation)
        VALUES ('p1', 'Test', 7, 'photos/test.jpg', '2026-12-12');
      INSERT INTO utilisateur (login, code_pin, role, date_creation)
        VALUES ('test', 'hashed-pin-fixture', 'admin', '2026-12-12');
      INSERT INTO client (id_local, nom, date_creation) VALUES ('c1', 'Test client', '2026-12-12');
      INSERT INTO vente (id_local, numero, client_id, utilisateur_id, date_vente, total, montant_paye)
        VALUES ('v1', 'TEST-1', 1, 1, '2026-12-12', 1000, 200);
      INSERT INTO ligne_vente (vente_id, produit_id, libelle, unite, quantite, quantite_base, prix_unitaire, total)
        VALUES (1, 1, 'Test', 'Unite', 2, 2, 500, 1000);
    `);
    if (version >= 5) db.exec(`INSERT INTO sync_outbox (type_objet, id_local, date_creation)
      VALUES ('produit', 'p1', '2026-12-12')`);
  }
  const native = {
    execAsync: async sql => {
      if (interrupt(sql)) throw new Error('Simulated migration interruption');
      db.exec(sql);
    },
    getFirstAsync: async (sql, ...args) => db.prepare(sql).get(...args) ?? null,
    getAllAsync: async (sql, ...args) => db.prepare(sql).all(...args),
    closeAsync: async () => {},
    withTransactionAsync: async fn => {
      db.exec('BEGIN');
      try { await fn(); db.exec('COMMIT'); }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    },
  };
  const source = charger('src/db/database.ts', {
    'expo-sqlite': { openDatabaseAsync: async () => native },
    './schema': schema,
  });
  return { db, source };
}

for (const version of Array.from({ length: schema.SCHEMA_VERSION + 1 }, (_, i) => i)) {
  test(`SQLite schema ${version} upgrades and reopens without losing data`, async () => {
    const { db, source } = fixture(version);
    try {
      const [a, b] = await Promise.all([source.obtenirBase(), source.obtenirBase()]);
      assert.equal(a, b);
      assert.equal(db.prepare('PRAGMA user_version').get().user_version, schema.SCHEMA_VERSION);
      if (version) {
        assert.equal(db.prepare('SELECT quantite_base FROM produit').get().quantite_base, 7);
        assert.equal(db.prepare('SELECT chemin_image FROM produit').get().chemin_image, 'photos/test.jpg');
        assert.equal(db.prepare('SELECT code_pin FROM utilisateur').get().code_pin, 'hashed-pin-fixture');
        assert.ok(db.prepare('SELECT id_local FROM utilisateur').get().id_local);
        assert.equal(db.prepare('SELECT montant_paye FROM vente').get().montant_paye, 200);
        assert.equal(db.prepare('SELECT total FROM ligne_vente').get().total, 1000);
        if (version >= 5) assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sync_outbox').get().n, 1);
      }
      const snapshot = db.prepare('SELECT * FROM utilisateur').all();
      await source.fermerBase();
      await source.obtenirBase();
      assert.deepEqual(db.prepare('SELECT * FROM utilisateur').all(), snapshot);
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    } finally { await source.fermerBase(); db.close(); }
  });
}

test('interrupted migration checkpoints only committed steps and resumes without deleting outbox', async () => {
  let fail = true;
  const { db, source } = fixture(7, sql => fail && sql.includes('ADD COLUMN reference_fabricant'));
  try {
    await assert.rejects(() => source.obtenirBase(), /Simulated migration interruption/);
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 15);
    assert.equal(db.prepare('PRAGMA table_info(produit)').all().some(c => c.name === 'marque'), false);
    fail = false;
    await source.obtenirBase();
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, schema.SCHEMA_VERSION);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sync_outbox').get().n, 1);
    assert.equal(db.prepare('SELECT quantite_base FROM produit').get().quantite_base, 7);
  } finally { await source.fermerBase(); db.close(); }
});
