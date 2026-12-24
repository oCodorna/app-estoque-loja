import { useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ErroOperacao, mensagemDoErro } from '../ponte';
import { AvisoFixo } from './Avisos';
import { Botao } from './Botao';
import { ContextoAcoes, ContextoErros, ContextoInvalidos, irAoValorInvalido } from './contexto-formulario';

/**
 * Formulário que grava por aoSalvar. Se chamar() lançar erro com campo, a mensagem aparece no Campo de mesmo
 * nome, que recebe o foco; sem campo, aparece no alto. Enter salva e o botão trava enquanto grava.
 * Com um valor em dinheiro ou em % que não dá para entender, não chama aoSalvar: o campo diz por quê e recebe o foco.
 *
 * Com `acoesNoPapel`, os botões não saem no fim: ponha <AcoesDoFormulario /> no `pe` do Papel. O resto continua igual.
 *   <Formulario aoSalvar={…} textoSalvar="Concluir entrada" acoesNoPapel>
 *     <ComPapel papel={<Papel rotulo="Conta" pe={<AcoesDoFormulario />}>…</Papel>}>…</ComPapel>
 *   </Formulario>
 */
export function Formulario({
  aoSalvar,
  aoCancelar,
  textoSalvar = 'Salvar',
  textoCancelar = 'Cancelar',
  acoesNoPapel = false,
  children,
}: {
  aoSalvar: () => Promise<void>;
  aoCancelar?: () => void;
  textoSalvar?: string;
  /** Troque quando a própria ação for cancelar algo, para os dois botões não se confundirem. */
  textoCancelar?: string;
  acoesNoPapel?: boolean;
  children: ReactNode;
}) {
  const [erro, setErro] = useState<{ campo: string; mensagem: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [invalidos, setInvalidos] = useState(false);
  const formulario = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!erro) return;
    if (erro.campo === '') {
      // Em formulário comprido a mensagem do alto ficaria fora da vista. (Ambiente de teste não tem scrollIntoView.)
      (formulario.current as Partial<HTMLFormElement> | null)?.scrollIntoView?.({ block: 'start' });
      return;
    }
    const campos = formulario.current?.querySelectorAll<HTMLElement>('[name]') ?? [];
    [...campos].find((c) => c.getAttribute('name') === erro.campo)?.focus();
  }, [erro]);

  const enviar = async (evento: FormEvent) => {
    evento.preventDefault();
    if (salvando) return;
    const invalido = irAoValorInvalido(formulario.current) !== null;
    setInvalidos(invalido);
    if (invalido) {
      setErro(null);
      return;
    }
    setSalvando(true);
    setErro(null);
    try {
      await aoSalvar();
    } catch (falha) {
      const campo = falha instanceof ErroOperacao ? (falha.campo ?? '') : '';
      const temCampo = [...(formulario.current?.querySelectorAll('[name]') ?? [])].some(
        (c) => c.getAttribute('name') === campo,
      );
      setErro({ campo: temCampo ? campo : '', mensagem: mensagemDoErro(falha) });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <form
      ref={formulario}
      className="formulario"
      noValidate
      onSubmit={(e) => {
        void enviar(e);
      }}
    >
      {erro?.campo === '' && <AvisoFixo nivel="erro">{erro.mensagem}</AvisoFixo>}
      <ContextoAcoes value={{ salvando, textoSalvar, textoCancelar, aoCancelar }}>
        <ContextoErros value={erro}>
          <ContextoInvalidos value={invalidos}>{children}</ContextoInvalidos>
        </ContextoErros>
        {!acoesNoPapel && <AcoesDoFormulario />}
      </ContextoAcoes>
    </form>
  );
}

/** Os botões do Formulario em volta. `children` são outras ações, entre desistir e salvar. */
export function AcoesDoFormulario({ children }: { children?: ReactNode }) {
  const acoes = useContext(ContextoAcoes);
  if (!acoes) throw new Error('AcoesDoFormulario precisa estar dentro de Formulario.');
  return (
    <div className="acoes">
      {acoes.aoCancelar && <Botao onClick={acoes.aoCancelar}>{acoes.textoCancelar}</Botao>}
      {children}
      <Botao tipo="principal" enviar disabled={acoes.salvando}>
        {acoes.salvando ? 'Salvando…' : acoes.textoSalvar}
      </Botao>
    </div>
  );
}
