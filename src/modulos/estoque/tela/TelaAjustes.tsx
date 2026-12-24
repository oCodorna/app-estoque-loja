import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { formatarMomento, paraDia, somarDias } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { avisoReativados } from '../../../compartilhado/texto';
import { MOTIVOS_AJUSTE, type MotivoAjuste } from '../../../compartilhado/dominio';
import {
  AcoesDoFormulario,
  Botao,
  BuscaPeca,
  CampoData,
  CampoSelecao,
  CampoTexto,
  EstadoVazio,
  Formulario,
  Icone,
  LinhaDePeca,
  Pagina,
  Situacao,
  Tabela,
  useAvisos,
  useConfirmar,
  type Coluna,
} from '../../../tela/componentes';
import { esquecer, useGuardado, usePecasDeAgora } from '../../../tela/guardado';
import { focarLeitor, useLeitorNaTela } from '../../../tela/leitor';
import { useLeitorNaQuantidade } from '../../../tela/leitor-na-quantidade';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { Peca } from '../../comum/contrato';
import { MOTIVOS_SO_SAIDA, type AjusteLinha } from '../contrato';
import { Contador, DialogoMotivo, Grupo, pecas } from './comum';
import { useLerPeca } from './ler-peca';

interface Item {
  peca: Peca;
  quantidade: number | null;
}
const AJUDA_MOTIVO: Record<MotivoAjuste, string> = {
  perda: 'A peça sumiu ou estragou.',
  defeito: 'Veio com defeito e não dá para vender.',
  furto: 'A peça foi roubada.',
  brinde: 'Você deu a peça.',
  uso_proprio: 'Você ou alguém da loja ficou com a peça.',
  correcao: 'O número do programa está diferente do que tem na loja.',
  outro: 'Escreva o que aconteceu.',
};

export function TelaAjustes() {
  const [parametros] = useSearchParams();
  const codigo = parametros.get('codigo');
  const [hoje] = useState(() => paraDia(new Date()));
  const [periodo, setPeriodo] = useState({ de: somarDias(hoje, -30), ate: hoje });
  const ajustes = useConsulta('estoque.ajustes.listar', periodo);
  const [desfazendo, setDesfazendo] = useState<AjusteLinha | null>(null);
  const [versao, setVersao] = useState(0);
  const avisos = useAvisos();

  const colunas: Coluna<AjusteLinha>[] = [
    { titulo: 'Quando', ordenarPor: (a) => a.criadoEm, conteudo: (a) => formatarMomento(a.criadoEm) },
    {
      titulo: 'Peça',
      ordenarPor: (a) => a.descricao,
      conteudo: (a) => <span className={a.desfeito ? 'estoque-desfeito' : ''}>{a.descricao}</span>,
    },
    {
      titulo: 'Quantidade',
      alinhar: 'direita',
      ordenarPor: (a) => a.quantidade,
      conteudo: (a) => (
        <b className={a.desfeito ? 'estoque-desfeito' : a.quantidade > 0 ? 'estoque-entrou' : 'estoque-saiu'}>
          {a.quantidade > 0 ? `+${a.quantidade}` : a.quantidade}
        </b>
      ),
    },
    {
      titulo: 'Motivo',
      ordenarPor: (a) => a.motivo,
      conteudo: (a) => (
        <span className="estoque-duas-linhas">
          <span>{a.motivo}</span>
          {a.observacao && <small className="secundario">{a.observacao}</small>}
        </span>
      ),
    },
    { titulo: 'Custo', alinhar: 'direita', soNaLarga: true, ordenarPor: (a) => a.custoTotalCentavos, conteudo: (a) => formatarDinheiro(a.custoTotalCentavos) },
    {
      titulo: 'Ações',
      alinhar: 'direita',
      conteudo: (a) =>
        a.desfeito ? (
          <Situacao>Desfeito</Situacao>
        ) : (
          <Botao
            tipo="discreto"
            aria-label={`Desfazer ajuste de ${a.descricao}`}
            onClick={() => {
              setDesfazendo(a);
            }}
          >
            Desfazer
          </Botao>
        ),
    },
  ];

  return (
    <Pagina titulo="Ajustes" descricao="Para tirar ou acertar peças que não foram vendidas: perda, defeito, furto, brinde.">
      <NovoAjuste
        key={versao}
        codigo={versao === 0 ? codigo : null}
        aoLimpar={() => {
          esquecer(GUARDADO);
          setVersao((v) => v + 1);
        }}
        aoSalvar={() => {
          esquecer(GUARDADO);
          setVersao((v) => v + 1);
          ajustes.recarregar();
        }}
      />
      {ajustes.erro && <p role="alert">{ajustes.erro}</p>}
      <Tabela
        titulo="Ajustes já feitos"
        extra={
          <div className="estoque-periodo">
            <CampoData
              rotulo="De"
              valor={periodo.de}
              aoMudar={(de) => {
                if (de) setPeriodo((p) => ({ ...p, de }));
              }}
            />
            <CampoData
              rotulo="Até"
              valor={periodo.ate}
              aoMudar={(ate) => {
                if (ate) setPeriodo((p) => ({ ...p, ate }));
              }}
            />
          </div>
        }
        rotulo="Ajustes"
        linhas={ajustes.dados}
        carregando={ajustes.carregando}
        colunas={colunas}
        chave={(a) => a.id}
        textoBusca={(a) => `${a.descricao} ${a.motivo} ${a.observacao ?? ''}`}
        vazio={<EstadoVazio titulo="Nenhum ajuste neste período." />}
      />
      {desfazendo && (
        <DialogoMotivo
          titulo="Desfazer este ajuste?"
          acao="Desfazer ajuste"
          explicacao={`${desfazendo.descricao}: ${pecas(Math.abs(desfazendo.quantidade))} ${
            desfazendo.quantidade < 0 ? 'de volta para o estoque' : 'a menos no estoque'
          }. O ajuste continua aparecendo no histórico, marcado como desfeito.`}
          aoFechar={() => {
            setDesfazendo(null);
          }}
          aoConfirmar={async (motivo) => {
            const { reativados } = await chamar('estoque.ajustes.desfazer', { id: desfazendo.id, motivo });
            setDesfazendo(null);
            avisos.sucesso('Ajuste desfeito.');
            if (reativados.length > 0) avisos.sucesso(avisoReativados(reativados));
            ajustes.recarregar();
          }}
        />
      )}
    </Pagina>
  );
}

const GUARDADO = 'estoque.ajuste';

function NovoAjuste({ codigo, aoLimpar, aoSalvar }: { codigo: string | null; aoLimpar: () => void; aoSalvar: () => void }) {
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const [dados, setDados] = useGuardado(GUARDADO, {
    itens: [] as Item[],
    motivo: null as MotivoAjuste | null,
    sentido: null as 'entrada' | 'saida' | null,
    observacao: '',
  });
  const { itens, motivo, sentido: sentidoEscolhido, observacao } = dados;
  const mudar = (partes: Partial<typeof dados>) => {
    setDados((antes) => ({ ...antes, ...partes }));
  };
  const setItens = useCallback(
    (mudanca: (lista: Item[]) => Item[]) => {
      setDados((antes) => ({ ...antes, itens: mudanca(antes.itens) }));
    },
    [setDados],
  );
  usePecasDeAgora(
    itens.map((i) => i.peca),
    useCallback(
      (peca: Peca) => {
        setItens((lista) => lista.map((i) => (i.peca.variacaoId === peca.variacaoId ? { ...i, peca } : i)));
      },
      [setItens],
    ),
  );
  const soSaida = motivo !== null && MOTIVOS_SO_SAIDA.includes(motivo);
  const sentido = soSaida ? 'saida' : sentidoEscolhido;

  const acrescentar = (peca: Peca) => {
    setItens((lista) =>
      lista.some((i) => i.peca.variacaoId === peca.variacaoId)
        ? lista.map((i) => (i.peca.variacaoId === peca.variacaoId ? { ...i, quantidade: (i.quantidade ?? 0) + 1 } : i))
        : [...lista, { peca, quantidade: 1 }],
    );
  };
  const lerPeca = useLerPeca(acrescentar);
  const busca = useLeitorNaTela<HTMLDivElement>();
  useLeitorNaQuantidade((codigo) => {
    focarLeitor(busca);
    lerPeca(codigo);
  });
  useEffect(() => {
    if (!codigo) return;
    let vale = true;
    chamar('comum.pecas.porCodigo', { codigo }).then(
      (peca) => {
        if (!vale || !peca) return;
        setItens((lista) => (lista.some((i) => i.peca.variacaoId === peca.variacaoId) ? lista : [...lista, { peca, quantidade: 1 }]));
      },
      (erro: unknown) => {
        if (vale) avisos.erro(erro);
      },
    );
    return () => {
      vale = false;
    };
  }, [codigo, avisos, setItens]);

  const total = itens.reduce((s, i) => s + (i.quantidade ?? 0), 0);
  const salvar = async () => {
    const validos = itens.flatMap((i) => (i.quantidade ? [{ variacaoId: i.peca.variacaoId, quantidade: i.quantidade }] : []));
    if (motivo && sentido && validos.length > 0) {
      const sim = await confirmar({
        titulo: sentido === 'saida' ? `Tirar ${pecas(total)} do estoque?` : `Somar ${pecas(total)} no estoque?`,
        mensagem: `Motivo: ${MOTIVOS_AJUSTE[motivo]}${observacao.trim() ? `, ${observacao.trim()}` : ''}.`,
        confirmar: sentido === 'saida' ? 'Tirar do estoque' : 'Somar no estoque',
      });
      if (!sim) return;
    }
    const feitas = await chamar('estoque.ajustes.registrar', {
      // Sem escolha, o serviço devolve a mensagem no campo.
      motivo: motivo as MotivoAjuste,
      sentido: sentido ?? 'saida',
      observacao,
      itens: validos,
    });
    avisos.sucesso(sentido === 'saida' ? `${pecas(feitas)} fora do estoque.` : `${pecas(feitas)} no estoque.`);
    aoSalvar();
  };

  return (
    <Formulario
      aoSalvar={salvar}
      textoSalvar="Fazer ajuste"
      acoesNoPapel
      {...(itens.length > 0 || motivo || observacao ? { aoCancelar: aoLimpar, textoCancelar: 'Limpar' } : {})}
    >
      <Grupo titulo="Novo ajuste" nome="itens">
        <div ref={busca}>
          <BuscaPeca aoEscolher={acrescentar} rotulo="Procurar a peça" autoFocus />
        </div>
        {itens.length > 0 && (
          <table className="tabela estoque-sem-rotulo estoque-lancamento" aria-label="Peças do ajuste">
            <thead>
              <tr>
                <th scope="col">Peça</th>
                <th scope="col" className="direita">
                  Tem na loja
                </th>
                <th scope="col" className="estoque-coluna-numero">
                  Quantas
                </th>
                <th scope="col">
                  <span className="so-leitor">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {itens.map((i) => {
                const mudarQuantidade = (quantidade: number | null) => {
                  setItens((lista) => lista.map((x) => (x.peca.variacaoId === i.peca.variacaoId ? { ...x, quantidade } : x)));
                };
                return (
                  <tr key={i.peca.variacaoId}>
                    <th scope="row">
                      <LinhaDePeca
                        nome={i.peca.descricao}
                        detalhe={i.peca.referencia}
                        foto={i.peca.miniatura}
                        corHex={i.peca.corHex}
                        tamanho={i.peca.tamanhoNome}
                      />
                    </th>
                    <td className="direita">{i.peca.disponivel}</td>
                    <td className="estoque-coluna-numero">
                      <Contador rotulo={`Quantidade de ${i.peca.descricao}`} peca={i.peca.descricao} valor={i.quantidade} aoMudar={mudarQuantidade} />
                    </td>
                    <td className="direita">
                      <Botao
                        tipo="discreto"
                        aria-label={`Tirar ${i.peca.descricao} da lista`}
                        title="Tirar da lista"
                        onClick={() => {
                          setItens((lista) => lista.filter((x) => x.peca.variacaoId !== i.peca.variacaoId));
                        }}
                      >
                        <Icone nome="fechar" tamanho={18} />
                      </Botao>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="estoque-ajuste-motivo">
          <CampoSelecao<MotivoAjuste>
            rotulo="Motivo"
            nome="motivo"
            valor={motivo}
            aoMudar={(novo) => {
              mudar({ motivo: novo });
            }}
            ajuda={motivo ? AJUDA_MOTIVO[motivo] : undefined}
            opcoes={(Object.keys(MOTIVOS_AJUSTE) as MotivoAjuste[]).map((m) => ({
              valor: m,
              rotulo: m === 'correcao' ? 'Acerto de quantidade' : MOTIVOS_AJUSTE[m],
            }))}
          />
          {motivo !== null && !soSaida && (
            <CampoSelecao<'entrada' | 'saida'>
              rotulo="O que fazer"
              nome="sentido"
              valor={sentidoEscolhido}
              aoMudar={(novo) => {
                mudar({ sentido: novo });
              }}
              opcoes={[
                { valor: 'saida', rotulo: 'Tirar do estoque' },
                { valor: 'entrada', rotulo: 'Somar no estoque' },
              ]}
            />
          )}
          <CampoTexto
            rotulo="Explicação"
            nome="observacao"
            valor={observacao}
            aoMudar={(novo) => {
              mudar({ observacao: novo });
            }}
            dica="Ex.: mancha na gola"
          />
          <AcoesDoFormulario />
        </div>
      </Grupo>
    </Formulario>
  );
}
