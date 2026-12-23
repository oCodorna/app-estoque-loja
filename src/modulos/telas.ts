import type { ModuloTela } from '../tela/modulo';
import { cadastros } from './cadastros/tela';
import { configuracoes } from './configuracoes/tela';
import { estoque } from './estoque/tela';
import { relatorios } from './relatorios/tela';
import { rotinas } from './rotinas/tela';
import { vendas } from './vendas/tela';

/** A ordem aqui é a ordem do menu. Módulos com o mesmo grupo aparecem juntos. */
export const telas: ModuloTela[] = [vendas, estoque, cadastros, rotinas, relatorios, configuracoes];
