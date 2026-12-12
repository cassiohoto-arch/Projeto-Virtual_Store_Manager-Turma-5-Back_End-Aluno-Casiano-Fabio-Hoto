// orders.ts
// Criacao, consulta e cancelamento de pedidos.
// Usa transacao porque grava em mais de uma tabela:
// orders, order_items e inventory.

import pool, { query } from "./database";
import {
  BusinessError,
  NewOrderItem,
  Order,
  OrderItem,
  OrderItemInput,
  OrderStatus,
} from "./types";

// Linha do pedido devolvida pelo SELECT.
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

// Arredonda em duas casas, igual ao NUMERIC(10,2) do banco.
function round2(valor: number): number {
  return Math.round(valor * 100) / 100;
}

function toOrderItem(row: OrderItemRow): OrderItem {
  const preco = Number(row.unit_price);

  return {
    id: row.id,
    orderId: row.order_id,
    productId: row.product_id,
    productName: row.product_name,
    quantity: row.quantity,
    unitPrice: preco,
    subtotal: round2(preco * row.quantity),
  };
}

// Carrega os itens de um pedido.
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

// Registra um pedido.
export async function createOrder(
  customerId: number,
  items: OrderItemInput[],
): Promise<Order> {
  if (items.length === 0) {
    throw new BusinessError("O pedido precisa ter pelo menos um item.");
  }

  // Junta itens repetidos do mesmo produto.
    const unicos: { productId: number; quantity: number }[] = [];

  for (const item of items) {
    const novo = new NewOrderItem(item.productId, item.quantity);
    novo.validate();

    const repetido = unicos.find(
      (unico) => unico.productId === novo.getProductId(),
    );

    if (repetido === undefined) {
      unicos.push({
        productId: novo.getProductId(),
        quantity: novo.getQuantity(),
      });
    } else {
      repetido.quantity = repetido.quantity + novo.getQuantity();
    }
  }

  // pool.connect() reserva uma conexao.
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const clientes = await client.query(
      `SELECT id FROM customers WHERE id = $1`,
      [customerId],
    );

    if (clientes.rows.length === 0) {
      throw new BusinessError(`Cliente ${customerId} nao encontrado.`);
    }

    const preparados: {
      productId: number;
      quantity: number;
      unitPrice: number;
    }[] = [];

    for (const item of unicos) {
      // Le nome, preco e estoque atual do produto.
      const produtos = await client.query<{
        name: string;
        price: string;
        stock: number;
      }>(
        `SELECT p.name,
                p.price,
                COALESCE(i.quantity, 0) AS stock
           FROM products p
           LEFT JOIN inventory i ON i.product_id = p.id
          WHERE p.id = $1`,
        [item.productId],
      );

      if (produtos.rows.length === 0) {
        throw new BusinessError(`Produto ${item.productId} nao encontrado.`);
      }

      const produto = produtos.rows[0];

      // O AND quantity >= $2 impede estoque negativo: se nao houver
      // saldo, nenhuma linha e alterada e a consulta volta vazia.
      const baixa = await client.query(
        `UPDATE inventory
            SET quantity   = quantity - $2,
                updated_at = NOW()
          WHERE product_id = $1
            AND quantity >= $2
      RETURNING quantity`,
        [item.productId, item.quantity],
      );

      if (baixa.rows.length === 0) {
        throw new BusinessError(
          `Estoque insuficiente para "${produto.name}": ` +
            `disponivel ${produto.stock}, solicitado ${item.quantity}.`,
        );
      }

      preparados.push({
        productId: item.productId,
        quantity: item.quantity,
        unitPrice: Number(produto.price),
      });
    }

    let total = 0;
    for (const item of preparados) {
      total = total + item.unitPrice * item.quantity;
    }
    total = round2(total);

    const pedidos = await client.query<{ id: number }>(
      `INSERT INTO orders (customer_id, status, total)
            VALUES ($1, 'OPEN', $2)
         RETURNING id`,
      [customerId, total],
    );

    const orderId = pedidos.rows[0].id;

    for (const item of preparados) {
      await client.query(
        `INSERT INTO order_items (order_id, product_id, quantity, unit_price)
              VALUES ($1, $2, $3, $4)`,
        [orderId, item.productId, item.quantity, item.unitPrice],
      );
    }

    await client.query("COMMIT");

    const criado = await findOrderById(orderId);

    if (criado === null) {
      throw new BusinessError(
        `Pedido ${orderId} nao encontrado depois da criacao.`,
      );
    }

    return criado;
  } catch (erro) {
    await client.query("ROLLBACK");
    throw erro;
  } finally {
    client.release();
  }
}

export async function findOrderById(id: number): Promise<Order | null> {
  const rows = await query<OrderRow>(
    `SELECT o.id,
            o.customer_id,
            c.name AS customer_name,
            o.status,
            o.total,
            o.created_at
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
      WHERE o.id = $1`,
    [id],
  );

  if (rows.length === 0) {
    return null;
  }

  return mountOrder(rows[0]);
}

export async function listOrders(): Promise<Order[]> {
  const rows = await query<OrderRow>(
    `SELECT o.id,
            o.customer_id,
            c.name AS customer_name,
            o.status,
            o.total,
            o.created_at
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
   ORDER BY o.id DESC`,
  );

  const pedidos: Order[] = [];

  for (const row of rows) {
    pedidos.push(await mountOrder(row));
  }

  return pedidos;
}

export async function listOrdersByCustomer(
  customerId: number,
): Promise<Order[]> {
  const rows = await query<OrderRow>(
    `SELECT o.id,
            o.customer_id,
            c.name AS customer_name,
            o.status,
            o.total,
            o.created_at
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
      WHERE o.customer_id = $1
   ORDER BY o.id DESC`,
    [customerId],
  );

  const pedidos: Order[] = [];

  for (const row of rows) {
    pedidos.push(await mountOrder(row));
  }

  return pedidos;
}

// Cancela o pedido e devolve os itens ao estoque.
export async function cancelOrder(orderId: number): Promise<Order> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const pedidos = await client.query<{ status: OrderStatus }>(
      `SELECT status FROM orders WHERE id = $1`,
      [orderId],
    );

    if (pedidos.rows.length === 0) {
      throw new BusinessError(`Pedido ${orderId} nao encontrado.`);
    }

    const status = pedidos.rows[0].status;

    if (status === "CANCELLED") {
      throw new BusinessError(`O pedido ${orderId} ja esta cancelado.`);
    }

    if (status === "PAID") {
      throw new BusinessError(
        `O pedido ${orderId} esta pago e nao pode ser cancelado.`,
      );
    }

    const itens = await client.query<{
      product_id: number;
      quantity: number;
    }>(`SELECT product_id, quantity FROM order_items WHERE order_id = $1`, [
      orderId,
    ]);

    for (const item of itens.rows) {
      // Devolve a quantidade ao estoque. Se o produto nao tiver
      // linha em inventory, o INSERT cria.
      const alterados = await client.query(
        `UPDATE inventory
            SET quantity   = quantity + $2,
                updated_at = NOW()
          WHERE product_id = $1
      RETURNING quantity`,
        [item.product_id, item.quantity],
      );

      if (alterados.rows.length === 0) {
        await client.query(
          `INSERT INTO inventory (product_id, quantity) VALUES ($1, $2)`,
          [item.product_id, item.quantity],
        );
      }
    }

    await client.query(`UPDATE orders SET status = 'CANCELLED' WHERE id = $1`, [
      orderId,
    ]);

    await client.query("COMMIT");
  } catch (erro) {
    await client.query("ROLLBACK");
    throw erro;
  } finally {
    client.release();
  }

  const cancelado = await findOrderById(orderId);

  if (cancelado === null) {
    throw new BusinessError(
      `Pedido ${orderId} nao encontrado depois do cancelamento.`,
    );
  }

  return cancelado;
}

// Pedidos que ainda nao tem pagamento.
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

  const pedidos: Order[] = [];

  for (const row of rows) {
    pedidos.push(await mountOrder(row));
  }

  return pedidos;
}

// Total de pedidos e valor gasto por cliente.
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

  const resultado: {
    customerId: number;
    customerName: string;
    orders: number;
    spent: number;
  }[] = [];

  for (const row of rows) {
    resultado.push({
      customerId: row.customer_id,
      customerName: row.customer_name,
      orders: row.orders,
      spent: Number(row.spent),
    });
  }

  return resultado;
}

// Quantidade vendida por produto.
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

  const resultado: {
    productId: number;
    productName: string;
    quantitySold: number;
  }[] = [];

  for (const row of rows) {
    resultado.push({
      productId: row.product_id,
      productName: row.product_name,
      quantitySold: row.quantity_sold,
    });
  }

  return resultado;
}