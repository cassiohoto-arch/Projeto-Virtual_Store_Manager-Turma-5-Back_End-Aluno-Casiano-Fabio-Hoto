// clients.test.ts
// Rodar com: npm run test:clients

import pool from "../database";
import {
  createCustomer,
  deleteCustomer,
  findCustomerById,
  listCustomers,
  searchCustomersByName,
  updateCustomer,
} from "../clients";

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

  check("cadastro devolve id do banco", ana.id > 0);
  check("nome gravado", ana.name === "Ana Souza");
  check("email gravado", ana.email === "ana@email.com");

  await createCustomer("Bruno Lima", "bruno@email.com");

  const lista = await listCustomers();
  check("listagem traz dois clientes", lista.length === 2);

  const encontrado = await findCustomerById(ana.id);
  check(
    "busca por id encontra o cliente",
    encontrado !== null && encontrado.name === "Ana Souza",
  );
  check("id inexistente devolve null", (await findCustomerById(9999)) === null);

  const busca = await searchCustomersByName("bru");
  check(
    "busca por nome filtra",
    busca.length === 1 && busca[0].name === "Bruno Lima",
  );

  const atualizado = await updateCustomer(ana.id, "Ana Souza Lima", "ana@email.com");
  check(
    "atualizacao altera o nome",
    atualizado.name === "Ana Souza Lima",
  );

  const erroNome = await erroDe(() => createCustomer("", "vazio@email.com"));
  check("nome vazio e recusado", erroNome.includes("nome"));

  const erroEmail = await erroDe(() => createCustomer("Carlos", "ana@email.com"));
  check("email repetido e recusado", erroEmail.includes("email"));

  const removido = await deleteCustomer(ana.id);
  check("remocao devolve o cliente apagado", removido.id === ana.id);
  check("listagem final tem um cliente", (await listCustomers()).length === 1);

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