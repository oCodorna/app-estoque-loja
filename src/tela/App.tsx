import { Component, useEffect, useState, type ReactNode } from 'react';
import { HashRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import type { SituacaoBackup } from '../compartilhado/backup';
import { CONFIG_PADRAO } from '../compartilhado/config-loja';
import type { SituacaoRelogio } from '../compartilhado/relogio';
import { TelaBackup } from '../modulos/configuracoes/tela/TelaBackup';
import { telas } from '../modulos/telas';
import { AvisoRelogio } from './AvisoRelogio';
import { AvisoFixo, Botao, Dialogo, EstadoVazio, Pagina, ProvedorAvisos, ProvedorConfirmacao, Simbolo } from './componentes';
import { Menu } from './componentes/Menu';
import { Procurar } from './componentes/Procurar';
import { useConsulta, useEvento } from './ponte';

export function App() {
  return (
    <ProvedorAvisos>
      <ProvedorConfirmacao>
        <HashRouter>
          <Moldura />
        </HashRouter>
      </ProvedorConfirmacao>
    </ProvedorAvisos>
  );
}

function Moldura() {
  const inicial = useConsulta('configuracoes.backup.situacao');
  const [recente, setRecente] = useState<SituacaoBackup | null>(null);
  const [fechando, setFechando] = useState(false);
  const [procurando, setProcurando] = useState(false);
  const relogioInicial = useConsulta('configuracoes.relogio.situacao');
  const [relogioRecente, setRelogioRecente] = useState<SituacaoRelogio | null>(null);
  const relogio = relogioRecente ?? relogioInicial.dados;
  const { pathname } = useLocation();
  // Ao abrir com data suspeita as telas esperam; com o programa em uso elas ficam montadas, para não perder o digitado.
  const [aberto, setAberto] = useState(false);
  if (!aberto && relogio?.problema === null) setAberto(true);
  const { dados: config, recarregar: relerLoja } = useConsulta('configuracoes.loja.ler');
  // O nome da loja é a marca do programa: ao sair de Dados da loja, a etiqueta do menu já mostra o novo.
  useEffect(relerLoja, [pathname, relerLoja]);
  useEvento('backup:situacao', setRecente);
  useEvento('relogio:situacao', setRelogioRecente);
  useEvento('programa:fechando', setFechando);

  if (!inicial.dados) return <Abrindo erro={inicial.erro} aoTentarDeNovo={inicial.recarregar} />;

  const problema = inicial.dados.problemaNosDados;
  if (problema) {
    return (
      <main className="conteudo conteudo-sozinho">
        <div className="abertura-com-problema">
          <Simbolo tamanho={56} />
          <AvisoFixo nivel="erro">Não foi possível abrir os dados da loja. {problema}</AvisoFixo>
        </div>
        <TelaBackup />
      </main>
    );
  }
  // Por cima, sem tirar as telas: se a pessoa voltar ao programa, o que estava digitado continua lá.
  const porCima = fechando ? (
    <Dialogo titulo="Fechando o programa" icone={{ nome: 'copiaOk', nivel: 'info' }} obrigatorio>
      <p role="alert">Guardando a cópia de segurança antes de fechar…</p>
      <span className="esperando" aria-hidden="true" />
    </Dialogo>
  ) : (
    relogio?.problema && <AvisoRelogio problema={relogio.problema} aoResolver={setRelogioRecente} />
  );
  if (!aberto) return porCima || <Abrindo erro={relogioInicial.erro} aoTentarDeNovo={relogioInicial.recarregar} />;
  const situacaoBackup = recente ?? inicial.dados.backup;
  const rotas = telas.flatMap((t) => t.rotas);
  return (
    <div className="moldura">
      {porCima}
      <a
        className="pular"
        href="#conteudo"
        onClick={(e) => {
          e.preventDefault(); // o endereço depois de # é da navegação
          document.getElementById('conteudo')?.focus();
        }}
      >
        Pular o menu
      </a>
      <Menu telas={telas} loja={config?.['loja.nome'] ?? CONFIG_PADRAO['loja.nome']} backup={situacaoBackup} aoProcurar={setProcurando} />
      <Procurar telas={telas} aberta={procurando} aoMudar={setProcurando} />
      <main id="conteudo" className="conteudo" tabIndex={-1}>
        <FaixaBackup situacao={situacaoBackup} />
        <BarreiraDeErro key={pathname}>
          <Routes>
            {rotas.map((r) => (
              <Route key={r.caminho} path={r.caminho} element={<r.componente />} />
            ))}
            <Route
              path="*"
              element={
                <Pagina titulo="Tela não encontrada">
                  <EstadoVazio titulo="Escolha uma opção no menu." />
                </Pagina>
              }
            />
          </Routes>
        </BarreiraDeErro>
      </main>
    </div>
  );
}

function Abrindo({ erro, aoTentarDeNovo }: { erro: string | null; aoTentarDeNovo: () => void }) {
  return (
    <div className="tela-cheia">
      <Simbolo tamanho={72} />
      {erro ? (
        <>
          <span role="alert">{erro}</span>
          <Botao tipo="principal" onClick={aoTentarDeNovo}>
            Tentar de novo
          </Botao>
        </>
      ) : (
        <>
          Abrindo…
          <span className="esperando" aria-hidden="true" />
        </>
      )}
    </div>
  );
}

/** Só a falha da cópia ocupa o alto de todas as telas. O resto fica no pé do menu e nos avisos do Início. */
function FaixaBackup({ situacao }: { situacao: SituacaoBackup }) {
  const navegar = useNavigate();
  const { pathname } = useLocation();
  if (situacao.nivel !== 'erro' || situacao.mensagem === null || pathname === '/configuracoes/backup') return null;
  return (
    <AvisoFixo
      nivel={situacao.nivel}
      acao={<Botao onClick={() => void navegar('/configuracoes/backup')}>Ver cópias de segurança</Botao>}
    >
      {situacao.mensagem}
    </AvisoFixo>
  );
}

/** Defeito numa tela não derruba o resto do programa. */
class BarreiraDeErro extends Component<{ children: ReactNode }, { falhou: boolean }> {
  override state = { falhou: false };
  static getDerivedStateFromError() {
    return { falhou: true };
  }
  override render() {
    if (!this.state.falhou) return this.props.children;
    return (
      <Pagina titulo="Esta tela teve um problema">
        <EstadoVazio
          titulo="Os dados já gravados estão salvos."
          acao={
            <Botao
              tipo="principal"
              onClick={() => {
                this.setState({ falhou: false });
              }}
            >
              Tentar de novo
            </Botao>
          }
        >
          Se acontecer outra vez, avise o suporte.
        </EstadoVazio>
      </Pagina>
    );
  }
}
