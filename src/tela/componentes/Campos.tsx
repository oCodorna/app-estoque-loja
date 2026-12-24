import { useContext, useId, type ReactNode, type Ref } from 'react';
import { ContextoInvalidos, useErroDoCampo } from './contexto-formulario';

interface PropsCampo {
  rotulo: string;
  /** Igual ao nome na entrada da operação, para o erro achar o campo. */
  nome?: string;
  ajuda?: string;
  erro?: string | null;
  /** Mensagem do texto que não é um valor. O Formulario não grava com ele, e só então a mostra (antes, passe também em `erro`). */
  invalido?: string | null;
}

/** Rótulo, ajuda e erro ligados ao controle para leitor de tela. Os outros campos são feitos com este. */
export function Campo({
  rotulo,
  nome,
  ajuda,
  erro,
  invalido,
  children,
}: PropsCampo & {
  children: (props: {
    id: string;
    name: string | undefined;
    'aria-invalid': boolean;
    'aria-describedby': string | undefined;
    'data-invalido': true | undefined;
  }) => ReactNode;
}) {
  const id = useId();
  const doFormulario = useErroDoCampo(nome);
  const tentouSalvar = useContext(ContextoInvalidos);
  const mensagem = (tentouSalvar ? invalido : null) ?? erro ?? doFormulario;
  const descricao = [ajuda ? `${id}-ajuda` : '', mensagem ? `${id}-erro` : ''].filter(Boolean).join(' ');
  return (
    <div className={mensagem ? 'campo campo-com-erro' : 'campo'}>
      <label htmlFor={id}>{rotulo}</label>
      {children({
        id,
        name: nome,
        'aria-invalid': Boolean(mensagem),
        'aria-describedby': descricao || undefined,
        'data-invalido': invalido ? true : undefined,
      })}
      {ajuda && (
        <small id={`${id}-ajuda`} className="campo-ajuda">
          {ajuda}
        </small>
      )}
      {mensagem && (
        <span id={`${id}-erro`} className="campo-erro" role="alert">
          {mensagem}
        </span>
      )}
    </div>
  );
}

interface PropsTexto extends PropsCampo {
  valor: string;
  aoMudar: (valor: string) => void;
  autoFocus?: boolean;
  desativado?: boolean;
  dica?: string;
}

export function CampoTexto({
  valor,
  aoMudar,
  autoFocus,
  desativado,
  dica,
  ref,
  ...campo
}: PropsTexto & { ref?: Ref<HTMLInputElement> }) {
  return (
    <Campo {...campo}>
      {(p) => (
        <input
          {...p}
          ref={ref}
          type="text"
          autoComplete="off"
          value={valor}
          autoFocus={autoFocus}
          disabled={desativado}
          placeholder={dica}
          onChange={(e) => {
            aoMudar(e.target.value);
          }}
        />
      )}
    </Campo>
  );
}

export function CampoTextoLongo({ valor, aoMudar, desativado, dica, ...campo }: PropsTexto) {
  return (
    <Campo {...campo}>
      {(p) => (
        <textarea
          {...p}
          rows={3}
          value={valor}
          disabled={desativado}
          placeholder={dica}
          onChange={(e) => {
            aoMudar(e.target.value);
          }}
        />
      )}
    </Campo>
  );
}

/** Número inteiro, zero ou maior. null = vazio. */
export function CampoNumero({
  valor,
  aoMudar,
  autoFocus,
  desativado,
  ...campo
}: PropsCampo & {
  valor: number | null;
  aoMudar: (valor: number | null) => void;
  autoFocus?: boolean;
  desativado?: boolean;
}) {
  return (
    <Campo {...campo}>
      {(p) => (
        <input
          {...p}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          className="numero"
          value={valor ?? ''}
          autoFocus={autoFocus}
          disabled={desativado}
          onFocus={(e) => {
            e.target.select();
          }}
          onChange={(e) => {
            const digitos = e.target.value.replace(/\D/g, '').slice(0, 9);
            aoMudar(digitos === '' ? null : Number(digitos));
          }}
        />
      )}
    </Campo>
  );
}

/** Dia no formato do banco, "2026-12-23". Vazio = "". */
export function CampoData({
  valor,
  aoMudar,
  desativado,
  ...campo
}: PropsCampo & { valor: string; aoMudar: (dia: string) => void; desativado?: boolean }) {
  return (
    <Campo {...campo}>
      {(p) => (
        <input
          {...p}
          type="date"
          value={valor}
          disabled={desativado}
          onChange={(e) => {
            aoMudar(e.target.value);
          }}
        />
      )}
    </Campo>
  );
}

export function CampoSelecao<V extends string | number>({
  valor,
  aoMudar,
  opcoes,
  vazio,
  desativado,
  ...campo
}: PropsCampo & {
  valor: V | null;
  aoMudar: (valor: V | null) => void;
  opcoes: readonly { valor: V; rotulo: string }[];
  /** Texto da opção sem escolha, ex.: "Sem categoria". Sem ele, a escolha é obrigatória. */
  vazio?: string;
  desativado?: boolean;
}) {
  return (
    <Campo {...campo}>
      {(p) => (
        <select
          {...p}
          value={valor === null ? '' : String(valor)}
          disabled={desativado}
          onChange={(e) => {
            aoMudar(opcoes.find((o) => String(o.valor) === e.target.value)?.valor ?? null);
          }}
        >
          {(vazio !== undefined || valor === null) && <option value="">{vazio ?? 'Escolha…'}</option>}
          {opcoes.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.rotulo}
            </option>
          ))}
        </select>
      )}
    </Campo>
  );
}

export function CampoCaixa({
  rotulo,
  marcado,
  aoMudar,
  desativado,
}: {
  rotulo: string;
  marcado: boolean;
  aoMudar: (marcado: boolean) => void;
  desativado?: boolean;
}) {
  return (
    <label className="campo-caixa">
      <input
        type="checkbox"
        checked={marcado}
        disabled={desativado}
        onChange={(e) => {
          aoMudar(e.target.checked);
        }}
      />
      {rotulo}
    </label>
  );
}
