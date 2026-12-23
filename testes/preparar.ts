import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { esquecerTudo } from '../src/tela/guardado';

if (typeof document !== 'undefined') {
  afterEach(() => {
    cleanup();
    esquecerTudo();
  });
  // Alguns ambientes de teste não têm as funções do <dialog>.
  const prototipo = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
  prototipo.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  prototipo.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
}
