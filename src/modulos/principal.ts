import type { ModuloPrincipal } from '../principal/registro';
import { cadastros } from './cadastros/principal';
import { comum } from './comum/principal';
import { configuracoes } from './configuracoes/principal';
import { estoque } from './estoque/principal';
import { relatorios } from './relatorios/principal';
import { rotinas } from './rotinas/principal';
import { vendas } from './vendas/principal';

export const modulos: ModuloPrincipal[] = [comum, cadastros, configuracoes, estoque, vendas, rotinas, relatorios];
