// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { DialogoPagamento } from './DialogoPagamento';

it('dinheiro entregue menor que o valor: a mensagem ensina a dividir o pagamento', async () => {
  const aoConcluir = vi.fn(async () => undefined);
  render(
    <DialogoPagamento
      titulo="Receber"
      totalCentavos={10000}
      cliente={null}
      linhas={[{ id: 1, forma: 'dinheiro', valor: 10000, entregue: 5000, parcelas: 1, vencimento: '2027-01-23' }]}
      aoMudar={vi.fn()}
      aoFechar={vi.fn()}
      aoConcluir={aoConcluir}
    />,
  );
  await userEvent.click(screen.getByRole('button', { name: /Concluir/ }));
  expect(screen.getByRole('alert').textContent).toMatch(/diminua o "Valor a pagar em dinheiro" e escolha a outra forma/);
  expect(aoConcluir).not.toHaveBeenCalled();
});
