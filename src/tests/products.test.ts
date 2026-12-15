// products.test.ts
// Testes do modulo de produtos.
// Rodar com: npm run test:products

import pool from "../database";
import {
  createProduct,
  deleteProduct,
  findProductById,
  listProducts,
  searchProductsByName,
  updateProduct,
} from "../products";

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

  check("cadastro devolve id do banco", teclado.id > 0);
  check("preco vem como number", typeof teclado.price === "number");
  check("estoque inicial gravado", teclado.stock === 10);

  const lista = await listProducts();
  check("listagem traz o produto", lista.length === 1);

  const encontrado = await findProductById(teclado.id);
  check(
    "busca por id encontra o produto",
    encontrado !== null && encontrado.name === "Teclado",
  );
  check("id inexistente devolve null", (await findProductById(9999)) === null);

  await createProduct("Mouse", 89.9, 5);
  const busca = await searchProductsByName("mou");
  check(
    "busca por nome filtra",
    busca.length === 1 && busca[0].name === "Mouse",
  );

  const atualizado = await updateProduct(teclado.id, "Teclado ABNT2", 249.9);
  check(
    "atualizacao altera nome e preco",
    atualizado.name === "Teclado ABNT2" && atualizado.price === 249.9,
  );

  const erroNome = await erroDe(() => createProduct("A", 10, 0));
  check("nome curto e recusado", erroNome.includes("2 caracteres"));

  const erroPreco = await erroDe(() => createProduct("Produto X", -5, 0));
  check("preco negativo e recusado", erroPreco.includes("maior que zero"));

  const removido = await deleteProduct(teclado.id);
  check("remocao devolve o produto apagado", removido.id === teclado.id);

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