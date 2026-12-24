import type { ReactNode } from 'react';
import { LinhaDePeca } from '../../../tela/componentes';
import { useConsulta } from '../../../tela/ponte';
import type { CorLista } from '../../comum/contrato';

/** A lista do balanço traz só a descrição ("Blusa Azul M"); o desenho usa a cor que está escrita nela. */
export type CoresDaLoja = readonly CorLista[];

export function useCoresDaLoja(): CoresDaLoja {
  return useConsulta('comum.grade.listar').dados?.cores ?? [];
}

/** A cor de nome mais comprido que aparece inteira: "Azul marinho" antes de "Azul". Só serve ao desenho. */
export function corNaDescricao(descricao: string, cores: CoresDaLoja): string | null {
  const texto = `${descricao} `;
  let achada: CorLista | undefined;
  for (const c of cores) if (texto.includes(` ${c.nome} `) && c.nome.length > (achada?.nome.length ?? 0)) achada = c;
  return achada?.hex ?? null;
}

export function PecaDoBalanco({ descricao, cores, detalhe, aoLado }: { descricao: string; cores: CoresDaLoja; detalhe?: ReactNode; aoLado?: ReactNode }) {
  return <LinhaDePeca nome={descricao} corHex={corNaDescricao(descricao, cores)} detalhe={detalhe} aoLado={aoLado} />;
}
