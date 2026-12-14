// payment.ts
// Registro e consulta dos pagamentos dos pedidos.
// Grava em duas tabelas (payments e orders), por isso usa transacao.

import pool, { query } from "./database";
import { BusinessError, NewPayment, Payment, PaymentMethod } from "./types";

// Linha do pagamento devolvida pelo SELECT.
// amount vem como texto porque a coluna e NUMERIC(10,2).
interface PaymentRow {
  id: number;
  order_id: number;
  method: PaymentMethod;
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

// Pagamento de um pedido. Devolve null se ainda nao foi pago.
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

// Registra o pagamento de um pedido.
export async function payOrder(
  orderId: number,
  method: string,
  amount: number,
): Promise<Payment> {
  const novo = new NewPayment(orderId, method, amount);
  novo.validate();

  // pool.connect() reserva uma conexao.
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const pedidos = await client.query<{ status: string; total: string }>(
      `SELECT status, total FROM orders WHERE id = $1`,
      [orderId],
    );

    if (pedidos.rows.length === 0) {
      throw new BusinessError(`Pedido ${orderId} nao encontrado.`);
    }

    const pedido = pedidos.rows[0];

    if (pedido.status === "CANCELLED") {
      throw new BusinessError(
        `O pedido ${orderId} esta cancelado e nao pode ser pago.`,
      );
    }

    if (pedido.status === "PAID") {
      throw new BusinessError(`O pedido ${orderId} ja esta pago.`);
    }

    // Compara em centavos porque 29.9 * 2 em JavaScript da
    // 59.800000000000004, e a comparacao direta recusaria um
    // pagamento correto.
    const total = Number(pedido.total);

    if (Math.round(novo.getAmount() * 100) !== Math.round(total * 100)) {
      throw new BusinessError(
        `O valor do pagamento precisa ser igual ao total do pedido: ` +
          `informado ${novo.getAmount()}, total ${total}.`,
      );
    }

    const pagamentos = await client.query<PaymentRow>(
      `INSERT INTO payments (order_id, method, amount)
            VALUES ($1, $2, $3)
         RETURNING id, order_id, method, amount, paid_at`,
      [orderId, novo.getMethod(), novo.getAmount()],
    );

    // O status acompanha o pagamento.
    await client.query(`UPDATE orders SET status = 'PAID' WHERE id = $1`, [
      orderId,
    ]);

    await client.query("COMMIT");

    return toPayment(pagamentos.rows[0]);
  } catch (erro) {
    await client.query("ROLLBACK");
    throw erro;
  } finally {
    client.release();
  }
}

export async function listPayments(): Promise<Payment[]> {
  const rows = await query<PaymentRow>(
    `SELECT id, order_id, method, amount, paid_at
       FROM payments
   ORDER BY id DESC`,
  );

  const pagamentos: Payment[] = [];

  for (const row of rows) {
    pagamentos.push(toPayment(row));
  }

  return pagamentos;
}

// Quanto entrou por forma de pagamento.
// GROUP BY separa as contas por metodo; COUNT e SUM agregam.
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

  const resultado: {
    method: PaymentMethod;
    payments: number;
    total: number;
  }[] = [];

  for (const row of rows) {
    resultado.push({
      method: row.method,
      payments: row.payments,
      total: Number(row.total),
    });
  }

  return resultado;
}