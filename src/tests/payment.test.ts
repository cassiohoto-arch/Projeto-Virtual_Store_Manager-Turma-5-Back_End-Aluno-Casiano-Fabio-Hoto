// payment.test.ts
// Rodar com: npm run test:payment

import pool from "../database";
import { createCustomer } from "../clients";
import { createProduct } from "../products";
import { cancelOrder, createOrder, findOrderById } from "../orders";
import {
  findPaymentByOrderId,
  listPayments,
  payOrder,
  totalsByPaymentMethod,
} from "../payment";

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
  const fone = await createProduct("Fone", 150, 10);
  const copo = await createProduct("Copo Termico", 29.9, 10);

  const pedido = await createOrder(ana.id, [{ productId: fone.id, quantity: 2 }]);
  const pedidoCentavos = await createOrder(ana.id, [
    { productId: copo.id, quantity: 2 },
  ]);

  check("pedido tem total de 300", pedido.total === 300);
  check("pedido de centavos tem total de 59,80", pedidoCentavos.total === 59.8);
  check("pagamento ainda nao existe", (await findPaymentByOrderId(pedido.id)) === null);

  const erroMenor = await erroDe(() => payOrder(pedido.id, "PIX", 100));
  check("valor menor que o total e recusado", erroMenor.includes("igual ao total"));

  const erroMaior = await erroDe(() => payOrder(pedido.id, "PIX", 350));
  check("valor maior que o total e recusado", erroMaior.includes("igual ao total"));

  const erroForma = await erroDe(() => payOrder(pedido.id, "CHEQUE", 300));
  check("forma invalida e recusada", erroForma.includes("CARD, BOLETO ou PIX"));

  const erroInexistente = await erroDe(() => payOrder(9999, "PIX", 100));
  check("pedido inexistente e recusado", erroInexistente.includes("nao encontrado"));

  const depoisDasRecusas = await findOrderById(pedido.id);
  check(
    "pedido continua OPEN depois das recusas",
    depoisDasRecusas !== null && depoisDasRecusas.status === "OPEN",
  );

  const pagamento = await payOrder(pedido.id, "pix", 300);
  check("forma normalizada para maiuscula", pagamento.method === "PIX");
  check("valor do pagamento correto", pagamento.amount === 300);
  check("data do pagamento preenchida", pagamento.paidAt instanceof Date);

  const pedidoPago = await findOrderById(pedido.id);
  check("o pedido passou para PAID", pedidoPago !== null && pedidoPago.status === "PAID");

  const erroDuplicado = await erroDe(() => payOrder(pedido.id, "PIX", 300));
  check("pagar duas vezes e recusado", erroDuplicado.includes("ja esta pago"));

  const pedidoCancelado = await createOrder(ana.id, [
    { productId: fone.id, quantity: 1 },
  ]);
  await cancelOrder(pedidoCancelado.id);

  const erroCancelado = await erroDe(() =>
    payOrder(pedidoCancelado.id, "PIX", 150),
  );
  check("pedido cancelado nao pode ser pago", erroCancelado.includes("cancelado"));

  const pagamentoCentavos = await payOrder(pedidoCentavos.id, "BOLETO", 59.8);
  check(
    "total de 59,80 aceita pagamento de 59.8",
    pagamentoCentavos.amount === 59.8,
  );

  check("dois pagamentos registrados", (await listPayments()).length === 2);

  const porForma = await totalsByPaymentMethod();
  const pix = porForma.find((l) => l.method === "PIX");
  check(
    "PIX com um pagamento de 300",
    pix !== undefined && pix.payments === 1 && pix.total === 300,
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