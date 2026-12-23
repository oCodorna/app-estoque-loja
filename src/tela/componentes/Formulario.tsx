import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ErroOperacao, mensagemDoErro } from '../ponte';
import { AvisoFixo } from './Avisos';
import { Botao } from './Botao';
import { ContextoErros } from './contexto-formulario';

/**
 * Formulário que grava por aoSalvar. Se chamar() lançar erro com campo, a mensagem aparece no Campo de mesmo
 * nome, que recebe o foco; sem campo, aparece no alto. Enter salva e o botão trava enquanto grava.
 */
export function Formulario({
  aoSalvar,
  aoCancelar,
  textoSalvar = 'Salvar',
  textoCancelar = 'Cancelar',
  children,
}: {
  aoSalvar: () => Promise<void>;
  aoCancelar?: () => void;
  textoSalvar?: string;
  /** Troque quando a própria ação for cancelar algo, para os dois botões não se confundirem. */
  textoCancelar?: string;
  children: ReactNode;
}) {
  const [erro, setErro] = useState<{ campo: string; mensagem: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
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
      <ContextoErros value={erro}>{children}</ContextoErros>
      <div className="acoes">
        {aoCancelar && <Botao onClick={aoCancelar}>{textoCancelar}</Botao>}
        <Botao tipo="principal" enviar disabled={salvando}>
          {salvando ? 'Salvando…' : textoSalvar}
        </Botao>
      </div>
    </form>
  );
}
