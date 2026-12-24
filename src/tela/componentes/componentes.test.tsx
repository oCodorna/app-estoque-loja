// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Ponte } from '../../compartilhado/ponte';
import { chamar } from '../ponte';
import {
  Botao,
  CampoBusca,
  CampoDinheiro,
  CampoTexto,
  Formulario,
  ProvedorConfirmacao,
  Recolhido,
  SeletorGrade,
  Tabela,
  useConfirmar,
  type ValoresGrade,
} from '.';

const ponteFalsa = (chamarFalso: Ponte['chamar']) => {
  window.loja = { chamar: chamarFalso, ouvir: () => () => undefined };
};

describe('CampoDinheiro', () => {
  it('entrega centavos, formata ao sair e avisa valor que não entende', async () => {
    const aoMudar = vi.fn();
    function Teste() {
      const [valor, setValor] = useState<number | null>(null);
      return <CampoDinheiro rotulo="Preço" valor={valor} aoMudar={(v) => { aoMudar(v); setValor(v); }} />;
    }
    render(<Teste />);
    const campo = screen.getByLabelText<HTMLInputElement>('Preço');
    await userEvent.type(campo, '1234,5');
    expect(aoMudar).toHaveBeenLastCalledWith(123450);
    await userEvent.tab();
    expect(campo.value).toBe('1.234,50');
    await userEvent.clear(campo);
    await userEvent.type(campo, 'dez');
    await userEvent.tab();
    expect(aoMudar).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole('alert').textContent).toBe('Digite um valor como 19,90.');
  });

  it('valor posto pelo programa tira o texto errado; o zero que a tela guarda no lugar dele, não', async () => {
    function Teste() {
      const [valor, setValor] = useState(0);
      return (
        <>
          <CampoDinheiro rotulo="Preço" valor={valor} aoMudar={(v) => { setValor(v ?? 0); }} />
          <Botao onClick={() => { setValor(10000); }}>Usar 100</Botao>
        </>
      );
    }
    render(<Teste />);
    const campo = screen.getByLabelText<HTMLInputElement>('Preço');
    await userEvent.clear(campo);
    await userEvent.type(campo, '10,,5');
    await userEvent.tab();
    expect(campo.value).toBe('10,,5');
    expect(screen.getByRole('alert')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Usar 100' }));
    expect(campo.value).toBe('100,00');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('Tabela', () => {
  it('busca sem acento e abre com o teclado', async () => {
    const aoAbrir = vi.fn();
    render(
      <Tabela
        rotulo="Produtos"
        linhas={['Calça', 'Blusa', 'Calcinha']}
        chave={(l) => l}
        colunas={[{ titulo: 'Nome', conteudo: (l) => l, ordenarPor: (l) => l }]}
        textoBusca={(l) => l}
        aoAbrir={aoAbrir}
      />,
    );
    await userEvent.type(screen.getByRole('searchbox'), 'calc');
    expect(screen.queryByText('Blusa')).toBeNull();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(aoAbrir).toHaveBeenCalledWith('Calcinha');
    await userEvent.type(screen.getByRole('searchbox'), 'xyz');
    expect(screen.getByText(/Nada encontrado/)).toBeTruthy();
  });
});

describe('SeletorGrade', () => {
  it('soma, anda com as setas e pula célula que não existe', async () => {
    let atual: ValoresGrade = {};
    function Teste() {
      const [valores, setValores] = useState<ValoresGrade>({});
      atual = valores;
      return (
        <SeletorGrade
          rotulo="Grade"
          cores={[{ id: 2, nome: 'Preto' }]}
          tamanhos={[{ id: 3, nome: 'P' }, { id: 4, nome: 'M' }, { id: 5, nome: 'G' }]}
          valores={valores}
          aoMudar={setValores}
          existe={(_cor, tamanho) => tamanho !== 4}
        />
      );
    }
    render(<Teste />);
    await userEvent.type(screen.getByLabelText('Preto, tamanho P'), '3');
    await userEvent.keyboard('{ArrowRight}2');
    expect(atual).toEqual({ '2:3': 3, '2:5': 2 });
    expect(within(screen.getByRole('table')).getAllByText('5').length).toBeGreaterThan(0);
    await userEvent.clear(screen.getByLabelText('Preto, tamanho P'));
    expect(atual).toEqual({ '2:5': 2 });
  });
});

describe('Formulario', () => {
  it('troca o nome do botão que desiste, sem gravar', async () => {
    const aoSalvar = vi.fn(async () => undefined);
    const aoCancelar = vi.fn();
    render(
      <Formulario aoSalvar={aoSalvar} aoCancelar={aoCancelar} textoSalvar="Cancelar a venda" textoCancelar="Voltar">
        {null}
      </Formulario>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(aoCancelar).toHaveBeenCalledOnce();
    expect(aoSalvar).not.toHaveBeenCalled();
  });

  it('mostra o erro do processo principal no campo certo e põe o foco nele', async () => {
    ponteFalsa(async () => ({ ok: false, erro: { codigo: 'conflito', mensagem: 'Já existe.', campo: 'nome' } }));
    render(
      <Formulario aoSalvar={async () => { await chamar('cadastros.itens.salvar', { lista: 'marcas', nome: 'A' }); }}>
        <CampoTexto rotulo="Nome" nome="nome" valor="A" aoMudar={() => undefined} />
      </Formulario>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Já existe.');
    await waitFor(() => { expect(document.activeElement).toBe(screen.getByLabelText('Nome')); });
  });

  it('valor em dinheiro que não é valor não é gravado: o campo diz por quê e recebe o cursor, mesmo numa parte fechada', async () => {
    const aoSalvar = vi.fn(async () => undefined);
    function Teste() {
      const [valor, setValor] = useState<number | null>(null);
      return (
        <Formulario aoSalvar={aoSalvar}>
          <CampoTexto rotulo="Motivo" valor="" aoMudar={() => undefined} />
          <Recolhido titulo="Mais">
            <CampoDinheiro rotulo="Juros" valor={valor} aoMudar={setValor} />
          </Recolhido>
        </Formulario>
      );
    }
    render(<Teste />);
    const campo = screen.getByLabelText<HTMLInputElement>('Juros');
    const parte = campo.closest('details');
    if (parte) parte.open = true;
    await userEvent.type(campo, '10,,5{Enter}');
    expect(screen.getByRole('alert').textContent).toBe('Digite um valor como 19,90.');
    if (parte) parte.open = false;
    screen.getByLabelText('Motivo').focus();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(aoSalvar).not.toHaveBeenCalled();
    expect(parte?.open).toBe(true);
    expect(document.activeElement).toBe(campo);
    expect(campo.value).toBe('10,,5');
    // Vazio continua valendo.
    await userEvent.clear(campo);
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.type(campo, '{Enter}');
    expect(aoSalvar).toHaveBeenCalledOnce();
  });

  it('erro sem campo aparece no alto e rola até ele', async () => {
    const rolar = vi.fn();
    HTMLElement.prototype.scrollIntoView = rolar;
    ponteFalsa(async () => ({ ok: false, erro: { codigo: 'conflito', mensagem: 'Nada foi gravado.' } }));
    render(
      <Formulario aoSalvar={async () => { await chamar('cadastros.itens.salvar', { lista: 'marcas', nome: 'A' }); }}>
        <CampoTexto rotulo="Nome" nome="nome" valor="A" aoMudar={() => undefined} />
      </Formulario>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Nada foi gravado.');
    expect(rolar).toHaveBeenCalled();
  });
});

describe('confirmação', () => {
  it('começa no botão que não faz nada e Esc responde não', async () => {
    const resposta = vi.fn();
    function Teste() {
      const confirmar = useConfirmar();
      return (
        <Botao onClick={() => void confirmar({ titulo: 'Cancelar venda?', mensagem: 'x', confirmar: 'Cancelar venda' }).then(resposta)}>
          Abrir
        </Botao>
      );
    }
    render(<ProvedorConfirmacao><Teste /></ProvedorConfirmacao>);
    await userEvent.click(screen.getByText('Abrir'));
    const dialogo = screen.getByRole('dialog');
    expect(document.activeElement?.textContent).toBe('Voltar');
    fireEvent(dialogo, new Event('cancel', { cancelable: true }));
    await waitFor(() => { expect(resposta).toHaveBeenCalledWith(false); });
    await userEvent.click(screen.getByText('Abrir'));
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar venda' }));
    await waitFor(() => { expect(resposta).toHaveBeenLastCalledWith(true); });
  });
});

describe('CampoBusca', () => {
  it('sem nada encontrado, o cadastro fica dentro da lista, uma vez só, por clique ou Enter', async () => {
    const aoPedir = vi.fn();
    render(
      <CampoBusca
        rotulo="Cliente"
        buscar={() => Promise.resolve([] as string[])}
        chave={(i) => i}
        mostrar={(i) => i}
        aoEscolher={() => undefined}
        novo={{ rotulo: 'Cadastrar cliente novo', aoPedir }}
      />,
    );
    const campo = screen.getByLabelText('Cliente');
    await userEvent.type(campo, 'Josefa');
    const aviso = await screen.findByText('Nada encontrado.');
    const botao = screen.getByRole('button', { name: 'Cadastrar cliente novo' });
    expect(aviso.parentElement?.contains(botao)).toBe(true);
    await userEvent.click(botao);
    expect(aoPedir).toHaveBeenLastCalledWith('Josefa');
    expect(screen.queryByText('Nada encontrado.')).toBeNull();
    expect(document.activeElement).toBe(campo);
    await userEvent.keyboard('{Enter}');
    await screen.findByText('Nada encontrado.');
    await userEvent.keyboard('{Enter}');
    expect(aoPedir).toHaveBeenCalledTimes(2);
  });

  it('leitor de código de barras: digita, manda Enter e a peça única é escolhida', async () => {
    const aoEscolher = vi.fn();
    const buscar = vi.fn(async (texto: string) => (texto === '789' ? ['Saia'] : ['Saia', 'Blusa']));
    render(<CampoBusca rotulo="Peça" buscar={buscar} chave={(i) => i} mostrar={(i) => i} aoEscolher={aoEscolher} />);
    const campo = screen.getByRole<HTMLInputElement>('combobox');
    await userEvent.type(campo, '789{Enter}');
    await waitFor(() => { expect(aoEscolher).toHaveBeenCalledWith('Saia'); });
    expect(campo.value).toBe('');
    await userEvent.type(campo, 'a');
    await screen.findByText('Blusa');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(aoEscolher).toHaveBeenLastCalledWith('Blusa');
  });

  it('com aoLerCodigo, duas leituras seguidas não se misturam', async () => {
    const lidos: string[] = [];
    render(
      <CampoBusca
        rotulo="Peça"
        buscar={() => new Promise<string[]>(() => undefined)}
        chave={(i) => i}
        mostrar={(i) => i}
        aoEscolher={vi.fn()}
        aoLerCodigo={(c) => lidos.push(c)}
      />,
    );
    const campo = screen.getByRole<HTMLInputElement>('combobox');
    await userEvent.type(campo, '2000000000015{Enter}2000000000022{Enter}');
    expect(lidos).toEqual(['2000000000015', '2000000000022']);
    expect(campo.value).toBe('');
  });

  it('com aoLerCodigo, referência só de números ainda deixa escolher na lista com o teclado', async () => {
    const aoEscolher = vi.fn();
    const aoLerCodigo = vi.fn();
    render(
      <CampoBusca
        rotulo="Peça"
        // Só responde ao texto inteiro: digitando devagar, a lista de um pedaço apareceria antes da hora.
        buscar={async (texto) => (texto === '123456' ? ['Saia P', 'Saia M'] : [])}
        chave={(i) => i}
        mostrar={(i) => i}
        aoEscolher={aoEscolher}
        aoLerCodigo={aoLerCodigo}
      />,
    );
    await userEvent.type(screen.getByRole('combobox'), '123456');
    await screen.findByText('Saia M');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(aoEscolher).toHaveBeenCalledWith('Saia M');
    expect(aoLerCodigo).not.toHaveBeenCalled();
  });
});
