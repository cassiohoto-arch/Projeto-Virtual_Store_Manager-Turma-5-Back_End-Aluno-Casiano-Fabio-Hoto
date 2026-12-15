// inventory.test.ts
// Rodar com: npm run test:inventory

import pool from "../database";
import { createProduct } from "../products";
import {
  findInventoryByProductId,
  getStock,
  listAvailableStock,
  listInventory,
  listOutOfStock,
  registerEntry,
  registerExit,
} from "../inventory";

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
  const teclado = await createProduct("Teclado", 199.9, 10);
  const mouse = await createProduct("Mouse", 89.9, 0);

  check("estoque inicial do teclado e 10", (await getStock(teclado.id)) === 10);
  check("getStock devolve number", typeof (await getStock(teclado.id)) === "number");

  const detalhe = await findInventoryByProductId(teclado.id);
  check(
    "consulta traz nome e preco",
    detalhe !== null && detalhe.productName === "Teclado" && detalhe.price === 199.9,
  );

  const entrada = await registerEntry(teclado.id, 5);
  check("entrada soma ao estoque", entrada.quantity === 15);

  const saida = await registerExit(teclado.id, 3);
  check("saida subtrai do estoque", saida.quantity === 12);

  const erroSaldo = await erroDe(() => registerExit(teclado.id, 99));
  check("saida acima do estoque e recusada", erroSaldo.includes("insuficiente"));
  check("estoque intacto depois da recusa", (await getStock(teclado.id)) === 12);

  const erroZero = await erroDe(() => registerEntry(teclado.id, 0));
  check("quantidade zero e recusada", erroZero.includes("maior que zero"));

  const erroProduto = await erroDe(() => registerEntry(9999, 1));
  check("produto inexistente e recusado", erroProduto.includes("nao encontrado"));

  check("listagem tem dois produtos", (await listInventory()).length === 2);

  const disponiveis = await listAvailableStock();
  check("disponiveis: so o teclado", disponiveis.length === 1);

  const semEstoque = await listOutOfStock();
  check("sem estoque: so o mouse", semEstoque.length === 1);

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