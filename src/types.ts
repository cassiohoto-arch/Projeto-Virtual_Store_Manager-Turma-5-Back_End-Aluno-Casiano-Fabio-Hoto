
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
  createdAt: Date;
}

export interface InventoryItem {
  productId: number;
  productName: string;
  quantity: number;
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


