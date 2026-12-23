import type { ModuloPrincipal } from '../../registro';
import type { Migracao } from '../migrador';
import { inicial } from './0001-inicial';

/** Migrações da base. As de cada módulo ficam na pasta dele, em definirModulo({ migracoes }). */
const daBase: Migracao[] = [inicial];

export function migracoesDoPrograma(modulos: readonly ModuloPrincipal[]): Migracao[] {
  return [...daBase, ...modulos.flatMap((m) => m.migracoes)];
}
