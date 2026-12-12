// products.ts
// Cadastro, consulta, atualizacao e remocao de produtos.
// O estoque nao e controlado aqui: isso fica no inventory.ts.

import { query } from "./database";
import { BusinessError, NewProduct, Product } from "./types";

// Formato da linha que o SELECT devolve.
// price vem como texto porque a coluna no banco e NUMERIC(10,2).
interface ProductRow {
  id: number;
  name: string;
  price: string;
  stock: number;
  created_at: Date;
}

// Converte a linha do banco no objeto que o resto do sistema usa.
function toProduct(row: ProductRow): Product {
  return {
    id: row.id,
    name: row.name,
    price: Number(row.price),
    stock: row.stock,
    createdAt: row.created_at,
  };
}

// Cadastra o produto e grava a quantidade inicial no estoque.
export async function createProduct(
  name: string,
  price: number,
  initialStock: number = 0,
): Promise<Product> {
  const novo = new NewProduct(name, price);
  novo.validate();

  // O estoque inicial tem duas regras simples.
  if (Number.isInteger(initialStock) === false || initialStock < 0) {
    throw new BusinessError(
      "O estoque inicial precisa ser um numero inteiro e nao pode ser negativo.",
    );
  }

  // Primeiro grava o produto. RETURNING id devolve o id que o banco gerou.
  const inseridos = await query<{ id: number }>(
    `INSERT INTO products (name, price)
          VALUES ($1, $2)
       RETURNING id`,
    [novo.getName(), novo.getPrice()],
  );

  const productId = inseridos[0].id;

  // Depois grava a quantidade inicial na tabela de estoque.
  await query(
    `INSERT INTO inventory (product_id, quantity) VALUES ($1, $2)`,
    [productId, initialStock],
  );

  // Le de volta usando o mesmo SELECT das consultas.
  const criado = await findProductById(productId);

  if (criado === null) {
    throw new BusinessError(
      `Produto ${productId} nao encontrado depois do cadastro.`,
    );
  }

  return criado;
}

export async function listProducts(): Promise<Product[]> {
  const rows = await query<ProductRow>(
    `SELECT p.id,
            p.name,
            p.price,
            p.created_at,
            COALESCE(i.quantity, 0) AS stock
       FROM products p
       LEFT JOIN inventory i ON i.product_id = p.id
   ORDER BY p.id`,
  );

  return rows.map(toProduct);
}

export async function findProductById(id: number): Promise<Product | null> {
  const rows = await query<ProductRow>(
    `SELECT p.id,
            p.name,
            p.price,
            p.created_at,
            COALESCE(i.quantity, 0) AS stock
       FROM products p
       LEFT JOIN inventory i ON i.product_id = p.id
      WHERE p.id = $1`,
    [id],
  );

  if (rows.length === 0) {
    return null;
  }

  return toProduct(rows[0]);
}

export async function searchProductsByName(term: string): Promise<Product[]> {
  const rows = await query<ProductRow>(
    `SELECT p.id,
            p.name,
            p.price,
            p.created_at,
            COALESCE(i.quantity, 0) AS stock
       FROM products p
       LEFT JOIN inventory i ON i.product_id = p.id
      WHERE p.name ILIKE $1
   ORDER BY p.name`,
    [`%${term.trim()}%`],
  );

  return rows.map(toProduct);
}

export async function updateProduct(
  id: number,
  name: string,
  price: number,
): Promise<Product> {
  const atual = await findProductById(id);

  if (atual === null) {
    throw new BusinessError(`Produto ${id} nao encontrado.`);
  }

  const novo = new NewProduct(name, price);
  novo.validate();

  await query(
    `UPDATE products
        SET name = $1,
            price = $2
      WHERE id = $3`,
    [novo.getName(), novo.getPrice(), id],
  );

  const atualizado = await findProductById(id);

  if (atualizado === null) {
    throw new BusinessError(
      `Produto ${id} nao encontrado depois da atualizacao.`,
    );
  }

  return atualizado;
}

export async function deleteProduct(id: number): Promise<Product> {
  const produto = await findProductById(id);

  if (produto === null) {
    throw new BusinessError(`Produto ${id} nao encontrado.`);
  }

  try {
    await query(`DELETE FROM products WHERE id = $1`, [id]);
  } catch (erro) {
    const mensagem = (erro as Error).message;

    // Se o produto aparece em order_items, a chave estrangeira barra o DELETE.
    if (mensagem.includes("foreign key")) {
      throw new BusinessError(
        `O produto ${id} ja aparece em pedidos e nao pode ser removido.`,
      );
    }

    throw erro;
  }

  return produto;
}