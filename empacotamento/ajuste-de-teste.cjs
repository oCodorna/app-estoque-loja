// Usado só por testar-wine.mjs: transforma a cópia numa "versão seguinte", com uma migração a mais.
// Nunca vai para a loja: o gerar.sh avisa "PACOTE DE TESTE" e a saída fica em .tmp/.
const fs = require('node:fs'), path = require('node:path');
const copia = process.argv[2];
for (const nome of ['package.json', 'package-lock.json']) {
  const arquivo = path.join(copia, nome), json = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  json.version = '99.0.0';
  if (json.packages) json.packages[''].version = json.version;
  fs.writeFileSync(arquivo, JSON.stringify(json, null, 2));
}
const indice = path.join(copia, 'src/principal/banco/migracoes/index.ts');
const antes = fs.readFileSync(indice, 'utf8');
const depois = antes.replace('...daBase,', "...daBase, { numero: 9999, nome: 'teste-atualizacao', aplicar: 'CREATE TABLE teste_atualizacao (id INTEGER PRIMARY KEY) STRICT' },");
if (antes === depois) throw new Error('Não achei onde pôr a migração de teste em migracoes/index.ts');
fs.writeFileSync(indice, depois);
