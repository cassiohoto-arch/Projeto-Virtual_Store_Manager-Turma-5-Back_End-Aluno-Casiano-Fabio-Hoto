// orders.test.ts
// Rodar com: npm run test:orders

import pool from "../database";
import { createCustomer } from "../clients";
import { createProduct, updateProduct } from "../products";
import { getStock } from "../inventory";
import {
  cancelOrder,
  createOrder,
  findOrderById,
  listOrdersByCustomer,
  listPendingPaymentOrders,
  quantitySoldByProduct,
} from "../orders";

let ok = 0;
let falhas = 0;

function check(titulo: string, condicao: boolean): void {
  if (condicao) {
    ok = ok + 1;
    console.log(`  [OK]    ${titulo}`);
  } else {
    falhas = falhas + 1;
    console.log(`  [FALHA] ${titulo}`);
  }
}

async function erroDe(acao: () => Promise<unknown>): Promise<string> {
  try {
    await acao();
    return "sem erro";
  } catch (erro) {
    return (erro as Error).message;
  }
}

async function run(): Promise<void> {
  const ana = await createCustomer("Ana Souza", "ana@email.com");
  const bruno = await createCustomer("Bruno Lima", "bruno@email.com");

  const caneta = await createProduct("Caneta", 2.5, 100);
  const caderno = await createProduct("Caderno", 24.9, 20);
  const mochila = await createProduct("Mochila", 189.9, 3);

  const pedido = await createOrder(ana.id, [
    { productId: caneta.id, quantity: 4 },
    { productId: caderno.id, quantity: 2 },
  ]);

  check("pedido criado com id do banco", pedido.id > 0);
  check("status inicial OPEN", pedido.status === "OPEN");
  check("dois itens no pedido", pedido.items.length === 2);
  check("total somado corretamente", pedido.total === 59.8);

  check("estoque da caneta caiu para 96", (await getStock(caneta.id)) === 96);
  check("estoque do caderno caiu para 18", (await getStock(caderno.id)) === 18);

  const erroVazio = await erroDe(() => createOrder(ana.id, []));
  check("pedido sem itens e recusado", erroVazio.includes("pelo menos um item"));

  const erroCliente = await erroDe(() =>
    createOrder(9999, [{ productId: caneta.id, quantity: 1 }]),
  );
  check("cliente inexistente e recusado", erroCliente.includes("nao encontrado"));

  const estoqueAntes = await getStock(caneta.id);
  const erroEstoque = await erroDe(() =>
    createOrder(bruno.id, [
      { productId: caneta.id, quantity: 2 },
      { productId: mochila.id, quantity: 5 },
    ]),
  );
  check("estoque insuficiente e recusado", erroEstoque.includes("insuficiente"));
  check(
    "rollback devolveu o estoque da caneta",
    (await getStock(caneta.id)) === estoqueAntes,
  );

  const encontrado = await findOrderById(pedido.id);
  check(
    "busca por id traz o pedido com itens",
    encontrado !== null && encontrado.items.length === 2,
  );

  check("pedidos da Ana: 1", (await listOrdersByCustomer(ana.id)).length === 1);

  const pedidoBruno = await createOrder(bruno.id, [
    { productId: caneta.id, quantity: 5 },
  ]);

  const cancelado = await cancelOrder(pedidoBruno.id);
  check("status virou CANCELLED", cancelado.status === "CANCELLED");
  check("estoque da caneta voltou para 96", (await getStock(caneta.id)) === 96);

  const erroCancelar = await erroDe(() => cancelOrder(pedidoBruno.id));
  check("cancelar duas vezes e recusado", erroCancelar.includes("ja esta cancelado"));

  check("um pedido pendente de pagamento", (await listPendingPaymentOrders()).length === 1);

  const vendidos = await quantitySoldByProduct();
  const linhaCaneta = vendidos.find((l) => l.productId === caneta.id);
  check(
    "venda cancelada nao conta: caneta com 4",
    linhaCaneta !== undefined && linhaCaneta.quantitySold === 4,
  );

  await updateProduct(caderno.id, "Caderno 100 Folhas", 39.9);
  const relido = await findOrderById(pedido.id);
  const itemCaderno = relido?.items.find((i) => i.productId === caderno.id);
  check(
    "preco do pedido nao muda com o catalogo",
    itemCaderno !== undefined && itemCaderno.subtotal === 49.8,
  );

  console.log("");
  console.log(`  Testes OK:     ${ok}`);
  console.log(`  Testes falhos: ${falhas}`);

  if (falhas > 0) {
    process.exitCode = 1;
  }
}

async function main(): Promise<void> {
  try {
    await run();
  } catch (erro) {
    console.error("Erro inesperado:", (erro as Error).message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main();