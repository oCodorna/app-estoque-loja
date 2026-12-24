import { useState } from 'react';
import { ROTULO_BACKUP, type CopiaDisponivel, type SituacaoBackup } from '../../../compartilhado/backup';
import { formatarMomento } from '../../../compartilhado/datas';
import { AvisoFixo, Botao, EstadoVazio, Icone, Pagina, Situacao, Tabela, useAvisos, useConfirmar, type Coluna } from '../../../tela/componentes';
import { chamar, useConsulta, useEvento } from '../../../tela/ponte';
import './configuracoes.css';

/** As mais novas primeiro; o resto abre num clique. */
const COPIAS_A_VISTA = 5;

const formatarTamanho = (bytes: number) =>
  `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;

/** Recarrega tudo: toda tela aberta tinha dados antigos. */
function reabrirEm(endereco: string) {
  window.location.hash = endereco;
  window.location.reload();
}

/** Também é a única tela que aparece quando os dados não abrem. */
export function TelaBackup() {
  const situacao = useConsulta('configuracoes.backup.situacao');
  const copias = useConsulta('configuracoes.backup.listar');
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [todas, setTodas] = useState(false);
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const recarregar = () => {
    situacao.recarregar();
    copias.recarregar();
  };
  useEvento('backup:situacao', recarregar);

  const fazer = async (texto: string, acao: () => Promise<void>) => {
    setOcupado(texto);
    try {
      await acao();
    } catch (erro) {
      avisos.erro(erro);
    } finally {
      setOcupado(null);
    }
  };
  const restaurar = async (caminho: string, nome: string) => {
    const sim = await confirmar({
      titulo: 'Restaurar esta cópia?',
      mensagem: (
        <>
          <p>
            Os dados voltam a ser os de <strong>{nome}</strong>. Tudo que foi feito depois disso sai do programa.
          </p>
          <p>Antes de trocar, o programa guarda uma cópia de como está agora.</p>
        </>
      ),
      confirmar: 'Restaurar cópia',
      perigo: true,
    });
    if (!sim) return;
    await fazer('Restaurando a cópia…', async () => {
      await chamar('configuracoes.backup.restaurar', { caminho });
      reabrirEm('#/configuracoes/backup');
    });
  };

  const adicionar = async (entrada?: { pasta: string; assimMesmo: boolean }) => {
    const nova = await chamar('configuracoes.backup.adicionarPasta', entrada);
    if (nova?.restaurar) {
      await oferecerRestauracao(nova.restaurar);
      return;
    }
    if (nova?.nivel === 'erro') avisos.erro(nova.mensagem ?? 'A cópia nessa pasta falhou.');
    else if (nova) avisos.sucesso('Pasta adicionada e cópia feita.');
    recarregar();
  };
  /** A pasta escolhida já tem cópias, e a loja está vazia ou elas são de outro computador: quase sempre é um computador novo. */
  const oferecerRestauracao = async ({ caminho, pasta, criadaEm }: CopiaDisponivel) => {
    const restaurarAgora = await confirmar({
      titulo: 'Este lugar já tem cópias de uma loja',
      mensagem: (
        <>
          <p>
            A cópia mais recente com dados é de <strong>{formatarMomento(criadaEm)}</strong>, e não foi feita com os dados que estão abertos agora.
          </p>
          <p>
            Se você já usava o programa em outro computador, restaure a cópia para continuar de onde parou. O que foi cadastrado aqui
            sai do programa, mas fica guardado numa cópia.
          </p>
        </>
      ),
      confirmar: 'Restaurar esta cópia',
      cancelar: 'Não restaurar',
    });
    if (restaurarAgora) {
      await chamar('configuracoes.backup.restaurar', { caminho });
      // Se falhar, os dados já voltaram, e o aviso de cópia continua na tela pedindo o pendrive.
      await chamar('configuracoes.backup.adicionarPasta', { pasta, assimMesmo: true }).catch(() => undefined);
      reabrirEm('#/configuracoes/backup');
      return;
    }
    const comecar = await confirmar({
      titulo: 'Usar este lugar sem restaurar?',
      mensagem: 'As cópias dos dados que estão abertos agora ficam junto das antigas. Só faça isso se não precisa dos dados de lá.',
      confirmar: 'Usar assim mesmo',
    });
    if (comecar) await adicionar({ pasta, assimMesmo: true });
  };

  const comecarDoZero = async () => {
    const sim = await confirmar({
      titulo: 'Começar uma loja nova?',
      mensagem: 'O programa abre sem nenhum produto, venda ou cliente. As cópias de segurança continuam guardadas.',
      confirmar: 'Começar loja nova',
      perigo: true,
    });
    if (!sim) return;
    await fazer('Preparando a loja nova…', async () => {
      await chamar('configuracoes.backup.comecarDoZero');
      reabrirEm('#/');
    });
  };

  const backup = situacao.dados?.backup;
  const locais = backup ? [backup.pastaLocal, ...(backup.pastaReserva ? [backup.pastaReserva] : [])] : [];
  const ilegiveis = copias.dados?.ilegiveis ?? [];
  const dadosAbertos = situacao.dados?.problemaNosDados === null;
  // Os dados não abriram: a pessoa veio aqui para restaurar. Isso vem primeiro e nada fica recolhido.
  const semDados = situacao.dados !== undefined && !dadosAbertos;
  const lista = copias.dados?.copias;
  const corte = semDados || todas ? Infinity : COPIAS_A_VISTA;

  const colunas: Coluna<CopiaDisponivel>[] = [
    {
      titulo: 'Data',
      conteudo: (c) => (
        <>
          <b className="configuracoes-data">{formatarMomento(c.criadaEm) + (c.dataErrada ? ' (data errada)' : '')}</b>
          <small className="so-na-estreita secundario">{ROTULO_BACKUP[c.tipo]}</small>
        </>
      ),
      // Pôr em ordem só um pedaço da lista enganaria.
      ...((lista?.length ?? 0) <= corte ? { ordenarPor: (c: CopiaDisponivel) => c.criadaEm } : {}),
    },
    { titulo: 'Tipo', soNaLarga: true, conteudo: (c) => ROTULO_BACKUP[c.tipo] },
    { titulo: 'Pasta', conteudo: (c) => <span className="configuracoes-caminho">{c.pasta}</span> },
    { titulo: 'Tamanho', alinhar: 'direita', soNaLarga: true, conteudo: (c) => formatarTamanho(c.tamanhoBytes) },
    {
      titulo: 'Ações',
      alinhar: 'direita',
      conteudo: (c) => (
        <Botao
          tipo={semDados && c === lista?.[0] ? 'principal' : 'comum'}
          disabled={ocupado !== null}
          aria-label={`Restaurar cópia de ${formatarMomento(c.criadaEm)}`}
          onClick={() => void restaurar(c.caminho, formatarMomento(c.criadaEm))}
        >
          Restaurar
        </Botao>
      ),
    },
  ];

  const ondeFicam = backup && (
    <section className="configuracoes-parte" key="onde">
      <header>
        <h2>Onde as cópias são guardadas</h2>
        {dadosAbertos && (
          <Botao disabled={ocupado !== null} onClick={() => void fazer('Copiando para a pasta escolhida…', () => adicionar())}>
            <Icone nome="mais" /> Adicionar pendrive ou pasta
          </Botao>
        )}
      </header>
      <Tabela
        rotulo="Pastas das cópias"
        linhas={[...locais, ...backup.pastasExtras]}
        chave={(p) => p}
        colunas={[
          {
            titulo: 'Pasta',
            conteudo: (p) => (
              <span className="configuracoes-caminho">
                {p}
                {locais.includes(p) && <small>Neste computador</small>}
              </span>
            ),
          },
          { titulo: 'Última cópia', conteudo: (p) => <UltimaCopia backup={backup} pasta={p} /> },
          {
            titulo: 'Ações',
            alinhar: 'direita',
            conteudo: (p) =>
              !locais.includes(p) && (
                <Botao
                  tipo="discreto"
                  disabled={ocupado !== null}
                  aria-label={`Parar de copiar para ${p}`}
                  onClick={() =>
                    void fazer('Removendo a pasta…', async () => {
                      await chamar('configuracoes.backup.removerPasta', { pasta: p });
                      recarregar();
                    })
                  }
                >
                  Parar de copiar
                </Botao>
              ),
          },
        ]}
      />
    </section>
  );

  const restauracao = (
    <section className="configuracoes-parte" key="restaurar">
      <header>
        <h2>Restaurar uma cópia</h2>
        <Botao
          disabled={ocupado !== null}
          onClick={() =>
            void fazer('Aguardando o arquivo…', async () => {
              const arquivo = await chamar('configuracoes.backup.escolherArquivo');
              if (arquivo) await restaurar(arquivo.caminho, arquivo.nome);
            })
          }
        >
          Restaurar de outro arquivo
        </Botao>
      </header>
      {copias.erro && <AvisoFixo nivel="erro">Não deu para ler a lista de cópias. {copias.erro}</AvisoFixo>}
      {ilegiveis.length > 0 && (
        <AvisoFixo nivel="atencao">
          Não deu para ler {ilegiveis.length === 1 ? 'este arquivo' : 'estes arquivos'}: {ilegiveis.join(', ')}. Escolha outra cópia da lista.
        </AvisoFixo>
      )}
      <Tabela
        rotulo="Cópias disponíveis"
        linhas={lista?.slice(0, corte)}
        carregando={copias.carregando}
        colunas={colunas}
        chave={(c) => c.caminho}
        vazio={<EstadoVazio titulo="Nenhuma cópia encontrada.">Se ela está num pendrive, conecte-o e escolha o arquivo.</EstadoVazio>}
      />
      {lista && lista.length > corte && (
        <Botao tipo="discreto" className="configuracoes-mostrar-mais" onClick={() => { setTodas(true); }}>
          <Icone nome="baixo" tamanho={18} /> Mostrar mais ({lista.length - corte})
        </Botao>
      )}
    </section>
  );

  return (
    <Pagina
      titulo="Cópias de segurança"
      descricao="O programa copia os dados sozinho todo dia e ao fechar."
      acoes={
        dadosAbertos && (
          <Botao
            tipo="principal"
            disabled={ocupado !== null}
            onClick={() =>
              void fazer('Fazendo a cópia…', async () => {
                const nova = await chamar('configuracoes.backup.copiarAgora');
                if (nova.nivel === 'erro') avisos.erro(nova.mensagem ?? 'A cópia de segurança falhou.');
                else avisos.sucesso('Cópia de segurança feita.');
                recarregar();
              })
            }
          >
            <Icone nome="copiaOk" /> Fazer cópia agora
          </Botao>
        )
      }
    >
      {ocupado && <AvisoFixo nivel="info">{ocupado} Não feche o programa.</AvisoFixo>}
      {backup && <ComoEsta backup={backup} />}
      {semDados ? [restauracao, ondeFicam] : [ondeFicam, restauracao]}
      {situacao.dados?.podeComecarDoZero && (
        <section className="configuracoes-parte configuracoes-do-zero">
          <h2>Não quer recuperar os dados?</h2>
          <p>Só se você apagou os dados de propósito e quer usar o programa como se fosse a primeira vez.</p>
          <div>
            <Botao disabled={ocupado !== null} onClick={() => void comecarDoZero()}>
              Começar uma loja nova, sem dados
            </Botao>
          </div>
        </section>
      )}
    </Pagina>
  );
}

/** A resposta que a pessoa veio buscar: quando foi a última cópia e se há algo a resolver. */
function ComoEsta({ backup }: { backup: SituacaoBackup }) {
  return (
    <section className={`configuracoes-como-esta configuracoes-como-esta-${backup.nivel}`}>
      <Icone nome={backup.nivel === 'ok' ? 'copiaOk' : 'copiaAtencao'} tamanho={40} />
      <div>
        <p>
          Última cópia: <strong>{backup.ultimoSucessoEm ? formatarMomento(backup.ultimoSucessoEm) : 'nenhuma ainda'}</strong>
        </p>
        {backup.mensagem && backup.nivel !== 'ok' && <p role={backup.nivel === 'erro' ? 'alert' : 'status'}>{backup.mensagem}</p>}
      </div>
    </section>
  );
}

function UltimaCopia({ backup, pasta }: { backup: SituacaoBackup; pasta: string }) {
  const r = backup.ultimosResultados.find((x) => x.pasta === pasta);
  if (!r) return <span className="secundario">Ainda não copiou</span>;
  return (
    <span className="configuracoes-caminho">
      {r.ok ? <Situacao nivel="certo">Certo</Situacao> : <span className="configuracoes-falhou">Falhou: {r.mensagem}</span>}
      {r.antes && <small>(o Windows mudou o lugar; antes era {r.antes})</small>}
    </span>
  );
}
