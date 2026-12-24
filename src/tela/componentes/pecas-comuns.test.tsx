// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ErroOperacao } from '../ponte';
import {
  AcoesDoFormulario, BarraPresa, CampoTexto, ComPapel, Dados, Dialogo, Dica, EstadoErro, Formulario, LinhaDePeca, Miniatura, Numeros, Papel, Passos, Recolhido, Regua, Situacao, Tabela,
  TotalDoPapel, Trocador,
} from '.';

describe('Papel', () => {
  it('no formulário, os botões vão para o pé do papel e Enter continua salvando', async () => {
    const aoSalvar = vi.fn(async () => undefined);
    const aoCancelar = vi.fn();
    render(
      <Formulario aoSalvar={aoSalvar} aoCancelar={aoCancelar} textoSalvar="Concluir" acoesNoPapel>
        <ComPapel topo={<p>busca</p>} papel={<Papel rotulo="Conta" pe={<><TotalDoPapel rotulo="Total">R$ 10,00</TotalDoPapel><AcoesDoFormulario /></>}>miolo</Papel>}>
          <CampoTexto rotulo="Nota" valor="" aoMudar={() => undefined} />
        </ComPapel>
      </Formulario>,
    );
    const papel = screen.getByRole('complementary', { name: 'Conta' });
    expect(screen.getAllByRole('button', { name: 'Concluir' })).toEqual([within(papel).getByRole('button', { name: 'Concluir' })]);
    expect(within(papel).getByText('R$ 10,00')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Nota'), '{Enter}');
    await waitFor(() => { expect(aoSalvar).toHaveBeenCalledOnce(); });
    await userEvent.click(within(papel).getByRole('button', { name: 'Cancelar' }));
    expect(aoCancelar).toHaveBeenCalledOnce();
  });
});

describe('Recolhido', () => {
  it('abre sozinho e recebe o foco quando o erro é num campo de dentro', async () => {
    render(
      <Formulario aoSalvar={() => Promise.reject(new ErroOperacao({ codigo: 'validacao', mensagem: 'CPF inválido.', campo: 'cpf' }))}>
        <Recolhido titulo="Mais dados" resumo="CPF"><CampoTexto rotulo="CPF" nome="cpf" valor="" aoMudar={() => undefined} /></Recolhido>
        <Recolhido titulo="Outros"><CampoTexto rotulo="E-mail" nome="email" valor="" aoMudar={() => undefined} /></Recolhido>
      </Formulario>,
    );
    const aberta = (titulo: string) => screen.getByText(titulo).closest('details')?.open;
    expect(aberta('Mais dados')).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => { expect(document.activeElement).toBe(screen.getByLabelText('CPF')); });
    expect(aberta('Mais dados')).toBe(true);
    expect(aberta('Outros')).toBe(false);
  });
});

describe('Trocador', () => {
  it('marca o escolhido e avisa a troca, também pelo teclado', async () => {
    const aoMudar = vi.fn();
    render(<Trocador rotulo="Mostrar" valor="a" aoMudar={aoMudar} opcoes={[{ valor: 'a', rotulo: 'Atrasadas', detalhe: '2 contas' }, { valor: 'p', rotulo: 'Já pagas' }]} />);
    const grupo = screen.getByRole('group', { name: 'Mostrar' });
    expect(within(grupo).getByRole('button', { pressed: true }).textContent).toBe('Atrasadas2 contas');
    screen.getByRole('button', { name: 'Já pagas' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(aoMudar).toHaveBeenCalledWith('p');
  });
});

describe('Tabela', () => {
  it('título na linha da busca, e a coluna que some em tela estreita leva a classe no título e nas linhas', () => {
    render(
      <Tabela rotulo="Peças" titulo="Quais peças" linhas={['Saia']} chave={(l) => l} textoBusca={(l) => l}
        colunas={[{ titulo: 'Nome', conteudo: (l) => l }, { titulo: 'Marca', soNaLarga: true, alinhar: 'direita', conteudo: () => 'Trama' }]} />,
    );
    expect(screen.getByRole('heading', { name: 'Quais peças' }).parentElement).toBe(screen.getByRole('searchbox').parentElement);
    expect(screen.getByRole('columnheader', { name: 'Marca' }).className).toBe('direita so-na-larga');
    expect(screen.getByText('Trama').className).toBe('direita so-na-larga');
    expect(screen.getByText('Saia').className).toBe('');
  });
});

describe('peças que só mostram', () => {
  it('números, dados, passos, linha de peça, situação e barra', () => {
    render(
      <>
        <Numeros itens={[{ rotulo: 'Deve', valor: 'R$ 5,00', alerta: true, detalhe: '1 parcela' }, { rotulo: 'Crédito', valor: 'R$ 0,00', dica: 'Vale na próxima compra.' }]} />
        <Dados itens={[['Telefone', '9000']]} />
        <Passos passos={[{ titulo: 'Baixar', feito: true }, { titulo: 'Escolher', feito: false }, { titulo: 'Conferir', feito: false }]} />
        <LinhaDePeca nome="Saia" detalhe="REF1" aoLado={<Situacao nivel="erro">Atrasada</Situacao>} />
        <BarraPresa>3 marcados</BarraPresa>
      </>,
    );
    expect(screen.getByText('R$ 5,00').className).toContain('numeros-alerta');
    expect(screen.getByRole('button', { name: 'O que é: Crédito' })).toBeTruthy();
    expect(screen.getByText('9000').tagName).toBe('DD');
    expect(screen.getAllByRole('listitem').map((p) => p.getAttribute('aria-current'))).toEqual([null, 'step', null]);
    expect(screen.getByText('Atrasada').className).toBe('situacao situacao-erro');
    expect(screen.getByText('REF1')).toBeTruthy();
    expect(screen.getByText('3 marcados')).toBeTruthy();
  });

  it('régua: sem quantidade mostra só os nomes; com falta numa cor, diz isso', () => {
    render(<><Regua rotulo="Nomes" tamanhos={[{ nome: 'P' }]} /><Regua rotulo="Saldo" tamanhos={[{ nome: 'M', quantidade: 9, faltaEmCor: true }, { nome: 'G', quantidade: 0 }]} /></>);
    expect(screen.getByRole('list', { name: 'Nomes' }).textContent).toBe('P');
    expect(screen.getByRole('list', { name: 'Saldo' }).textContent).toBe('M9Falta em alguma corG0');
  });
});

describe('Dica', () => {
  const texto = () => screen.getByRole('tooltip', { hidden: true });
  it('está ligada ao botão; clique prende, clique de novo ou Esc fecha', async () => {
    render(<Dica sobre="Ticket médio">Valor de cada venda</Dica>);
    const botao = screen.getByRole('button', { name: 'O que é: Ticket médio' });
    expect(botao.getAttribute('aria-describedby')).toBe(texto().id);
    const caixa = botao.parentElement;
    await userEvent.click(botao);
    expect(caixa?.className).toContain('dica-aberta');
    await userEvent.click(botao);
    expect(caixa?.className).toContain('dica-fechada');
    await userEvent.click(botao);
    await userEvent.keyboard('{Escape}');
    expect(caixa?.className).toContain('dica-fechada');
    await userEvent.click(botao);
    await userEvent.click(document.body);
    expect(caixa?.className).toBe('dica');
  });
});

describe('Dialogo', () => {
  it('o foco vai para quem pediu, mesmo que o navegador já o tenha posto no primeiro botão', () => {
    const antes = HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; this.querySelector('button')?.focus(); };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    render(<Dialogo titulo="Confira" obrigatorio><button>A data está certa</button><button data-foco>Já acertei</button></Dialogo>);
    expect(document.activeElement?.textContent).toBe('Já acertei');
    HTMLDialogElement.prototype.showModal = antes;
  });
});

describe('Estados', () => {
  it('erro oferece tentar de novo', async () => {
    const deNovo = vi.fn();
    render(<EstadoErro aoTentarDeNovo={deNovo}>Os dados não responderam.</EstadoErro>);
    expect(screen.getByRole('alert').textContent).toContain('Os dados não responderam.');
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(deNovo).toHaveBeenCalledOnce();
  });
  it('a busca da tabela já está lá enquanto carrega, para a tela não pular', () => {
    render(<Tabela rotulo="Produtos" linhas={undefined} carregando textoBusca={() => ''} colunas={[]} chave={() => 1} />);
    expect(screen.getByRole('searchbox', { name: 'Buscar em Produtos' })).toBeTruthy();
    expect(screen.getByText('Carregando…')).toBeTruthy();
  });
});

describe('Desenhos', () => {
  it('estampa sai do nome da peça; tecido liso não tem', () => {
    const { container, rerender } = render(<Miniatura nome="Vestido midi floral" corHex="#ffffff" />);
    expect(container.querySelector('pattern')).not.toBeNull();
    rerender(<Miniatura nome="Vestido midi" corHex="#ffffff" />);
    expect(container.querySelector('pattern')).toBeNull();
  });
});
