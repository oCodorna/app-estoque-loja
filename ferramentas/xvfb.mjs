// Tela virtual para abrir o programa numa máquina sem monitor (VPS), sem sudo e sem instalar nada no sistema.
// Usa o Xvfb do sistema se houver; senão baixa os pacotes do Ubuntu para .cache/xvfb.
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const PASTA = resolve('.cache/xvfb');
const PACOTES = ['xvfb', 'xserver-common', 'libxfont2', 'libfontenc1', 'libunwind8', 'x11-xkb-utils', 'xkb-data', 'libxkbfile1',
  'libgl1', 'libglx0', 'libglx-mesa0'];

function doSistema() {
  try {
    return execFileSync('which', ['Xvfb'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

function baixar() {
  if (existsSync(PASTA)) return;
  const parcial = `${PASTA}.parcial`;
  rmSync(parcial, { recursive: true, force: true });
  mkdirSync(parcial, { recursive: true });
  execFileSync('apt-get', ['download', ...PACOTES], { cwd: parcial, stdio: ['ignore', 'ignore', 'inherit'] });
  for (const deb of readdirSync(parcial).filter((n) => n.endsWith('.deb'))) {
    execFileSync('dpkg', ['-x', join(parcial, deb), parcial]);
    rmSync(join(parcial, deb));
  }
  // O Xvfb chama /usr/bin/xkbcomp por caminho fixo. Troca por caminho relativo (mesmo tamanho): ele roda em usr/bin.
  const binario = join(parcial, 'usr/bin/Xvfb');
  const conteudo = readFileSync(binario);
  const posicao = conteudo.indexOf('\0/usr/bin\0', 0, 'latin1');
  if (posicao < 0) throw new Error('Este Xvfb é diferente do esperado: não achei o caminho do xkbcomp.');
  conteudo.write('././././', posicao + 1, 'latin1');
  writeFileSync(binario, conteudo);
  chmodSync(binario, 0o755);
  renameSync(parcial, PASTA);
}

/** Devolve { display, parar }. */
export async function abrirTelaVirtual(tamanho = '1366x768') {
  const instalado = doSistema();
  if (!instalado) baixar();
  const argumentos = ['-displayfd', '3', '-screen', '0', `${tamanho}x24`, '-nolisten', 'tcp'];
  const processo = spawn(instalado ?? './Xvfb', argumentos, {
    cwd: instalado ? undefined : join(PASTA, 'usr/bin'),
    env: instalado ? process.env : { ...process.env, LD_LIBRARY_PATH: join(PASTA, 'usr/lib/x86_64-linux-gnu') },
    stdio: ['ignore', 'ignore', 'ignore', 'pipe'],
  });
  const numero = await new Promise((ok, falhou) => {
    processo.once('error', falhou);
    processo.once('exit', (codigo) => falhou(new Error(`O Xvfb fechou com código ${codigo}.`)));
    processo.stdio[3].once('data', (dados) => ok(String(dados).trim()));
  });
  processo.removeAllListeners('exit');
  return { display: `:${numero}`, parar: () => processo.kill() };
}
