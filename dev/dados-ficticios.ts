/**
 * Enche um banco vazio com uma loja de roupas inventada: alguns meses de compras, vendas, fiado, condicional,
 * trocas, contas e balanço. SÓ PARA DESENVOLVIMENTO: nada em src/ pode importar esta pasta (o build confere).
 */
import { gerarEan13Interno } from '../src/compartilhado/codigo-barras';
import { somarDias } from '../src/compartilhado/datas';
import type { FormaPagamento } from '../src/compartilhado/dominio';
import type { Banco } from '../src/principal/banco/driver';
import {
  abrirCaixa,
  esperadoNoCaixa,
  estornarPagamentos,
  fecharCaixa,
  lancarCredito,
  lancarSangriaOuSuprimento,
  registrarPagamento,
} from '../src/principal/nucleo/caixa';
import { gravarConfig } from '../src/principal/nucleo/configuracoes';
import type { Contexto } from '../src/principal/nucleo/contexto';
import { criarContasPagar } from '../src/principal/nucleo/contas';
import { baixarParcela } from '../src/principal/nucleo/crediario';
import { estornarMovimentacoes, movimentar } from '../src/principal/nucleo/estoque';
import { registrarVenda, type NovaVenda } from '../src/principal/nucleo/vendas';

export const MARCA_DADOS_FICTICIOS = 'LOJA-FICTICIA-SO-PARA-DESENVOLVIMENTO';

const CATEGORIAS = ['Camisetas', 'Calças', 'Vestidos', 'Camisas', 'Saias', 'Shorts', 'Casacos', 'Acessórios'];
const MARCAS = ['Flor de Lis', 'Porto Azul', 'Trama', 'Dona Rita', 'Básico & Cia'];
const COLECOES = ['Inverno 2026', 'Primavera/Verão 2027'];
/** nome, categoria (posição), custo, preço, letras ou números. ateG3 = P a GG e G1 a G3, em três cores. */
const MODELOS: [string, number, number, number, 'letras' | 'ateG3' | 'numeros' | 'unico'][] = [
  ['Camiseta básica', 0, 1800, 4990, 'ateG3'],
  ['Camiseta estampada', 0, 2400, 6990, 'letras'],
  ['Regata canelada', 0, 1500, 3990, 'letras'],
  ['Calça jeans reta', 1, 6500, 15990, 'numeros'],
  ['Calça jeans skinny', 1, 6900, 16990, 'numeros'],
  ['Calça alfaiataria', 1, 7200, 18990, 'numeros'],
  ['Vestido midi floral', 2, 7800, 19990, 'ateG3'],
  ['Vestido curto liso', 2, 5900, 14990, 'letras'],
  ['Camisa social', 3, 5200, 12990, 'ateG3'],
  ['Camisa de linho', 3, 6800, 17990, 'letras'],
  ['Saia plissada', 4, 4800, 11990, 'letras'],
  ['Saia jeans', 4, 4500, 10990, 'numeros'],
  ['Short de alfaiataria', 5, 3900, 9990, 'numeros'],
  ['Short jeans', 5, 3600, 8990, 'numeros'],
  ['Jaqueta jeans', 6, 9800, 24990, 'letras'],
  ['Moletom com capuz', 6, 6200, 15990, 'letras'],
  ['Cinto de couro', 7, 2200, 5990, 'unico'],
  ['Bolsa de lona', 7, 4100, 9990, 'unico'],
];
const GRADES = { letras: ['P', 'M', 'G', 'GG'], ateG3: ['P', 'M', 'G', 'GG', 'G1', 'G2', 'G3'], numeros: ['36', '38', '40', '42', '44'], unico: ['Único'] };
const CLIENTES = ['Ana Exemplo', 'Bruno Exemplo', 'Carla Exemplo', 'Diego Exemplo', 'Elisa Exemplo', 'Fábio Exemplo',
  'Gabriela Exemplo', 'Heitor Exemplo', 'Íris Exemplo', 'Júlio Exemplo', 'Karina Exemplo', 'Lúcia Exemplo'];

export interface ResumoDados {
  variacoes: number;
  vendas: number;
}

export function popular(banco: Banco, opcoes: { hoje: string; dias?: number; semente?: number }): ResumoDados {
  if (banco.valor<number>('SELECT COUNT(*) FROM produtos') > 0) {
    throw new Error('O banco já tem produtos. Os dados fictícios só entram em banco vazio.');
  }
  let x = opcoes.semente ?? 42;
  const sorteio = (n: number) => (x = (x * 48271) % 2147483647) % n;
  const chance = (porcento: number) => sorteio(100) < porcento;
  const um = <T>(lista: readonly T[]): T => {
    const item = lista[sorteio(lista.length)];
    if (item === undefined) throw new Error('Lista vazia no sorteio.');
    return item;
  };
  const dias = opcoes.dias ?? 90;
  let momento = `${somarDias(opcoes.hoje, -dias)} 08:00:00`;
  const ctx: Contexto = { banco, agora: () => momento };
  const inserir = (tabela: string, dados: Record<string, string | number | null>) => {
    const colunas = Object.keys(dados);
    return banco.executar(
      `INSERT INTO ${tabela} (${colunas.join(', ')}) VALUES (${colunas.map((c) => `:${c}`).join(', ')})`,
      dados,
    ).id;
  };

  return banco.transacao(() => {
    gravarConfig(ctx, { 'loja.nome': 'Loja Fictícia', 'loja.endereco': MARCA_DADOS_FICTICIOS });
    const nomes = (tabela: string, lista: string[]) => lista.map((nome) => inserir(tabela, { nome, criado_em: momento }));
    const categorias = nomes('categorias', CATEGORIAS);
    const marcas = nomes('marcas', MARCAS);
    const colecoes = nomes('colecoes', COLECOES);
    const fornecedores = ['Confecções Modelo', 'Atacado Modelo', 'Malharia Modelo'].map((nome) =>
      inserir('fornecedores', { nome, telefone: '(00) 0000-0000', criado_em: momento }),
    );
    const vendedores = ['Vendedora Um', 'Vendedor Dois', 'Vendedora Três'].map((nome, i) =>
      inserir('vendedores', { nome, comissao_pontos: i * 150, criado_em: momento }),
    );
    const clientes = CLIENTES.map((nome, i) =>
      inserir('clientes', {
        nome,
        telefone: `(00) 90000-${String(i).padStart(4, '0')}`,
        limite_fiado_centavos: i % 3 === 0 ? 80000 : null,
        criado_em: momento,
      }),
    );

    // Produtos com grade
    const pecas: number[] = [];
    // Num banco de versão antiga, sem G1 a G3, o produto fica só com os tamanhos que há.
    const tamanhos = new Map(banco.todos<{ id: number; nome: string }>('SELECT id, nome FROM tamanhos').map((t) => [t.nome, t.id]));
    MODELOS.forEach(([nome, categoria, custo, preco, grade], i) => {
      const produto = inserir('produtos', {
        referencia: `REF${String(i + 1).padStart(3, '0')}`,
        nome,
        categoria_id: categorias[categoria] ?? null,
        marca_id: um(marcas),
        colecao_id: um(colecoes),
        fornecedor_id: um(fornecedores),
        custo_centavos: custo,
        preco_centavos: preco,
        preco_promocional_centavos: chance(12) ? Math.round(preco * 0.8) : null,
        estoque_minimo: 1,
        criado_em: momento,
        atualizado_em: momento,
      });
      const cores = grade === 'unico' ? [2, 12] : [2 + sorteio(4), 7 + sorteio(5), ...(grade === 'ateG3' ? [6] : [])];
      for (const cor of cores) {
        for (const tamanho of GRADES[grade].flatMap((nome) => tamanhos.get(nome) ?? [])) {
          const variacao = inserir('variacoes', {
            produto_id: produto,
            tamanho_id: tamanho,
            cor_id: cor,
            codigo_barras: gerarEan13Interno(pecas.length + 1),
            criado_em: momento,
          });
          pecas.push(variacao);
        }
      }
    });

    const comprar = (quais: number[]) => {
      const fornecedor = um(fornecedores);
      const dia = momento.slice(0, 10);
      const entrada = inserir('entradas', { fornecedor_id: fornecedor, numero_documento: String(1000 + sorteio(9000)), data: dia, criado_em: momento });
      let total = 0;
      const itens = quais.map((variacaoId) => {
        const atual = banco.valor<number>('SELECT custo_centavos FROM v_variacoes WHERE variacao_id = ?', [variacaoId]);
        const custo = chance(15) ? Math.round(atual * 1.05) : atual;
        const quantidade = 2 + sorteio(5);
        total += custo * quantidade;
        inserir('entrada_itens', { entrada_id: entrada, variacao_id: variacaoId, quantidade, custo_unitario_centavos: custo });
        return { variacaoId, quantidade, custo };
      });
      banco.executar("UPDATE entradas SET status = 'confirmada', confirmada_em = ?, total_centavos = ? WHERE id = ?", [momento, total, entrada]);
      for (const i of itens) {
        movimentar(ctx, {
          variacaoId: i.variacaoId,
          tipo: 'entrada',
          quantidade: i.quantidade,
          motivo: `Entrada nº ${entrada}`,
          origem: { tipo: 'entrada', id: entrada },
          custoUnitarioCentavos: i.custo,
        });
      }
      const metade = Math.floor(total / 2);
      criarContasPagar(ctx, {
        descricao: `Compra nº ${entrada}`,
        fornecedorId: fornecedor,
        entradaId: entrada,
        categoriaDespesaId: 1,
        parcelas: [
          { vencimento: somarDias(dia, 30), valorCentavos: metade },
          { vencimento: somarDias(dia, 60), valorCentavos: total - metade },
        ],
      });
    };
    comprar(pecas);

    const aluguel = inserir('despesas_fixas', { descricao: 'Aluguel', categoria_despesa_id: 2, valor_centavos: 180000, dia_vencimento: 10, criado_em: momento });

    const disponiveis = () =>
      banco.todos<{ id: number; preco: number }>('SELECT variacao_id AS id, preco_centavos AS preco FROM v_variacoes WHERE disponivel > 0 AND ativo ORDER BY variacao_id');
    let vendas = 0;
    const vender = () => {
      const estoque = disponiveis();
      if (estoque.length === 0) return;
      const escolhidas = new Map(Array.from({ length: 1 + sorteio(3) }, () => um(estoque)).map((p) => [p.id, p]));
      const subtotal = [...escolhidas.values()].reduce((s, p) => s + p.preco, 0);
      const desconto = chance(20) ? Math.floor(subtotal / 10) : 0;
      const total = subtotal - desconto;
      const forma = um<FormaPagamento>(['dinheiro', 'dinheiro', 'pix', 'pix', 'pix', 'debito', 'credito', 'credito', 'crediario']);
      const cliente = forma === 'crediario' || chance(40) ? um(clientes) : null;
      const venda: NovaVenda = {
        clienteId: cliente,
        vendedorId: um(vendedores),
        itens: [...escolhidas.keys()].map((variacaoId) => ({ variacaoId, quantidade: 1 })),
        descontoCentavos: desconto,
        pagamentos: [
          {
            forma,
            valorCentavos: total,
            ...(forma === 'credito' ? { parcelasCartao: 1 + sorteio(4) } : {}),
            ...(forma === 'dinheiro' ? { entregueCentavos: Math.ceil(total / 5000) * 5000 } : {}),
          },
        ],
        ...(forma === 'crediario'
          ? { fiado: { parcelas: 1 + sorteio(3), primeiroVencimento: somarDias(momento.slice(0, 10), 30), ignorarLimite: true } }
          : {}),
      };
      const { vendaId } = registrarVenda(ctx, venda);
      vendas += 1;
      if (chance(3) && forma !== 'crediario') {
        banco.executar("UPDATE vendas SET status = 'cancelada', cancelada_em = ?, motivo_cancelamento = 'Cliente desistiu' WHERE id = ?", [momento, vendaId]);
        estornarMovimentacoes(ctx, { tipo: 'venda', id: vendaId }, 'Venda cancelada');
        estornarPagamentos(ctx, { tipo: 'venda', id: vendaId }, cliente);
      }
    };

    const devolver = (caixaId: number) => {
      const item = banco.um<{ id: number; venda_id: number; variacao_id: number; cliente_id: number; valor: number; custo: number }>(
        `SELECT vi.id, vi.venda_id, vi.variacao_id, v.cliente_id, vi.total_centavos - vi.desconto_rateado_centavos AS valor,
           vi.custo_unitario_centavos AS custo
         FROM venda_itens vi JOIN vendas v ON v.id = vi.venda_id
         WHERE v.status = 'concluida' AND v.cliente_id IS NOT NULL AND vi.quantidade = 1
           AND NOT EXISTS (SELECT 1 FROM devolucao_itens d WHERE d.venda_item_id = vi.id)
           AND NOT EXISTS (SELECT 1 FROM crediarios c WHERE c.venda_id = v.id)
         ORDER BY vi.id DESC LIMIT 1`,
      );
      if (!item || item.valor === 0) return;
      const devolucao = inserir('devolucoes', {
        venda_id: item.venda_id,
        cliente_id: item.cliente_id,
        caixa_id: caixaId,
        total_centavos: item.valor,
        credito_centavos: item.valor,
        motivo: 'Não serviu',
        criado_em: momento,
      });
      inserir('devolucao_itens', {
        devolucao_id: devolucao,
        venda_item_id: item.id,
        variacao_id: item.variacao_id,
        quantidade: 1,
        total_centavos: item.valor,
        custo_unitario_centavos: item.custo,
      });
      movimentar(ctx, { variacaoId: item.variacao_id, tipo: 'devolucao', quantidade: 1, motivo: 'Não serviu', origem: { tipo: 'devolucao', id: devolucao } });
      lancarCredito(ctx, { clienteId: item.cliente_id, valorCentavos: item.valor, motivo: `Devolução nº ${devolucao}`, devolucaoId: devolucao });
    };

    const receberFiado = (caixaId: number) => {
      const parcela = banco.um<{ parcela_id: number; cliente_id: number; aberto_centavos: number }>(
        'SELECT parcela_id, cliente_id, aberto_centavos FROM v_parcelas WHERE aberto_centavos > 0 AND vencimento <= ? ORDER BY vencimento LIMIT 1',
        [somarDias(momento.slice(0, 10), 5)],
      );
      if (!parcela) return;
      const recebimento = inserir('recebimentos', {
        cliente_id: parcela.cliente_id,
        caixa_id: caixaId,
        total_centavos: parcela.aberto_centavos,
        criado_em: momento,
      });
      baixarParcela(ctx, { parcelaId: parcela.parcela_id, tipo: 'recebimento', valorCentavos: parcela.aberto_centavos, recebimentoId: recebimento });
      registrarPagamento(ctx, { documento: { tipo: 'recebimento', id: recebimento }, forma: 'pix', valorCentavos: parcela.aberto_centavos });
    };

    const emprestar = () => {
      const estoque = disponiveis();
      if (estoque.length < 3) return;
      const condicional = inserir('condicionais', {
        cliente_id: um(clientes),
        vendedor_id: um(vendedores),
        retorno_previsto: somarDias(momento.slice(0, 10), 3),
        criado_em: momento,
      });
      for (const p of new Map([um(estoque), um(estoque)].map((e) => [e.id, e])).values()) {
        inserir('condicional_itens', { condicional_id: condicional, variacao_id: p.id, quantidade: 1, preco_unitario_centavos: p.preco });
        movimentar(ctx, { variacaoId: p.id, tipo: 'condicional_saida', quantidade: 1, motivo: `Condicional nº ${condicional}`, origem: { tipo: 'condicional', id: condicional } });
      }
    };

    const receberCondicional = () => {
      const c = banco.um<{ id: number }>("SELECT id FROM condicionais WHERE status = 'aberta' ORDER BY id LIMIT 1");
      if (!c) return;
      for (const i of banco.todos<{ id: number; variacao_id: number }>('SELECT id, variacao_id FROM condicional_itens WHERE condicional_id = ?', [c.id])) {
        banco.executar('UPDATE condicional_itens SET quantidade_devolvida = quantidade WHERE id = ?', [i.id]);
        movimentar(ctx, { variacaoId: i.variacao_id, tipo: 'condicional_retorno', quantidade: 1, motivo: `Condicional nº ${c.id}`, origem: { tipo: 'condicional', id: c.id } });
      }
      banco.executar("UPDATE condicionais SET status = 'encerrada', encerrada_em = ? WHERE id = ?", [momento, c.id]);
    };

    const pagarContas = () => {
      const dia = momento.slice(0, 10);
      if (dia.endsWith('-01')) {
        inserir('contas_pagar', { descricao: 'Aluguel', categoria_despesa_id: 2, despesa_fixa_id: aluguel, competencia: dia.slice(0, 7), vencimento: `${dia.slice(0, 7)}-10`, valor_centavos: 180000, criado_em: momento });
      }
      for (const conta of banco.todos<{ id: number; valor: number }>("SELECT id, valor_centavos AS valor FROM contas_pagar WHERE status = 'aberta' AND vencimento = ?", [dia])) {
        if (chance(15)) continue; // fica atrasada
        registrarPagamento(ctx, { documento: { tipo: 'conta_pagar', id: conta.id }, forma: 'boleto', valorCentavos: -conta.valor, foraDoCaixa: true });
        banco.executar("UPDATE contas_pagar SET status = 'paga', paga_em = ? WHERE id = ?", [momento, conta.id]);
      }
    };

    for (let d = dias - 1; d >= 0; d--) {
      const dia = somarDias(opcoes.hoje, -d);
      const domingo = new Date(`${dia}T12:00:00`).getDay() === 0;
      momento = `${dia} 08:30:00`;
      pagarContas();
      if (domingo) continue;
      const caixaId = abrirCaixa(ctx, 10000);
      const movimento = 2 + sorteio(6);
      for (let v = 0; v < movimento; v++) {
        momento = `${dia} ${String(9 + v).padStart(2, '0')}:${String(sorteio(60)).padStart(2, '0')}:00`;
        vender();
      }
      momento = `${dia} 17:10:00`;
      if (chance(8)) devolver(caixaId);
      if (chance(50)) receberFiado(caixaId);
      if (chance(12)) emprestar();
      if (chance(10)) receberCondicional();
      if (chance(6)) {
        const alvo = disponiveis()[0];
        if (alvo) movimentar(ctx, { variacaoId: alvo.id, tipo: 'ajuste_saida', quantidade: 1, motivo: um(['defeito', 'furto', 'brinde']), origem: { tipo: 'ajuste', id: null } });
      }
      if (d % 30 === 15) comprar(pecas.filter(() => chance(40)));
      momento = `${dia} 18:30:00`;
      if (d === 0) continue; // o caixa de hoje fica aberto
      const emDinheiro = esperadoNoCaixa(ctx, caixaId).dinheiro ?? 0;
      if (emDinheiro > 40000) lancarSangriaOuSuprimento(ctx, { tipo: 'sangria', valorCentavos: emDinheiro - 10000, descricao: 'Depósito' });
      const contado = esperadoNoCaixa(ctx, caixaId);
      if (chance(10)) contado.dinheiro = Math.max(0, (contado.dinheiro ?? 0) - 500);
      fecharCaixa(ctx, { contado });
    }
    return { variacoes: pecas.length, vendas };
  });
}
