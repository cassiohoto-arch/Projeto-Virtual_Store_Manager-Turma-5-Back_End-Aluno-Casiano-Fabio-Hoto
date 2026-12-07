// inventory.ts
// Controle de estoque: consulta, entrada, saida e listagens.
//
// A quantidade nunca pode ficar negativa. Existem duas defesas:
//   1) a validacao no TypeScript, que recusa quantidade <= 0;
//   2) o CHECK (quantity >= 0) da tabela, que o banco aplica sozinho.

import { query } from "./database";
import { BusinessError, InventoryItem, NewStockMovement } from "./types";

// Formato da linha devolvida pelo SELECT com JOIN.
interface InventoryRow {
  product_id: number;
  product_name: string;
  price: string;
  quantity: number;
  updated_at: Date;
}

const SELECT_INVENTORY = `
  SELECT p.id   AS product_id,
         p.name AS product_name,
         p.price,
         COALESCE(i.quantity, 0)::int AS quantity,
         COALESCE(i.updated_at, p.created_at) AS updated_at
    FROM products p
    LEFT JOIN inventory i ON i.product_id = p.id
`;

function toInventoryItem(row: InventoryRow): InventoryItem {
  return {
    productId: row.product_id,
    productName: row.product_name,
    price: Number(row.price),
    quantity: row.quantity,
    updatedAt: row.updated_at,
  };
}

// ------------------------------------------------------------
// READ - estoque de um produto
// ------------------------------------------------------------
export async function findInventoryByProductId(
  productId: number,
): Promise<InventoryItem | null> {
  const rows = await query<InventoryRow>(
    `${SELECT_INVENTORY}
  WHERE p.id = $1`,
    [productId],
  );

  if (rows.length === 0) {
    return null;
  }

  return toInventoryItem(rows[0]);
}

// ------------------------------------------------------------
// READ - apenas a quantidade
// ------------------------------------------------------------
export async function getStock(productId: number): Promise<number> {
  const item = await findInventoryByProductId(productId);

  if (item === null) {
    throw new BusinessError(`Produto ${productId} nao encontrado.`);
  }

  return item.quantity;
}

// ------------------------------------------------------------
// ENTRADA - soma quantidade ao estoque
// ------------------------------------------------------------
export async function registerEntry(
  productId: number,
  quantity: number,
): Promise<InventoryItem> {
  const movement = new NewStockMovement(productId, quantity);
  movement.validate();

  const current = await findInventoryByProductId(movement.getProductId());
  if (current === null) {
    throw new BusinessError(`Produto ${productId} nao encontrado.`);
  }

    await query(
    `INSERT INTO inventory (product_id, quantity)
          VALUES ($1, $2)
     ON CONFLICT (product_id)
     DO UPDATE SET quantity   = inventory.quantity + EXCLUDED.quantity,
                   updated_at = NOW()`,
    [movement.getProductId(), movement.getQuantity()],
  );

  const updated = await findInventoryByProductId(movement.getProductId());
  if (updated === null) {
    throw new BusinessError(
      `Produto ${productId} nao encontrado apos a entrada de estoque.`,
    );
  }

  return updated;
}

// ------------------------------------------------------------
// SAIDA - subtrai quantidade do estoque
// ------------------------------------------------------------
export async function registerExit(
  productId: number,
  quantity: number,
): Promise<InventoryItem> {
  const movement = new NewStockMovement(productId, quantity);
  movement.validate();

  const current = await findInventoryByProductId(movement.getProductId());
  if (current === null) {
    throw new BusinessError(`Produto ${productId} nao encontrado.`);
  }

  const rows = await query<{ product_id: number; quantity: number }>(
    `UPDATE inventory
        SET quantity   = quantity - $2,
            updated_at = NOW()
      WHERE product_id = $1
        AND quantity >= $2
  RETURNING product_id, quantity`,
    [movement.getProductId(), movement.getQuantity()],
  );

    if (rows.length === 0) {
    throw new BusinessError(
      `Estoque insuficiente para "${current.productName}": ` +
        `disponivel ${current.quantity}, solicitado ${movement.getQuantity()}.`,
    );
  }

  const updated = await findInventoryByProductId(movement.getProductId());
  if (updated === null) {
    throw new BusinessError(
      `Produto ${productId} nao encontrado apos a saida de estoque.`,
    );
  }

  return updated;
}

// ------------------------------------------------------------
// READ - todos os produtos com a quantidade em estoque (RF08)
// ------------------------------------------------------------
export async function listInventory(): Promise<InventoryItem[]> {
  const rows = await query<InventoryRow>(
    `${SELECT_INVENTORY}
  ORDER BY p.name`,
  );

  return rows.map(toInventoryItem);
}

// ------------------------------------------------------------
// READ - somente produtos com estoque disponivel (RF18)
// ------------------------------------------------------------
export async function listAvailableStock(): Promise<InventoryItem[]> {
  const rows = await query<InventoryRow>(
    `${SELECT_INVENTORY}
  WHERE COALESCE(i.quantity, 0) > 0
  ORDER BY p.name`,
  );

  return rows.map(toInventoryItem);
}

// ------------------------------------------------------------
// READ - somente produtos sem estoque (RF18)
// ------------------------------------------------------------
export async function listOutOfStock(): Promise<InventoryItem[]> {
  const rows = await query<InventoryRow>(
    `${SELECT_INVENTORY}
  WHERE COALESCE(i.quantity, 0) = 0
  ORDER BY p.name`,
  );

  return rows.map(toInventoryItem);
}
