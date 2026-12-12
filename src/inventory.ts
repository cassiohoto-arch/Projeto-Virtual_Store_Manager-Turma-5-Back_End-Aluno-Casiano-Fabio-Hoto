// inventory.ts
// Controle de estoque: consultar, dar entrada e dar saida.

import { query } from "./database";
import { BusinessError, InventoryItem, NewStockMovement } from "./types";

// Linha que o SELECT devolve.
// price vem como texto porque a coluna no banco e NUMERIC(10,2).
interface InventoryRow {
  product_id: number;
  product_name: string;
  price: string;
  quantity: number;
  updated_at: Date;
}

function toInventoryItem(row: InventoryRow): InventoryItem {
  return {
    productId: row.product_id,
    productName: row.product_name,
    price: Number(row.price),
    quantity: row.quantity,
    updatedAt: row.updated_at,
  };
}

// Consulta o estoque de um produto. Devolve null se o produto nao existe.
export async function findInventoryByProductId(
  productId: number,
): Promise<InventoryItem | null> {
  const rows = await query<InventoryRow>(
    `SELECT p.id   AS product_id,
            p.name AS product_name,
            p.price,
            COALESCE(i.quantity, 0) AS quantity,
            COALESCE(i.updated_at, p.created_at) AS updated_at
       FROM products p
       LEFT JOIN inventory i ON i.product_id = p.id
      WHERE p.id = $1`,
    [productId],
  );

  if (rows.length === 0) {
    return null;
  }

  return toInventoryItem(rows[0]);
}

// So a quantidade, para quem nao precisa do resto.
export async function getStock(productId: number): Promise<number> {
  const item = await findInventoryByProductId(productId);

  if (item === null) {
    throw new BusinessError(`Produto ${productId} nao encontrado.`);
  }

  return item.quantity;
}

// Entrada: soma a quantidade ao estoque.
export async function registerEntry(
  productId: number,
  quantity: number,
): Promise<InventoryItem> {
  const movimentacao = new NewStockMovement(productId, quantity);
  movimentacao.validate();

  const produto = await findInventoryByProductId(movimentacao.getProductId());

  if (produto === null) {
    throw new BusinessError(`Produto ${productId} nao encontrado.`);
  }

  // Soma na linha que ja existe.
  const alterados = await query(
    `UPDATE inventory
        SET quantity   = quantity + $2,
            updated_at = NOW()
      WHERE product_id = $1
  RETURNING quantity` ,
      [movimentacao.getProductId(), movimentacao.getQuantity()],
  );

  // Se o produto ainda nao tinha linha de estoque, cria agora.
  if (alterados.length === 0) {
    await query(
      `INSERT INTO inventory (product_id, quantity) VALUES ($1, $2)`,
      [movimentacao.getProductId(), movimentacao.getQuantity()],
    );
  }

  const atualizado = await findInventoryByProductId(movimentacao.getProductId());

  if (atualizado === null) {
    throw new BusinessError(
      `Produto ${productId} nao encontrado depois da entrada de estoque.`,
    );
  }

  return atualizado;
}

// Saida: subtrai a quantidade do estoque.
export async function registerExit(
  productId: number,
  quantity: number,
): Promise<InventoryItem> {
  const movimentacao = new NewStockMovement(productId, quantity);
  movimentacao.validate();

  const produto = await findInventoryByProductId(movimentacao.getProductId());

  if (produto === null) {
    throw new BusinessError(`Produto ${productId} nao encontrado.`);
  }

  // O AND quantity >= $2 e o que impede estoque negativo.
    const alterados = await query<{ quantity: number }>(
    `UPDATE inventory
        SET quantity   = quantity - $2,
            updated_at = NOW()
      WHERE product_id = $1
        AND quantity >= $2
  RETURNING quantity`,
    [movimentacao.getProductId(), movimentacao.getQuantity()],
  );

  if (alterados.length === 0) {
    throw new BusinessError(
      `Estoque insuficiente para "${produto.productName}": ` +
        `disponivel ${produto.quantity}, solicitado ${movimentacao.getQuantity()}.`,
    );
  }

  const atualizado = await findInventoryByProductId(movimentacao.getProductId());

  if (atualizado === null) {
    throw new BusinessError(
      `Produto ${productId} nao encontrado depois da saida de estoque.`,
    );
  }

  return atualizado;
}

// Todos os produtos com a quantidade em estoque.
export async function listInventory(): Promise<InventoryItem[]> {
  const rows = await query<InventoryRow>(
    `SELECT p.id   AS product_id,
            p.name AS product_name,
            p.price,
            COALESCE(i.quantity, 0) AS quantity,
            COALESCE(i.updated_at, p.created_at) AS updated_at
       FROM products p
       LEFT JOIN inventory i ON i.product_id = p.id
   ORDER BY p.name`,
  );

  return rows.map(toInventoryItem);
}

// So os produtos com estoque maior que zero.
export async function listAvailableStock(): Promise<InventoryItem[]> {
  const rows = await query<InventoryRow>(
    `SELECT p.id   AS product_id,
            p.name AS product_name,
            p.price,
            COALESCE(i.quantity, 0) AS quantity,
            COALESCE(i.updated_at, p.created_at) AS updated_at
       FROM products p
       LEFT JOIN inventory i ON i.product_id = p.id
      WHERE COALESCE(i.quantity, 0) > 0
   ORDER BY p.name`,
  );

  return rows.map(toInventoryItem);
}

// So os produtos sem estoque.
export async function listOutOfStock(): Promise<InventoryItem[]> {
  const rows = await query<InventoryRow>(
    `SELECT p.id   AS product_id,
            p.name AS product_name,
            p.price,
            COALESCE(i.quantity, 0) AS quantity,
            COALESCE(i.updated_at, p.created_at) AS updated_at
       FROM products p
       LEFT JOIN inventory i ON i.product_id = p.id
      WHERE COALESCE(i.quantity, 0) = 0
   ORDER BY p.name`,
  );

  return rows.map(toInventoryItem);
}