const fs = require('fs');
const path = require('path');

exports.gravarELer = (pasta, versaoApp) => {
  const Database = require('better-sqlite3');
  fs.mkdirSync(pasta, { recursive: true });
  const arquivo = path.join(pasta, 'estoque.db');
  const db = new Database(arquivo);
  db.exec('CREATE TABLE IF NOT EXISTS teste (id INTEGER PRIMARY KEY, versao TEXT)');
  db.prepare('INSERT INTO teste (versao) VALUES (?)').run(versaoApp);
  const linhas = db.prepare('SELECT * FROM teste ORDER BY id').all();
  const sqlite = db.prepare('SELECT sqlite_version() v').get().v;
  db.close();
  let nodeSqlite;
  try {
    const { DatabaseSync } = require('node:sqlite');
    const d = new DatabaseSync(':memory:');
    nodeSqlite = d.prepare('SELECT sqlite_version() v').get().v;
    d.close();
  } catch (e) { nodeSqlite = 'indisponivel: ' + e.message; }
  return { arquivo, linhas, sqlite, nodeSqlite, plataforma: process.platform, arch: process.arch,
    electron: process.versions.electron, node: process.versions.node, abi: process.versions.modules };
};
