
// types.ts
// Tipos, classes e interfaces usados por todo o sistema.
//
// Interface = descreve o formato dos dados (nao executa nada).
// Classe     = guarda dados de entrada e aplica as regras de validacao.

export type OrderStatus = "OPEN" | "PAID" | "CANCELLED";

export type PaymentMethod = "CARD" | "BOLETO" | "PIX";

export class BusinessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BusinessError";
  }
}

export interface Customer {
  id: number;
  name: string;
  email: string;
  createdAt: Date;
}

export interface Product {
  id: number;
  name: string;
  price: number;
  stock: number;
  createdAt: Date;
}

export interface InventoryItem {
  productId: number;
  productName: string;
  price: number;
  quantity: number;
  updatedAt: Date;
}

export interface OrderItem {
  id: number;
  orderId: number;
  productId: number;
  productName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

export interface Order {
  id: number;
  customerId: number;
  customerName: string;
  status: OrderStatus;
  total: number;
  createdAt: Date;
  items: OrderItem[];
}

export interface Payment {
  id: number;
  orderId: number;
  method: PaymentMethod;
  amount: number;
  paidAt: Date;
}

export class NewCustomer {
  private readonly name: string;
  private readonly email: string;

  constructor(name: string, email: string) {
    this.name = name.trim();
    this.email = email.trim().toLowerCase();
  }

  validate(): void {
    if (this.name.length < 3) {
      throw new BusinessError(
        "O nome do cliente precisa ter pelo menos 3 caracteres.",
      );
    }

    if (this.name.length > 120) {
      throw new BusinessError(
        "O nome do cliente pode ter no maximo 120 caracteres.",
      );
    }

    if (this.email.includes("@") === false || this.email.length < 5) {
      throw new BusinessError("O e-mail informado e invalido.");
    }
  }

  getName(): string {
    return this.name;
  }

  getEmail(): string {
    return this.email;
  }
}

// ------------------------------------------------------------
// Classe de entrada: novo produto
// ------------------------------------------------------------
export class NewProduct {
  private readonly name: string;
  private readonly price: number;
  private readonly initialStock: number;

  constructor(name: string, price: number, initialStock: number = 0) {
    this.name = name.trim();

    // A coluna price e NUMERIC(10,2): guarda no maximo duas casas.
        this.price = Math.round(price * 100) / 100;

    this.initialStock = initialStock;
  }

  validate(): void {
    if (this.name.length < 2) {
      throw new BusinessError(
        "O nome do produto precisa ter pelo menos 2 caracteres.",
      );
    }

    if (this.name.length > 120) {
      throw new BusinessError(
        "O nome do produto pode ter no maximo 120 caracteres.",
      );
    }

    // isFinite barra NaN e Infinity. Se alguem passar Number("abc"),
    // o valor e NaN e cai aqui.
    if (Number.isFinite(this.price) === false) {
      throw new BusinessError("O preco informado nao e um numero valido.");
    }

    if (this.price <= 0) {
      throw new BusinessError("O preco do produto precisa ser maior que zero.");
    }

    if (this.price > 1000000) {
      throw new BusinessError(
        "O preco do produto nao pode passar de 1.000.000,00.",
      );
    }

    // isInteger barra 1.5, 2.7 e afins. Estoque e contagem de itens.
    if (Number.isInteger(this.initialStock) === false) {
      throw new BusinessError("O estoque inicial precisa ser um numero inteiro.");
    }

    if (this.initialStock < 0) {
      throw new BusinessError("O estoque inicial nao pode ser negativo.");
    }
  }

  getName(): string {
    return this.name;
  }

  getPrice(): number {
    return this.price;
  }

  getInitialStock(): number {
    return this.initialStock;
  }
}

// ------------------------------------------------------------
// Classe de entrada: movimentacao de estoque
// ------------------------------------------------------------
export class NewStockMovement {
  private readonly productId: number;
  private readonly quantity: number;

  constructor(productId: number, quantity: number) {
    this.productId = productId;
    this.quantity = quantity;
  }

  validate(): void {
    if (Number.isInteger(this.productId) === false || this.productId <= 0) {
      throw new BusinessError(
        "O identificador do produto precisa ser um numero inteiro maior que zero.",
      );
    }

    if (Number.isFinite(this.quantity) === false) {
      throw new BusinessError("A quantidade informada nao e um numero valido.");
    }

    // Estoque e contagem de itens: 2.5 unidades nao existe.
    if (Number.isInteger(this.quantity) === false) {
      throw new BusinessError("A quantidade precisa ser um numero inteiro.");
    }

    if (this.quantity <= 0) {
      throw new BusinessError(
        "A quantidade precisa ser maior que zero. Para reduzir, use a saida de estoque.",
      );
    }

    if (this.quantity > 100000) {
      throw new BusinessError(
        "A quantidade de uma unica movimentacao nao pode passar de 100.000.",
      );
    }
  }

  getProductId(): number {
    return this.productId;
  }

  getQuantity(): number {
    return this.quantity;
  }
}

// ------------------------------------------------------------
// Entrada de um item de pedido, como o usuario informa
// ------------------------------------------------------------
export interface OrderItemInput {
  productId: number;
  quantity: number;
}

// ------------------------------------------------------------
// Classe de entrada: item de pedido
// ------------------------------------------------------------
export class NewOrderItem {
  private readonly productId: number;
  private readonly quantity: number;

  constructor(productId: number, quantity: number) {
    this.productId = productId;
    this.quantity = quantity;
  }

  validate(): void {
    if (Number.isInteger(this.productId) === false || this.productId <= 0) {
      throw new BusinessError(
        "O identificador do produto precisa ser um numero inteiro maior que zero.",
      );
    }

    if (Number.isFinite(this.quantity) === false) {
      throw new BusinessError("A quantidade informada nao e um numero valido.");
    }

    if (Number.isInteger(this.quantity) === false) {
      throw new BusinessError("A quantidade precisa ser um numero inteiro.");
    }

    if (this.quantity <= 0) {
      throw new BusinessError("A quantidade precisa ser maior que zero.");
    }
  }

  getProductId(): number {
    return this.productId;
  }

  getQuantity(): number {
    return this.quantity;
  }
}

// ------------------------------------------------------------
// Classe de entrada: pagamento de pedido
// ------------------------------------------------------------
export class NewPayment {
  private readonly orderId: number;
  private readonly method: string;
  private readonly amount: number;

  constructor(orderId: number, method: string, amount: number) {
    this.orderId = orderId;

    // trim e toUpperCase aceitam "pix", "Pix" e " PIX ".
    this.method = method.trim().toUpperCase();

    // Arredonda para centavos: o banco guarda NUMERIC(10,2).
    this.amount = Math.round(amount * 100) / 100;
  }

  validate(): void {
    if (Number.isInteger(this.orderId) === false || this.orderId <= 0) {
      throw new BusinessError(
        "O identificador do pedido precisa ser um numero inteiro maior que zero.",
      );
    }

    const accepted = ["CARD", "BOLETO", "PIX"];

    if (accepted.includes(this.method) === false) {
      throw new BusinessError(
        "A forma de pagamento precisa ser CARD, BOLETO ou PIX.",
      );
    }

    if (Number.isFinite(this.amount) === false) {
      throw new BusinessError("O valor do pagamento nao e um numero valido.");
    }

    if (this.amount <= 0) {
      throw new BusinessError("O valor do pagamento precisa ser maior que zero.");
    }

    if (this.amount > 1000000) {
      throw new BusinessError(
        "O valor do pagamento nao pode passar de 1.000.000,00.",
      );
    }
  }

  getOrderId(): number {
    return this.orderId;
  }

  
  getMethod(): PaymentMethod {
    return this.method as PaymentMethod;
  }

  getAmount(): number {
    return this.amount;
  }
}

