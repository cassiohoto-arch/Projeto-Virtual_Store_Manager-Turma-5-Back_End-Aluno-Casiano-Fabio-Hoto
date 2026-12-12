// orders.test.ts
// Testes manuais do modulo de pedidos.
// Rodar com: npm run test:orders
// Antes de rodar: npm run db:setup

import pool, { query } from "../database";
import { createCustomer } from "../clients";
import { createProduct, updateProduct } from "../products";
import { getStock } from "../inventory";
import {
  createOrder,
  findOrderById,
  listOrders,
  listOrdersByCustomer,
  cancelOrder,
  listPendingPaymentOrders,
  totalOrdersAndSpentByCustomer,
  quantitySoldByProduct,
} from "../orders";

let totalOk = 0;
let totalFalhas = 0;

function check(titulo: string, condicao: boolean, detalhe: string = ""): void {
  if (condicao) {
    totalOk = totalOk + 1;
    console.log(`  [OK]    ${titulo}`);
  } else {
    totalFalhas = totalFalhas + 1;
    console.log(`  [FALHA] ${titulo} ${detalhe}`);
  }
}

async function expectError(acao: () => Promise<unknown>): Promise<string> {
  try {
    await acao();
    return "NENHUM ERRO (era esperado um erro aqui)";
  } catch (erro) {
    return (erro as Error).message;
  }
}

async function run(): Promise<void> {
  const fernanda = await createCustomer("Fernanda Alves", "fernanda@email.com");
  const gustavo = await createCustomer("Gustavo Reis", "gustavo@email.com");

  const caneta = await createProduct("Caneta Azul", 2.5, 100);
  const caderno = await createProduct("Caderno 100 Folhas", 24.9, 20);
  const mochila = await createProduct("Mochila Escolar", 189.9, 3);

  // ----------------------------------------------------------
  console.log("\n=== 1. Criar pedido ===");

  const pedido = await createOrder(fernanda.id, [
    { productId: caneta.id, quantity: 4 },
    { productId: caderno.id, quantity: 2 },
  ]);

  check("pedido criado com id do banco", pedido.id > 0);
  check("status inicial OPEN", pedido.status === "OPEN");
  check("cliente do pedido", pedido.customerName === "Fernanda Alves");
  check("dois itens no pedido", pedido.items.length === 2);
  check("total somado corretamente", pedido.total === 59.8, `(total ${pedido.total})`);

  const itemCaneta = pedido.items.find((item) => item.productId === caneta.id);
  check(
    "item guarda o preco unitario",
    itemCaneta !== undefined && itemCaneta.unitPrice === 2.5,
  );
  check(
    "subtotal = preco x quantidade",
    itemCaneta !== undefined && itemCaneta.subtotal === 10,
  );

  check("estoque da caneta caiu para 96", (await getStock(caneta.id)) === 96);
  check("estoque do caderno caiu para 18", (await getStock(caderno.id)) === 18);

  // ----------------------------------------------------------
  console.log("\n=== 2. Item repetido e consolidado ===");

  const consolidado = await createOrder(gustavo.id, [
    { productId: caneta.id, quantity: 3 },
    { productId: caneta.id, quantity: 2 },
  ]);

  check("itens repetidos viraram um so", consolidado.items.length === 1);
  check("quantidades somadas", consolidado.items[0].quantity === 5);
  check("estoque da caneta caiu para 91", (await getStock(caneta.id)) === 91);

  // ----------------------------------------------------------
  console.log("\n=== 3. Recusas esperadas ===");

  const erroSemItens = await expectError(() => createOrder(fernanda.id, []));
  check(
    "pedido sem itens e recusado",
    erroSemItens.includes("pelo menos um item"),
    `(mensagem: ${erroSemItens})`,
  );

  const erroCliente = await expectError(() =>
    createOrder(9999, [{ productId: caneta.id, quantity: 1 }]),
  );
  check(
    "cliente inexistente e recusado",
    erroCliente.includes("nao encontrado"),
    `(mensagem: ${erroCliente})`,
  );

  const erroProduto = await expectError(() =>
    createOrder(fernanda.id, [{ productId: 9999, quantity: 1 }]),
  );
  check(
    "produto inexistente e recusado",
    erroProduto.includes("Produto 9999 nao encontrado"),
    `(mensagem: ${erroProduto})`,
  );

  const erroQuantidade = await expectError(() =>
    createOrder(fernanda.id, [{ productId: caneta.id, quantity: 0 }]),
  );
  check(
    "quantidade zero e recusada",
    erroQuantidade.includes("maior que zero"),
    `(mensagem: ${erroQuantidade})`,
  );

  const erroEstoque = await expectError(() =>
    createOrder(fernanda.id, [{ productId: mochila.id, quantity: 5 }]),
  );
  check(
    "estoque insuficiente e recusado",
    erroEstoque.includes("Estoque insuficiente"),
    `(mensagem: ${erroEstoque})`,
  );
  check("estoque da mochila segue em 3", (await getStock(mochila.id)) === 3);

  // ----------------------------------------------------------
  console.log("\n=== 4. Transacao desfaz tudo quando um item falha ===");

  const cabo = await createProduct("Cabo USB", 15, 1);

  const pedidosAntes = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM orders`,
  );
  const canetaAntes = await getStock(caneta.id);

  const erroParcial = await expectError(() =>
    createOrder(fernanda.id, [
      { productId: caneta.id, quantity: 2 },
      { productId: cabo.id, quantity: 5 },
    ]),
  );

  check(
    "pedido recusado por falta de estoque",
    erroParcial.includes("Estoque insuficiente"),
    `(mensagem: ${erroParcial})`,
  );
  check(
    "estoque da caneta voltou ao valor anterior",
    (await getStock(caneta.id)) === canetaAntes,
    `(era ${canetaAntes})`,
  );
  check("estoque do cabo segue em 1", (await getStock(cabo.id)) === 1);

  const pedidosDepois = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM orders`,
  );
  check(
    "nenhum pedido foi gravado",
    pedidosDepois[0].total === pedidosAntes[0].total,
    `(antes ${pedidosAntes[0].total}, depois ${pedidosDepois[0].total})`,
  );

  // ----------------------------------------------------------
  console.log("\n=== 5. Consultas ===");

  const encontrado = await findOrderById(pedido.id);
  check(
    "busca por id traz o pedido com itens",
    encontrado !== null && encontrado.items.length === 2,
  );

  check("id inexistente devolve null", (await findOrderById(9999)) === null);

  const todos = await listOrders();
  check("listagem traz 2 pedidos", todos.length === 2, `(tem ${todos.length})`);

  const daFernanda = await listOrdersByCustomer(fernanda.id);
  check("pedidos da Fernanda: 1", daFernanda.length === 1);

  const doGustavo = await listOrdersByCustomer(gustavo.id);
  check("pedidos do Gustavo: 1", doGustavo.length === 1);

  // ----------------------------------------------------------
  console.log("\n=== 6. Relatorios ===");

  const pendentes = await listPendingPaymentOrders();
  check(
    "2 pedidos pendentes de pagamento",
    pendentes.length === 2,
    `(tem ${pendentes.length})`,
  );

  const porCliente = await totalOrdersAndSpentByCustomer();
  const linhaFernanda = porCliente.find((linha) => linha.customerId === fernanda.id);
  check(
    "Fernanda tem 1 pedido no relatorio",
    linhaFernanda !== undefined && linhaFernanda.orders === 1,
  );
  check(
    "Fernanda gastou 59,80",
    linhaFernanda !== undefined && linhaFernanda.spent === 59.8,
  );

  const vendidos = await quantitySoldByProduct();
  const linhaCaneta = vendidos.find((linha) => linha.productId === caneta.id);
  check(
    "caneta com 9 unidades vendidas",
    linhaCaneta !== undefined && linhaCaneta.quantitySold === 9,
    `(tem ${linhaCaneta?.quantitySold})`,
  );

  // ----------------------------------------------------------
  console.log("\n=== 7. Cancelamento ===");

  const cancelado = await cancelOrder(consolidado.id);
  check("status virou CANCELLED", cancelado.status === "CANCELLED");
  check(
    "estoque da caneta voltou para 96",
    (await getStock(caneta.id)) === 96,
    `(tem ${await getStock(caneta.id)})`,
  );

  const erroCancelarDuasVezes = await expectError(() =>
    cancelOrder(consolidado.id),
  );
  check(
    "cancelar o mesmo pedido duas vezes e recusado",
    erroCancelarDuasVezes.includes("ja esta cancelado"),
    `(mensagem: ${erroCancelarDuasVezes})`,
  );

  const erroCancelarInexistente = await expectError(() => cancelOrder(9999));
  check(
    "cancelar pedido inexistente e recusado",
    erroCancelarInexistente.includes("nao encontrado"),
    `(mensagem: ${erroCancelarInexistente})`,
  );

  // ----------------------------------------------------------
  console.log("\n=== 8. Pedido pago nao pode ser cancelado ===");

  // Insercao direta: o modulo de pagamentos sera criado depois.
  await query(
    `INSERT INTO payments (order_id, method, amount) VALUES ($1, 'PIX', $2)`,
    [pedido.id, pedido.total],
  );
  await query(`UPDATE orders SET status = 'PAID' WHERE id = $1`, [pedido.id]);

  const erroCancelarPago = await expectError(() => cancelOrder(pedido.id));
  check(
    "cancelar pedido pago e recusado",
    erroCancelarPago.includes("esta pago"),
    `(mensagem: ${erroCancelarPago})`,
  );

  const relidoPago = await findOrderById(pedido.id);
  check("status segue PAID", relidoPago !== null && relidoPago.status === "PAID");

  // ----------------------------------------------------------
  console.log("\n=== 9. Relatorios depois das mudancas ===");

  const pendentesFinal = await listPendingPaymentOrders();
  check(
    "nenhum pedido pendente de pagamento",
    pendentesFinal.length === 0,
    `(tem ${pendentesFinal.length})`,
  );

  const vendidosFinal = await quantitySoldByProduct();
  const canetaFinal = vendidosFinal.find((linha) => linha.productId === caneta.id);
  check(
    "venda cancelada nao conta: caneta com 4",
    canetaFinal !== undefined && canetaFinal.quantitySold === 4,
    `(tem ${canetaFinal?.quantitySold})`,
  );

  // ----------------------------------------------------------
  console.log("\n=== 10. Preco do pedido nao muda quando o catalogo muda ===");

  await updateProduct(caderno.id, "Caderno 100 Folhas", 39.9);

  const relido = await findOrderById(pedido.id);
  const itemCaderno = relido?.items.find((item) => item.productId === caderno.id);

  check(
    "subtotal segue 49,80 mesmo com o preco novo de 39,90",
    itemCaderno !== undefined && itemCaderno.subtotal === 49.8,
    `(subtotal ${itemCaderno?.subtotal})`,
  );

  // ----------------------------------------------------------
  console.log("\n=== Resultado ===");
  console.log(`  Testes OK:     ${totalOk}`);
  console.log(`  Testes falhos: ${totalFalhas}`);

  if (totalFalhas === 0) {
    console.log("  [OK] Modulo de pedidos aprovado em todos os testes.");
  } else {
    console.log("  [FALHA] Existem testes quebrados. Veja as linhas [FALHA] acima.");
    process.exitCode = 1;
  }
}

async function main(): Promise<void> {
  try {
    await run();
  } catch (erro) {
    console.error("\nErro inesperado durante os testes:", (erro as Error).message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main();
