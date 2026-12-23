import { useState } from 'react';
import { ROTULO_BACKUP, type CopiaDisponivel } from '../../../compartilhado/backup';
import { formatarMomento } from '../../../compartilhado/datas';
import { AvisoFixo, Botao, EstadoVazio, Pagina, Tabela, useAvisos, useConfirmar, type Coluna } from '../../../tela/componentes';
import { chamar, useConsulta, useEvento } from '../../../tela/ponte';

const formatarTamanho = (bytes: number) =>
  `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;

/** Também é a única tela que aparece quando os dados não abrem. */
export function TelaBackup() {
  const situacao = useConsulta('configuracoes.backup.situacao');
  const copias = useConsulta('configuracoes.backup.listar');
  const [ocupado, setOcupado] = useState<string | null>(null);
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
      window.location.hash = '#/configuracoes/backup';
      window.location.reload(); // toda tela aberta tinha dados antigos
    });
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
      window.location.hash = '#/';
      window.location.reload();
    });
  };

  const colunas: Coluna<CopiaDisponivel>[] = [
    { titulo: 'Data', conteudo: (c) => formatarMomento(c.criadaEm), ordenarPor: (c) => c.criadaEm },
    { titulo: 'Tipo', conteudo: (c) => ROTULO_BACKUP[c.tipo] },
    { titulo: 'Pasta', conteudo: (c) => c.pasta },
    { titulo: 'Tamanho', alinhar: 'direita', conteudo: (c) => formatarTamanho(c.tamanhoBytes) },
    {
      titulo: 'Ações',
      alinhar: 'direita',
      conteudo: (c) => (
        <Botao
          disabled={ocupado !== null}
          aria-label={`Restaurar cópia de ${formatarMomento(c.criadaEm)}`}
          onClick={() => void restaurar(c.caminho, formatarMomento(c.criadaEm))}
        >
          Restaurar
        </Botao>
      ),
    },
  ];
  const backup = situacao.dados?.backup;
  const dadosAbertos = situacao.dados?.problemaNosDados === null;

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
            Fazer cópia agora
          </Botao>
        )
      }
    >
      {ocupado && <AvisoFixo nivel="info">{ocupado} Não feche o programa.</AvisoFixo>}
      {backup && (
        <div className="cartao">
          <h2>Onde as cópias são guardadas</h2>
          {backup.mensagem && backup.nivel !== 'ok' && <AvisoFixo nivel={backup.nivel}>{backup.mensagem}</AvisoFixo>}
          <p>
            Última cópia: <strong>{backup.ultimoSucessoEm ? formatarMomento(backup.ultimoSucessoEm) : 'nenhuma ainda'}</strong>
          </p>
          <Tabela
            rotulo="Pastas das cópias"
            linhas={[backup.pastaLocal, ...backup.pastasExtras]}
            chave={(p) => p}
            colunas={[
              { titulo: 'Pasta', conteudo: (p) => p },
              {
                titulo: 'Última cópia',
                conteudo: (p) => {
                  const r = backup.ultimosResultados.find((x) => x.pasta === p);
                  return r ? (r.ok ? 'Certo' : `Falhou: ${r.mensagem}`) : 'Ainda não copiou';
                },
              },
              {
                titulo: 'Ações',
                alinhar: 'direita',
                conteudo: (p) =>
                  p === backup.pastaLocal ? (
                    'Neste computador'
                  ) : (
                    <Botao
                      tipo="discreto"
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
          {dadosAbertos && (
            <div>
              <Botao
                disabled={ocupado !== null}
                onClick={() =>
                  void fazer('Copiando para a pasta escolhida…', async () => {
                    const nova = await chamar('configuracoes.backup.adicionarPasta');
                    if (nova?.nivel === 'erro') avisos.erro(nova.mensagem ?? 'A cópia nessa pasta falhou.');
                    else if (nova) avisos.sucesso('Pasta adicionada e cópia feita.');
                    recarregar();
                  })
                }
              >
                Adicionar pendrive ou pasta
              </Botao>
            </div>
          )}
        </div>
      )}
      <h2>Restaurar uma cópia</h2>
      <Tabela
        rotulo="Cópias disponíveis"
        linhas={copias.dados}
        carregando={copias.carregando}
        colunas={colunas}
        chave={(c) => c.caminho}
        vazio={<EstadoVazio titulo="Nenhuma cópia encontrada.">Se ela está num pendrive, conecte-o e escolha o arquivo.</EstadoVazio>}
      />
      <div>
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
      </div>
      {situacao.dados?.podeComecarDoZero && (
        <div className="cartao">
          <h2>Não quer recuperar os dados?</h2>
          <p>Só se você apagou os dados de propósito e quer usar o programa como se fosse a primeira vez.</p>
          <div>
            <Botao disabled={ocupado !== null} onClick={() => void comecarDoZero()}>
              Começar uma loja nova, sem dados
            </Botao>
          </div>
        </div>
      )}
    </Pagina>
  );
}
