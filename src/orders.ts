// orders.ts
// Criacao, consulta e cancelamento de pedidos.
//
// Este modulo usa transacao porque grava em varias tabelas.
// Criar pedido mexe em orders, order_items e inventory.

import pool, { query } from "./database";
import {
  BusinessError,
  NewOrderItem,
  Order,
  OrderItem,
  OrderItemInput,
  OrderStatus,
} from "./types";

// ------------------------------------------------------------
// Formato das linhas devolvidas pelo banco
// ------------------------------------------------------------
interface OrderRow {
  id: number;
  customer_id: number;
  customer_name: string;
  status: OrderStatus;
  total: string;
  created_at: Date;
}

interface OrderItemRow {
  id: number;
  order_id: number;
  product_id: number;
  product_name: string;
  quantity: number;
  unit_price: string;
}

// Consulta base dos pedidos.
// INNER JOIN em customers: todo pedido tem cliente, garantido pela FK.
const SELECT_ORDER = `
  SELECT o.id,
         o.customer_id,
         c.name AS customer_name,
         o.status,
         o.total,
         o.created_at
    FROM orders o
    JOIN customers c ON c.id = o.customer_id
`;

// Arredonda em duas casas, igual ao NUMERIC(10,2) do banco.
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function toOrderItem(row: OrderItemRow): OrderItem {
  const unitPrice = Number(row.unit_price);

  return {
    id: row.id,
    orderId: row.order_id,
    productId: row.product_id,
    productName: row.product_name,
    quantity: row.quantity,
    unitPrice: unitPrice,
    subtotal: round2(unitPrice * row.quantity),
  };
}

// ------------------------------------------------------------
// Carrega os itens de um pedido.
// ------------------------------------------------------------
async function loadItems(orderId: number): Promise<OrderItem[]> {
  const rows = await query<OrderItemRow>(
    `SELECT oi.id,
            oi.order_id,
            oi.product_id,
            p.name AS product_name,
            oi.quantity,
            oi.unit_price
       FROM order_items oi
       JOIN products p ON p.id = oi.product_id
      WHERE oi.order_id = $1
   ORDER BY oi.id`,
    [orderId],
  );

  return rows.map(toOrderItem);
}

async function mountOrder(row: OrderRow): Promise<Order> {
  return {
    id: row.id,
    customerId: row.customer_id,
    customerName: row.customer_name,
    status: row.status,
    total: Number(row.total),
    createdAt: row.created_at,
    items: await loadItems(row.id),
  };
}

// ------------------------------------------------------------
// CREATE - registrar um pedido
// ------------------------------------------------------------
export async function createOrder(
  customerId: number,
  items: OrderItemInput[],
): Promise<Order> {
  if (items.length === 0) {
    throw new BusinessError("O pedido precisa ter pelo menos um item.");
  }

  // Consolida itens repetidos do mesmo produto.
    const consolidated = new Map<number, number>();

  for (const item of items) {
    const validated = new NewOrderItem(item.productId, item.quantity);
    validated.validate();

    const productId = validated.getProductId();
    const current = consolidated.get(productId) ?? 0;
    consolidated.set(productId, current + validated.getQuantity());
  }

  // pool.connect() reserva UMA conexao.
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const customer = await client.query<{ id: number }>(
      `SELECT id FROM customers WHERE id = $1`,
      [customerId],
    );

    if (customer.rowCount === 0) {
      throw new BusinessError(`Cliente ${customerId} nao encontrado.`);
    }

    const prepared: { productId: number; quantity: number; unitPrice: number }[] = [];

    for (const [productId, quantity] of consolidated) {
      const productRows = await client.query<{ name: string; price: string }>(
        `SELECT name, price FROM products WHERE id = $1`,
        [productId],
      );

      if (productRows.rowCount === 0) {
        throw new BusinessError(`Produto ${productId} nao encontrado.`);
      }

      const product = productRows.rows[0];

      // A trava contra estoque negativo: o AND quantity >= $2 
            const stockRows = await client.query<{ quantity: number }>(
        `UPDATE inventory
            SET quantity   = quantity - $2,
                updated_at = NOW()
          WHERE product_id = $1
            AND quantity >= $2
      RETURNING quantity`,
        [productId, quantity],
      );

      if (stockRows.rowCount === 0) {
        const stockRows = await client.query<{ quantity: number }>(
          `SELECT COALESCE(quantity, 0)::int AS quantity
             FROM inventory
            WHERE product_id = $1`,
          [productId],
        );

        const available =
          stockRows.rows.length > 0 ? stockRows.rows[0].quantity : 0;

        throw new BusinessError(
          `Estoque insuficiente para "${product.name}": ` +
            `disponivel ${available}, solicitado ${quantity}.`,
        );
      }

      prepared.push({
        productId: productId,
        quantity: quantity,
        unitPrice: Number(product.price),
      });
    }

    const total = round2(
      prepared.reduce(
        (sum, item) => sum + round2(item.unitPrice * item.quantity),
        0,
      ),
    );

    const orderRows = await client.query<{ id: number }>(
      `INSERT INTO orders (customer_id, status, total)
            VALUES ($1, 'OPEN', $2)
         RETURNING id`,
      [customerId, total],
    );

    const orderId = orderRows.rows[0].id;

    for (const item of prepared) {
      await client.query(
        `INSERT INTO order_items (order_id, product_id, quantity, unit_price)
              VALUES ($1, $2, $3, $4)`,
        [orderId, item.productId, item.quantity, item.unitPrice],
      );
    }

        await client.query("COMMIT");

    const created = await findOrderById(orderId);

    if (created === null) {
      throw new BusinessError(
        `Pedido ${orderId} nao encontrado apos a criacao.`,
      );
    }

    return created;
  } catch (erro) {
        await client.query("ROLLBACK");
        throw erro;
  } finally {
       client.release();
  }
}

// ------------------------------------------------------------
// READ - buscar pedido pelo id, com os itens
// ------------------------------------------------------------
export async function findOrderById(id: number): Promise<Order | null> {
  const rows = await query<OrderRow>(
    `${SELECT_ORDER}
  WHERE o.id = $1`,
    [id],
  );

  if (rows.length === 0) {
    return null;
  }

  return mountOrder(rows[0]);
}

// ------------------------------------------------------------
// READ - listar todos os pedidos (RF12)
// ------------------------------------------------------------
export async function listOrders(): Promise<Order[]> {
  const rows = await query<OrderRow>(
    `${SELECT_ORDER}
  ORDER BY o.id DESC`,
  );

  return Promise.all(rows.map(mountOrder));
}

// ------------------------------------------------------------
// READ - pedidos de um cliente especifico (RF12)
// ------------------------------------------------------------
export async function listOrdersByCustomer(
  customerId: number,
): Promise<Order[]> {
  const rows = await query<OrderRow>(
    `${SELECT_ORDER}
  WHERE o.customer_id = $1
  ORDER BY o.id DESC`,
    [customerId],
  );

  return Promise.all(rows.map(mountOrder));
}

// ------------------------------------------------------------
// CANCEL - cancelar pedido e devolver os itens ao estoque (RF10)
// ------------------------------------------------------------
export async function cancelOrder(orderId: number): Promise<Order> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const orderRows = await client.query<{ id: number; status: OrderStatus }>(
      `SELECT id, status FROM orders WHERE id = $1 FOR UPDATE`,
      [orderId],
    );

    if (orderRows.rowCount === 0) {
      throw new BusinessError(`Pedido ${orderId} nao encontrado.`);
    }

    const status = orderRows.rows[0].status;

    if (status === "CANCELLED") {
      throw new BusinessError(`O pedido ${orderId} ja esta cancelado.`);
    }

       if (status === "PAID") {
      throw new BusinessError(
        `O pedido ${orderId} esta pago e nao pode ser cancelado.`,
      );
    }

    const items = await client.query<{ product_id: number; quantity: number }>(
      `SELECT product_id, quantity
         FROM order_items
        WHERE order_id = $1`,
      [orderId],
    );

    for (const item of items.rows) {
            await client.query(
        `INSERT INTO inventory (product_id, quantity)
              VALUES ($1, $2)
         ON CONFLICT (product_id)
         DO UPDATE SET quantity   = inventory.quantity + EXCLUDED.quantity,
                       updated_at = NOW()`,
        [item.product_id, item.quantity],
      );
    }

    await client.query(
      `UPDATE orders SET status = 'CANCELLED' WHERE id = $1`,
      [orderId],
    );

    await client.query("COMMIT");
  } catch (erro) {
    await client.query("ROLLBACK");
    throw erro;
  } finally {
    client.release();
  }

  const cancelled = await findOrderById(orderId);

  if (cancelled === null) {
    throw new BusinessError(`Pedido ${orderId} nao encontrado apos o cancelamento.`);
  }

  return cancelled;
}

// ------------------------------------------------------------
// RELATORIO - pedidos pendentes de pagamento (RF18)
// ------------------------------------------------------------
export async function listPendingPaymentOrders(): Promise<Order[]> {
  const rows = await query<OrderRow>(
    `SELECT o.id,
            o.customer_id,
            c.name AS customer_name,
            o.status,
            o.total,
            o.created_at
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
       LEFT JOIN payments pay ON pay.order_id = o.id
      WHERE pay.id IS NULL
        AND o.status <> 'CANCELLED'
   ORDER BY o.id`,
  );

  return Promise.all(rows.map(mountOrder));
}

// ------------------------------------------------------------
// RELATORIO - total de pedidos e valor gasto por cliente (RF18)
// ------------------------------------------------------------
export async function totalOrdersAndSpentByCustomer(): Promise<
  { customerId: number; customerName: string; orders: number; spent: number }[]
> {
  const rows = await query<{
    customer_id: number;
    customer_name: string;
    orders: number;
    spent: string;
  }>(
    `SELECT c.id   AS customer_id,
            c.name AS customer_name,
            COUNT(o.id)::int AS orders,
            COALESCE(SUM(o.total), 0) AS spent
       FROM customers c
       LEFT JOIN orders o
              ON o.customer_id = c.id
             AND o.status <> 'CANCELLED'
   GROUP BY c.id, c.name
   ORDER BY spent DESC, c.name`,
  );

  return rows.map((row) => ({
    customerId: row.customer_id,
    customerName: row.customer_name,
    orders: row.orders,
    spent: Number(row.spent),
  }));
}

// ------------------------------------------------------------
// RELATORIO - quantidade vendida por produto (RF18)
// ------------------------------------------------------------
export async function quantitySoldByProduct(): Promise<
  { productId: number; productName: string; quantitySold: number }[]
> {
  const rows = await query<{
    product_id: number;
    product_name: string;
    quantity_sold: number;
  }>(
    `SELECT p.id   AS product_id,
            p.name AS product_name,
            COALESCE(SUM(CASE WHEN o.status <> 'CANCELLED' THEN oi.quantity ELSE 0 END), 0)::int AS quantity_sold
       FROM products p
       LEFT JOIN order_items oi ON oi.product_id = p.id
       LEFT JOIN orders o       ON o.id = oi.order_id
   GROUP BY p.id, p.name
   ORDER BY quantity_sold DESC, p.name`,
  );

  return rows.map((row) => ({
    productId: row.product_id,
    productName: row.product_name,
    quantitySold: row.quantity_sold,
  }));
}
