
// clients.ts
// Cadastro, consulta, atualizacao e remocao de clientes.

import { query } from "./database";
import { BusinessError, Customer, NewCustomer } from "./types";

interface CustomerRow {
  id: number;
  name: string;
  email: string;
  created_at: Date;
}

function toCustomer(row: CustomerRow): Customer {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: row.created_at,
  };
}

export async function createCustomer(
  name: string,
  email: string,
): Promise<Customer> {
  const input = new NewCustomer(name, email);
  input.validate();

  const existing = await findCustomerByEmail(input.getEmail());
  if (existing !== null) {
    throw new BusinessError(
      `Ja existe um cliente cadastrado com o e-mail ${input.getEmail()}.`,
    );
  }

  const rows = await query<CustomerRow>(
    `INSERT INTO customers (name, email)
          VALUES ($1, $2)
       RETURNING id, name, email, created_at`,
    [input.getName(), input.getEmail()],
  );

  return toCustomer(rows[0]);
}

export async function listCustomers(): Promise<Customer[]> {
  const rows = await query<CustomerRow>(
    `SELECT id, name, email, created_at
       FROM customers
   ORDER BY id`,
  );

  return rows.map(toCustomer);
}

export async function findCustomerById(id: number): Promise<Customer | null> {
  const rows = await query<CustomerRow>(
    `SELECT id, name, email, created_at
       FROM customers
      WHERE id = $1`,
    [id],
  );

  if (rows.length === 0) {
    return null;
  }

  return toCustomer(rows[0]);
}

export async function findCustomerByEmail(
  email: string,
): Promise<Customer | null> {
  const rows = await query<CustomerRow>(
    `SELECT id, name, email, created_at
       FROM customers
      WHERE email = $1`,
    [email.trim().toLowerCase()],
  );

  if (rows.length === 0) {
    return null;
  }

  return toCustomer(rows[0]);
}

export async function searchCustomersByName(
  term: string,
): Promise<Customer[]> {
  const rows = await query<CustomerRow>(
    `SELECT id, name, email, created_at
       FROM customers
      WHERE name ILIKE $1
   ORDER BY name`,
    [`%${term.trim()}%`],
  );

  return rows.map(toCustomer);
}

export async function updateCustomer(
  id: number,
  name: string,
  email: string,
): Promise<Customer> {
  const current = await findCustomerById(id);
  if (current === null) {
    throw new BusinessError(`Cliente ${id} nao encontrado.`);
  }

  const input = new NewCustomer(name, email);
  input.validate();

  const sameEmail = await findCustomerByEmail(input.getEmail());
  if (sameEmail !== null && sameEmail.id !== id) {
    throw new BusinessError(
      `O e-mail ${input.getEmail()} ja pertence a outro cliente.`,
    );
  }

  const rows = await query<CustomerRow>(
    `UPDATE customers
        SET name = $1,
            email = $2
      WHERE id = $3
  RETURNING id, name, email, created_at`,
    [input.getName(), input.getEmail(), id],
  );

  return toCustomer(rows[0]);
}

export async function countOrdersByCustomer(
  customerId: number,
): Promise<number> {
  const rows = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total
       FROM orders
      WHERE customer_id = $1`,
    [customerId],
  );

  return rows[0].total;
}

export async function deleteCustomer(id: number): Promise<Customer> {
  const orders = await countOrdersByCustomer(id);
  if (orders > 0) {
    throw new BusinessError(
      `O cliente ${id} possui ${orders} pedido(s) e nao pode ser removido.`,
    );
  }

  const rows = await query<CustomerRow>(
    `DELETE FROM customers
      WHERE id = $1
  RETURNING id, name, email, created_at`,
    [id],
  );

  if (rows.length === 0) {
    throw new BusinessError(`Cliente ${id} nao encontrado.`);
  }

  return toCustomer(rows[0]);
}

