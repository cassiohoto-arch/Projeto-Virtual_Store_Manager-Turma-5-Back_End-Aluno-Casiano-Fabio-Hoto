// payment.ts
// Registro e consulta dos pagamentos dos pedidos.
//
// Regras do RF11 e do RF13:
//   - o valor pago deve ser igual ao total do pedido;
//   - cada pedido aceita apenas um pagamento;
//   - pedido cancelado nao pode ser pago.
//
// Registrar o pagamento mexe em duas tabelas: payments e orders.
// Por isso tudo acontece dentro de uma transacao.

import pool, { query } from "./database";
import { BusinessError, NewPayment, Payment, PaymentMethod } from "./types";

interface PaymentRow {
  id: number;
  order_id: number;
  method: PaymentMethod;
  // NUMERIC chega como texto pelo driver pg.
  amount: string;
  paid_at: Date;
}

function toPayment(row: PaymentRow): Payment {
  return {
    id: row.id,
    orderId: row.order_id,
    method: row.method,
    amount: Number(row.amount),
    paidAt: row.paid_at,
  };
}

// Converte reais em centavos, que sao inteiros.
// Comparar dinheiro em centavos evita o erro de ponto flutuante:
// 29.9 * 2 em JavaScript nao da 59.8, da 59.800000000000004.
function toCents(value: number): number {
  return Math.round(value * 100);
}

function formatMoney(value: number): string {
  return "R$ " + value.toFixed(2).replace(".", ",");
}

// ------------------------------------------------------------
// READ - pagamento de um pedido
// Devolve null quando o pedido ainda nao foi pago.
// ------------------------------------------------------------
export async function findPaymentByOrderId(
  orderId: number,
): Promise<Payment | null> {
  const rows = await query<PaymentRow>(
    `SELECT id, order_id, method, amount, paid_at
       FROM payments
      WHERE order_id = $1`,
    [orderId],
  );

  if (rows.length === 0) {
    return null;
  }

  return toPayment(rows[0]);
}

// ------------------------------------------------------------
// CREATE - registrar o pagamento de um pedido
//
// O SELECT ... FOR UPDATE trava a linha do pedido ate o COMMIT.
// Sem isso, duas tentativas simultaneas de pagamento poderiam
// passar juntas pela verificacao e gravar duas vezes.
// ------------------------------------------------------------
export async function payOrder(
  orderId: number,
  method: string,
  amount: number,
): Promise<Payment> {
  const input = new NewPayment(orderId, method, amount);
  input.validate();

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const orderRows = await client.query<{ status: string; total: string }>(
      `SELECT status, total
         FROM orders
        WHERE id = $1
          FOR UPDATE`,
      [orderId],
    );

    if (orderRows.rowCount === 0) {
      throw new BusinessError(`Pedido ${orderId} nao encontrado.`);
    }

    const order = orderRows.rows[0];

    // Pedido cancelado nao deve voltar a ter efeito por um pagamento.
    if (order.status === "CANCELLED") {
      throw new BusinessError(
        `O pedido ${orderId} esta cancelado e nao pode ser pago.`,
      );
    }

    if (order.status === "PAID") {
      throw new BusinessError(`O pedido ${orderId} ja esta pago.`);
    }

    // Segunda checagem:
    const existing = await client.query<{ id: number }>(
      `SELECT id FROM payments WHERE order_id = $1`,
      [orderId],
    );

    if (existing.rowCount !== null && existing.rowCount > 0) {
      throw new BusinessError(
        `O pedido ${orderId} ja possui pagamento registrado.`,
      );
    }

    const expected = toCents(Number(order.total));
    const informed = toCents(input.getAmount());

    if (informed !== expected) {
      throw new BusinessError(
        `O valor do pagamento precisa ser igual ao total do pedido: ` +
          `informado ${formatMoney(input.getAmount())}, ` +
          `total ${formatMoney(Number(order.total))}.`,
      );
    }

    const rows = await client.query<PaymentRow>(
      `INSERT INTO payments (order_id, method, amount)
            VALUES ($1, $2, $3)
         RETURNING id, order_id, method, amount, paid_at`,
      [orderId, input.getMethod(), input.getAmount()],
    );

    // O status do pedido acompanha o pagamento.
    await client.query(`UPDATE orders SET status = 'PAID' WHERE id = $1`, [
      orderId,
    ]);

    await client.query("COMMIT");

    return toPayment(rows.rows[0]);
  } catch (erro) {
    await client.query("ROLLBACK");
    throw erro;
  } finally {
    client.release();
  }
}

// ------------------------------------------------------------
// READ - todos os pagamentos registrados
// ------------------------------------------------------------
export async function listPayments(): Promise<Payment[]> {
  const rows = await query<PaymentRow>(
    `SELECT id, order_id, method, amount, paid_at
       FROM payments
   ORDER BY id DESC`,
  );

  return rows.map(toPayment);
}

// ------------------------------------------------------------
// RELATORIO - quanto entrou por forma de pagamento (RF18)
// ------------------------------------------------------------
export async function totalsByPaymentMethod(): Promise<
  { method: PaymentMethod; payments: number; total: number }[]
> {
  const rows = await query<{
    method: PaymentMethod;
    payments: number;
    total: string;
  }>(
    `SELECT method,
            COUNT(*)::int AS payments,
            COALESCE(SUM(amount), 0) AS total
       FROM payments
   GROUP BY method
   ORDER BY total DESC`,
  );

  return rows.map((row) => ({
    method: row.method,
    payments: row.payments,
    total: Number(row.total),
  }));
}
