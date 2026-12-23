import type { ButtonHTMLAttributes, Ref } from 'react';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** principal: a ação da tela (uma só). perigo: apaga ou cancela. */
  tipo?: 'principal' | 'comum' | 'perigo' | 'discreto';
  enviar?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Botao({ tipo = 'comum', enviar = false, className = '', ...resto }: Props) {
  return <button type={enviar ? 'submit' : 'button'} className={`botao botao-${tipo} ${className}`} {...resto} />;
}
