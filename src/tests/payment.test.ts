// payment.test.ts
// Testes manuais do modulo de pagamentos.
// Rodar com: npm run test:payment
// Antes de rodar: npm run db:setup

import pool from "../database";
import { createCustomer } from "../clients";
import { createProduct } from "../products";
import {
  createOrder,
  findOrderById,
  cancelOrder,
  listPendingPaymentOrders,
} from "../orders";
import {
  payOrder,
  findPaymentByOrderId,
  listPayments,
  totalsByPaymentMethod,
} from "../payment";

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
  const ana = await createCustomer("Ana Pagamentos", "ana.pag@email.com");
  const fone = await createProduct("Fone Bluetooth", 150, 10);
  const copo = await createProduct("Copo Termico", 29.9, 10);

  // 150 x 2 = 300,00
  const pedido = await createOrder(ana.id, [
    { productId: fone.id, quantity: 2 },
  ]);

  // 29,90 x 2 = 59,80 — total com centavos, de proposito
  const pedidoCentavos = await createOrder(ana.id, [
    { productId: copo.id, quantity: 2 },
  ]);

  const pedidoCancelado = await createOrder(ana.id, [
    { productId: fone.id, quantity: 1 },
  ]);
  await cancelOrder(pedidoCancelado.id);

  // ----------------------------------------------------------
  console.log("\n=== 1. Estado inicial ===");

  check("pedido novo tem total de 300", pedido.total === 300, `(total ${pedido.total})`);
  check("pedido de centavos tem total de 59,80", pedidoCentavos.total === 59.8);
  check("pagamento ainda nao existe", (await findPaymentByOrderId(pedido.id)) === null);

  // ----------------------------------------------------------
  console.log("\n=== 2. Recusas antes de pagar ===");

  const erroValorMenor = await expectError(() => payOrder(pedido.id, "PIX", 100));
  check(
    "valor menor que o total e recusado",
    erroValorMenor.includes("igual ao total"),
    `(mensagem: ${erroValorMenor})`,
  );

  const erroValorMaior = await expectError(() => payOrder(pedido.id, "PIX", 350));
  check(
    "valor maior que o total e recusado",
    erroValorMaior.includes("igual ao total"),
    `(mensagem: ${erroValorMaior})`,
  );

  const erroForma = await expectError(() => payOrder(pedido.id, "CHEQUE", 300));
  check(
    "forma de pagamento fora da lista e recusada",
    erroForma.includes("CARD, BOLETO ou PIX"),
    `(mensagem: ${erroForma})`,
  );

  const erroValorZero = await expectError(() => payOrder(pedido.id, "PIX", 0));
  check(
    "valor zero e recusado",
    erroValorZero.includes("maior que zero"),
    `(mensagem: ${erroValorZero})`,
  );

  const erroPedidoInexistente = await expectError(() => payOrder(9999, "PIX", 100));
  check(
    "pagamento de pedido inexistente e recusado",
    erroPedidoInexistente.includes("nao encontrado"),
    `(mensagem: ${erroPedidoInexistente})`,
  );

  const depoisDasRecusas = await findOrderById(pedido.id);
  check(
    "o pedido continua OPEN depois de todas as recusas",
    depoisDasRecusas !== null && depoisDasRecusas.status === "OPEN",
  );
  check(
    "nenhum pagamento foi gravado nas recusas",
    (await listPayments()).length === 0,
  );

  // ----------------------------------------------------------
  console.log("\n=== 3. Pagamento valido ===");

  // "pix" em minusculo de proposito: a classe normaliza.
  const pagamento = await payOrder(pedido.id, "pix", 300);

  check("forma normalizada para maiuscula", pagamento.method === "PIX");
  check("valor chega como number", typeof pagamento.amount === "number");
  check("valor do pagamento correto", pagamento.amount === 300);
  check("data do pagamento preenchida", pagamento.paidAt instanceof Date);
  check("pedido do pagamento correto", pagamento.orderId === pedido.id);

  const pedidoPago = await findOrderById(pedido.id);
  check("o pedido passou para PAID", pedidoPago !== null && pedidoPago.status === "PAID");

  const gravado = await findPaymentByOrderId(pedido.id);
  check("o pagamento pode ser consultado pelo pedido", gravado !== null);

  // ----------------------------------------------------------
  console.log("\n=== 4. Recusas depois de pago ===");

  const erroDuplicado = await expectError(() => payOrder(pedido.id, "PIX", 300));
  check(
    "pagar o mesmo pedido duas vezes e recusado",
    erroDuplicado.includes("ja esta pago"),
    `(mensagem: ${erroDuplicado})`,
  );
  check("continua existindo um pagamento so", (await listPayments()).length === 1);

  // ----------------------------------------------------------
  console.log("\n=== 5. Pedido cancelado ===");

  const erroCancelado = await expectError(() =>
    payOrder(pedidoCancelado.id, "PIX", 150),
  );
  check(
    "pedido cancelado nao pode ser pago",
    erroCancelado.includes("cancelado"),
    `(mensagem: ${erroCancelado})`,
  );

  const aindaCancelado = await findOrderById(pedidoCancelado.id);
  check(
    "o pedido segue CANCELLED",
    aindaCancelado !== null && aindaCancelado.status === "CANCELLED",
  );

  // ----------------------------------------------------------
  console.log("\n=== 6. Total com centavos ===");

  // 29,90 x 2 daria 59.800000000000004 em JavaScript. A comparacao
  // em centavos precisa aceitar 59.8 como igual a 29,90 x 2.
  const pagamentoCentavos = await payOrder(pedidoCentavos.id, "BOLETO", 59.8);
  check(
    "pagamento de 59,80 e aceito para total de 59,80",
    pagamentoCentavos.amount === 59.8,
    `(amount ${pagamentoCentavos.amount})`,
  );

  const copoPago = await findOrderById(pedidoCentavos.id);
  check("o pedido de centavos ficou PAID", copoPago !== null && copoPago.status === "PAID");

    // Pedido de um item so: 29,90 x 1.
  
  const pedidoAvulso = await createOrder(ana.id, [
    { productId: copo.id, quantity: 1 },
  ]);

  const pagamentoAvulso = await payOrder(pedidoAvulso.id, "PIX", 29.9);
  check(
    "pedido de 29,90 aceita pagamento de 29.9",
    pagamentoAvulso.amount === 29.9,
    `(amount ${pagamentoAvulso.amount})`,
  );

  // ----------------------------------------------------------
  console.log("\n=== 7. Consultas e relatorios ===");

  const todos = await listPayments();
  check("tres pagamentos registrados", todos.length === 3, `(tem ${todos.length})`);

  const porForma = await totalsByPaymentMethod();

  const pix = porForma.find((linha) => linha.method === "PIX");
  check(
    "PIX: 2 pagamentos e 300 + 29,90",
    pix !== undefined && pix.payments === 2 && pix.total === 329.9,
    `(${pix?.payments} pagamentos, total ${pix?.total})`,
  );

  const boleto = porForma.find((linha) => linha.method === "BOLETO");
  check(
    "BOLETO: 1 pagamento de 59,80",
    boleto !== undefined && boleto.payments === 1 && boleto.total === 59.8,
  );

  check("CARD nao aparece, pois nao houve pagamento", porForma.length === 2);

  const pendentes = await listPendingPaymentOrders();
  check(
    "nenhum pedido pendente de pagamento",
    pendentes.length === 0,
    `(tem ${pendentes.length})`,
  );

  // ----------------------------------------------------------
  console.log("\n=== Resultado ===");
  console.log(`  Testes OK:     ${totalOk}`);
  console.log(`  Testes falhos: ${totalFalhas}`);

  if (totalFalhas === 0) {
    console.log("  [OK] Modulo de pagamentos aprovado em todos os testes.");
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
