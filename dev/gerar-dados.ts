/** npm run dados:ficticios [-- pasta] — cria loja.db com dados inventados. Padrão: .dados-dev, que "npm run dev" usa. */
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { somarDias } from '../src/compartilhado/datas';
import { modulos } from '../src/modulos/principal';
import { abrirBanco } from '../src/principal/banco/driver';
import { migrar } from '../src/principal/banco/migrador';
import { migracoesDoPrograma } from '../src/principal/banco/migracoes';
import { hoje, relogioReal } from '../src/principal/nucleo/contexto';
import { popular } from './dados-ficticios';

const pasta = resolve(process.argv[2] ?? '.dados-dev');
const caminho = join(pasta, 'loja.db');
if (existsSync(caminho)) {
  console.error(`Já existe ${caminho}. Apague ou mova esse arquivo antes de gerar outro.`);
  process.exit(1);
}
mkdirSync(pasta, { recursive: true });
const banco = abrirBanco(caminho);
try {
  migrar(banco, migracoesDoPrograma(modulos), relogioReal);
  const dia = hoje({ banco, agora: relogioReal });
  // As vendas do último dia vão até o fim da tarde. Antes disso elas ficariam no futuro, e o programa pediria para acertar o relógio.
  const diaCompleto = relogioReal().slice(11, 13) >= '19';
  const resumo = popular(banco, { hoje: diaCompleto ? dia : somarDias(dia, -1) });
  banco.fechar();
  console.log(`${caminho}: ${resumo.variacoes} variações e ${resumo.vendas} vendas.`);
} catch (erro) {
  banco.fechar();
  for (const s of ['', '-wal', '-shm']) rmSync(caminho + s, { force: true });
  throw erro;
}
