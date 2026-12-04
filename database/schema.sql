
--Estrutura do banco de dados


-- Recria do zero. Em desenvolvimento isso evita conflito a cada ajuste.
DROP TABLE IF EXISTS payments CASCADE;
DROP TABLE IF EXISTS order_items CASCADE;
DROP TABLE IF EXISTS orders CASCADE;
DROP TABLE IF EXISTS inventory CASCADE;
DROP TABLE IF EXISTS products CASCADE;
DROP TABLE IF EXISTS customers CASCADE;

-- Clientes

CREATE TABLE customers (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  email      TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Produtos
-- O preco e o valor de venda atual do catalogo.
-- O preco praticado em cada compra fica em order_items.

CREATE TABLE products (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  price      NUMERIC(10, 2) NOT NULL CHECK (price > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Estoque
-- Tabela separada do produto: cada produto tem exatamente
-- um registro de estoque. O CHECK impede estoque negativo
-- mesmo se a logica da aplicacao falhar.

CREATE TABLE inventory (
  product_id INT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  quantity   INT NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Pedidos
-- status: OPEN , PAID , CANCELLED 

CREATE TABLE orders (
  id          SERIAL PRIMARY KEY,
  customer_id INT NOT NULL REFERENCES customers(id),
  status      TEXT NOT NULL DEFAULT 'OPEN'
                CHECK (status IN ('OPEN', 'PAID', 'CANCELLED')),
  total       NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Itens do pedido
-- guarda o preco do momento da compra.

CREATE TABLE order_items (
  id         SERIAL PRIMARY KEY,
  order_id   INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INT NOT NULL REFERENCES products(id),
  quantity   INT NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price > 0)
);

-- Pagamentos
-- O UNIQUE em order_id garante no proprio banco que um
-- pedido so pode ter um pagamento.

CREATE TABLE payments (
  id       SERIAL PRIMARY KEY,
  order_id INT NOT NULL UNIQUE REFERENCES orders(id),
  method   TEXT NOT NULL CHECK (method IN ('CARD', 'BOLETO', 'PIX')),
  amount   NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  paid_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indices

CREATE INDEX idx_orders_customer    ON orders(customer_id);
CREATE INDEX idx_order_items_order  ON order_items(order_id);
CREATE INDEX idx_order_items_product ON order_items(product_id);