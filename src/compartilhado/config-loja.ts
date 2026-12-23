/**
 * Configurações da loja, com o valor padrão de cada uma. Ficam na tabela configuracoes e entram no backup.
 * Pastas de backup NÃO ficam aqui: elas são do computador, não dos dados (ver src/principal/backup).
 */
export const CONFIG_PADRAO = {
  'loja.nome': 'Minha loja',
  'loja.documento': '',
  'loja.telefone': '',
  'loja.endereco': '',
  /** Texto que sai no fim do comprovante. */
  'loja.mensagem_comprovante': 'Obrigado pela preferência!',
  /** Deixar vender ou dar saída em peça que está com saldo zero no sistema. */
  'estoque.permitir_negativo': false,
  /** Dias sem vender para a peça ser considerada parada. */
  'estoque.dias_peca_parada': 90,
  'vendas.prazo_troca_dias': 30,
  /** Desconto acima disto pede confirmação. Em centésimos de por cento: 1000 = 10%. */
  'vendas.desconto_maximo_pontos': 1000,
  'crediario.max_parcelas': 6,
  /** Multa e juros ao mês no fiado atrasado, em centésimos de por cento: 200 = 2%. Zero = não cobra. */
  'crediario.multa_pontos': 0,
  'crediario.juros_mes_pontos': 0,
  'condicional.prazo_dias': 3,
};
export type ConfigLoja = { [K in keyof typeof CONFIG_PADRAO]: (typeof CONFIG_PADRAO)[K] };
export type ChaveConfig = keyof ConfigLoja;
