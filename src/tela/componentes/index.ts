/** Componentes comuns. Importe sempre daqui: '../../../tela/componentes'. */
export { AvisoFixo, ProvedorAvisos, useAvisos } from './Avisos';
export { Botao } from './Botao';
export { BuscaCliente, BuscaPeca } from './Buscas';
export { Campo, CampoCaixa, CampoData, CampoNumero, CampoSelecao, CampoTexto, CampoTextoLongo } from './Campos';
export { CampoBusca } from './CampoBusca';
export { CampoDinheiro } from './CampoDinheiro';
export { Dialogo, ProvedorConfirmacao, useConfirmar } from './Dialogo';
export { EstadoErro, EstadoVazio } from './EstadoVazio';
export { irAoValorInvalido } from './contexto-formulario';
export { AcoesDoFormulario, Formulario } from './Formulario';
export { codigoDesconhecido, codigoRepetido, useFilaDeLeitura } from './leitor';
export { Icone, type NomeIcone } from './Icone';
export { Dica, Simbolo } from './Marca';
export {
  BarraPresa,
  Dados,
  LinhaDePeca,
  Numeros,
  Passos,
  Recolhido,
  Situacao,
  Trocador,
  type NumeroEmDestaque,
  type OpcaoDoTrocador,
  type Passo,
} from './Organizar';
export { Pagina } from './Pagina';
export { ComPapel, Papel, TotalDoPapel } from './Papel';
export { BolinhasCores, Miniatura, PrecoEtiqueta, Regua, type TamanhoNaRegua } from './Peca';
export { SeletorGrade, chaveGrade, type ValoresGrade } from './SeletorGrade';
export { Tabela, type Coluna } from './Tabela';
export { useTextoDigitado } from './texto-digitado';
