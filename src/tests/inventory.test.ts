// inventory.test.ts
// Testes manuais do modulo de estoque.
// Rodar com: npm run test:inventory
// Antes de rodar: npm run db:setup

import pool, { query } from "../database";
import { createProduct, deleteProduct } from "../products";
import {
  findInventoryByProductId,
  getStock,
  registerEntry,
  registerExit,
  listInventory,
  listAvailableStock,
  listOutOfStock,
} from "../inventory";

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
  // ----------------------------------------------------------
  console.log("\n=== 1. Estado inicial ===");

  const teclado = await createProduct("Teclado Mecanico", 250, 5);
  const monitor = await createProduct("Monitor 24 Polegadas", 899.9, 2);
  const webcam = await createProduct("Webcam HD", 149.9, 0);

  const estoqueTeclado = await getStock(teclado.id);
  check("estoque inicial do teclado e 5", estoqueTeclado === 5, `(tem ${estoqueTeclado})`);
  check("getStock devolve number", typeof estoqueTeclado === "number");

  const itemTeclado = await findInventoryByProductId(teclado.id);
  check(
    "consulta traz nome e preco do produto junto",
    itemTeclado !== null &&
      itemTeclado.productName === "Teclado Mecanico" &&
      itemTeclado.price === 250,
  );
  check(
    "consulta traz a data de atualizacao",
    itemTeclado !== null && itemTeclado.updatedAt instanceof Date,
  );

  const produtoInexistente = await findInventoryByProductId(9999);
  check("produto inexistente devolve null", produtoInexistente === null);

  const erroEstoqueInexistente = await expectError(() => getStock(9999));
  check(
    "consultar estoque de produto inexistente e recusado",
    erroEstoqueInexistente.includes("nao encontrado"),
    `(mensagem: ${erroEstoqueInexistente})`,
  );

  // ----------------------------------------------------------
  console.log("\n=== 2. Entradas de estoque ===");

  const aposEntrada = await registerEntry(teclado.id, 10);
  check(
    "entrada de 10 sobre 5 resulta em 15",
    aposEntrada.quantity === 15,
    `(ficou ${aposEntrada.quantity})`,
  );

  const erroEntradaZero = await expectError(() => registerEntry(teclado.id, 0));
  check(
    "entrada com quantidade zero e recusada",
    erroEntradaZero.includes("maior que zero"),
    `(mensagem: ${erroEntradaZero})`,
  );

  const erroEntradaNegativa = await expectError(() =>
    registerEntry(teclado.id, -3),
  );
  check(
    "entrada com quantidade negativa e recusada",
    erroEntradaNegativa.includes("maior que zero"),
    `(mensagem: ${erroEntradaNegativa})`,
  );

  const erroEntradaFracionada = await expectError(() =>
    registerEntry(teclado.id, 2.5),
  );
  check(
    "entrada com quantidade fracionada e recusada",
    erroEntradaFracionada.includes("numero inteiro"),
    `(mensagem: ${erroEntradaFracionada})`,
  );

  const erroEntradaProdutoInexistente = await expectError(() =>
    registerEntry(9999, 5),
  );
  check(
    "entrada em produto inexistente e recusada",
    erroEntradaProdutoInexistente.includes("nao encontrado"),
    `(mensagem: ${erroEntradaProdutoInexistente})`,
  );

  // ----------------------------------------------------------
  console.log("\n=== 3. Saidas de estoque ===");

  const aposSaida = await registerExit(teclado.id, 5);
  check(
    "saida de 5 sobre 15 resulta em 10",
    aposSaida.quantity === 10,
    `(ficou ${aposSaida.quantity})`,
  );

  const erroSaidaInsuficiente = await expectError(() =>
    registerExit(teclado.id, 11),
  );
  check(
    "saida maior que o disponivel e recusada",
    erroSaidaInsuficiente.includes("Estoque insuficiente"),
    `(mensagem: ${erroSaidaInsuficiente})`,
  );

  const estoqueDepoisDaRecusa = await getStock(teclado.id);
  check(
    "o estoque nao mudou depois da recusa",
    estoqueDepoisDaRecusa === 10,
    `(tem ${estoqueDepoisDaRecusa})`,
  );

  const zerado = await registerExit(teclado.id, 10);
  check(
    "saida exata do estoque total leva a zero",
    zerado.quantity === 0,
    `(ficou ${zerado.quantity})`,
  );

  const erroSaidaComZerado = await expectError(() =>
    registerExit(teclado.id, 1),
  );
  check(
    "saida com estoque zerado e recusada",
    erroSaidaComZerado.includes("Estoque insuficiente"),
    `(mensagem: ${erroSaidaComZerado})`,
  );

  const erroSaidaNegativa = await expectError(() => registerExit(monitor.id, -1));
  check(
    "saida com quantidade negativa e recusada",
    erroSaidaNegativa.includes("maior que zero"),
    `(mensagem: ${erroSaidaNegativa})`,
  );

  // ----------------------------------------------------------
  console.log("\n=== 4. Listagens ===");

  // Insercao direta, simulando produto importado de outro sistema,
  // que ficou sem linha na tabela inventory.
  const inserido = await query<{ id: number }>(
    `INSERT INTO products (name, price) VALUES ('Produto Antigo', 25.00) RETURNING id`,
  );
  const antigoId = inserido[0].id;

  const lista = await listInventory();
  check("a listagem tem 4 produtos", lista.length === 4, `(tem ${lista.length})`);

  const antigo = lista.find((item) => item.productId === antigoId);
  check(
    "produto sem linha em inventory aparece com estoque zero",
    antigo !== undefined && antigo.quantity === 0,
  );

  const disponiveis = await listAvailableStock();
  check(
    "so o monitor tem estoque disponivel",
    disponiveis.length === 1 && disponiveis[0].productName === "Monitor 24 Polegadas",
    `(tem ${disponiveis.length})`,
  );

  const semEstoque = await listOutOfStock();
  check(
    "teclado, webcam e produto antigo estao sem estoque",
    semEstoque.length === 3,
    `(tem ${semEstoque.length})`,
  );

  // ----------------------------------------------------------
  console.log("\n=== 5. O banco tambem impede estoque negativo ===");

  // Tentativa de burlar a validacao do TypeScript, indo direto no SQL.
  // O CHECK (quantity >= 0) da tabela precisa barrar.
  const erroCheck = await expectError(() =>
    query(`UPDATE inventory SET quantity = -1 WHERE product_id = $1`, [teclado.id]),
  );
  check(
    "UPDATE direto para -1 e barrado pelo CHECK do banco",
    erroCheck.toLowerCase().includes("check"),
    `(mensagem: ${erroCheck})`,
  );

  const estoqueAposTentativa = await getStock(teclado.id);
  check(
    "o estoque continua zero depois da tentativa",
    estoqueAposTentativa === 0,
    `(tem ${estoqueAposTentativa})`,
  );

  // ----------------------------------------------------------
  console.log("\n=== 6. Remocao em cascata ===");

  await deleteProduct(webcam.id);
  const restosWebcam = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM inventory WHERE product_id = $1`,
    [webcam.id],
  );
  check(
    "remover o produto apagou o registro de estoque junto",
    restosWebcam[0].total === 0,
    `(sobraram ${restosWebcam[0].total})`,
  );

  // Limpa o produto inserido direto no banco, para o proximo
  // db:setup nao precisar lidar com ele.
  await deleteProduct(antigoId);

  // ----------------------------------------------------------
  console.log("\n=== Resultado ===");
  console.log(`  Testes OK:     ${totalOk}`);
  console.log(`  Testes falhos: ${totalFalhas}`);

  if (totalFalhas === 0) {
    console.log("  [OK] Modulo de estoque aprovado em todos os testes.");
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
