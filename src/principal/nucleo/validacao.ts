/** Peças prontas para os esquemas de validação das operações, com mensagem em português. */
import { z } from 'zod';
import { diaValido } from '../../compartilhado/datas';

z.config(z.locales.pt());

export const id = z.number().int().positive();
export const idOpcional = id.nullish();
export const textoObrigatorio = (rotulo: string, maximo = 200) =>
  z
    .string()
    .trim()
    .min(1, `Preencha o campo ${rotulo}.`)
    .max(maximo, `O campo ${rotulo} aceita até ${maximo} letras.`);
/** Texto que pode ficar vazio; vazio vira null no banco. */
export const textoOpcional = z
  .string()
  .trim()
  .max(2000, 'Texto grande demais.')
  .nullish()
  .transform((t) => t || null);
export const centavos = z
  .number('Informe um valor em dinheiro.')
  .int('Informe um valor em dinheiro.')
  .min(0, 'O valor não pode ser negativo.')
  .max(100_000_000_00, 'Valor grande demais.');
export const centavosPositivos = centavos.min(1, 'O valor precisa ser maior que zero.');
export const quantidade = z
  .number('Informe a quantidade.')
  .int('A quantidade precisa ser um número inteiro.')
  .min(1, 'A quantidade precisa ser pelo menos 1.')
  .max(1_000_000, 'Quantidade grande demais.');
export const dia = z.string().refine(diaValido, 'Data inválida.');
export const nada = z.undefined();
export { z };
