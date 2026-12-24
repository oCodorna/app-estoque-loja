import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';
import { esquecerTudo } from '../src/tela/guardado';
import { usarRelogioDosEventos } from './relogio-dos-eventos';

if (typeof document !== 'undefined') {
  // Só o limite para desistir: findBy e waitFor seguem assim que a tela muda. Quem demora é o banco de verdade atrás dela, e o
  // padrão de 1 s é menor que uma gravação num computador ocupado.
  configure({ asyncUtilTimeout: 10_000 });
  usarRelogioDosEventos();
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
