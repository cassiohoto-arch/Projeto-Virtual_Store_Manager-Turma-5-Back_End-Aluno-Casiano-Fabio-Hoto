
// clients.test.ts
// Testes manuais do modulo de clientes.
// Rodar com: npm run test:clients
// Antes de rodar: npm run db:setup

import pool from "../database";
import {
  createCustomer,
  listCustomers,
  findCustomerById,
  findCustomerByEmail,
  searchCustomersByName,
  updateCustomer,
  deleteCustomer,
} from "../clients";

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
  console.log("\n=== 1. Cadastrar clientes ===");

  const ana = await createCustomer("  Ana Costa  ", "Ana@Email.com");
  check("cliente criado com id gerado pelo banco", ana.id > 0);
  check("espacos do nome foram removidos", ana.name === "Ana Costa");
  check("e-mail salvo em minusculo", ana.email === "ana@email.com");
  check("data de criacao preenchida", ana.createdAt instanceof Date);

  const carlos = await createCustomer("Carlos Souza", "carlos@email.com");
  check("segundo cliente tem id diferente", carlos.id !== ana.id);

  const beatriz = await createCustomer("Beatriz Lima", "bia@email.com");
  check("terceiro cliente cadastrado", beatriz.id > 0);

  console.log("\n=== 2. Recusas esperadas no cadastro ===");

  const erroEmailRepetido = await expectError(() =>
    createCustomer("Outra Pessoa", "ana@email.com"),
  );
  check(
    "e-mail repetido foi recusado",
    erroEmailRepetido.includes("Ja existe um cliente"),
    `(mensagem: ${erroEmailRepetido})`,
  );

  const erroNomeCurto = await expectError(() =>
    createCustomer("Jo", "jo@email.com"),
  );
  check(
    "nome com menos de 3 letras foi recusado",
    erroNomeCurto.includes("pelo menos 3 caracteres"),
    `(mensagem: ${erroNomeCurto})`,
  );

  const erroEmailInvalido = await expectError(() =>
    createCustomer("Pessoa Sem Arroba", "sem-arroba"),
  );
  check(
    "e-mail sem arroba foi recusado",
    erroEmailInvalido.includes("invalido"),
    `(mensagem: ${erroEmailInvalido})`,
  );

  console.log("\n=== 3. Consultas ===");

  const lista = await listCustomers();
  check("a lista tem 3 clientes", lista.length === 3, `(tem ${lista.length})`);

  const encontrado = await findCustomerById(ana.id);
  check(
    "busca por id encontrou a Ana",
    encontrado !== null && encontrado.name === "Ana Costa",
  );

  const naoExiste = await findCustomerById(9999);
  check("id inexistente devolve null", naoExiste === null);

  const porEmail = await findCustomerByEmail("CARLOS@EMAIL.COM");
  check(
    "busca por e-mail ignora maiuscula",
    porEmail !== null && porEmail.name === "Carlos Souza",
  );

  const porNome = await searchCustomersByName("an");
  check("busca parcial por nome achou a Ana", porNome.length === 1);

  const semResultado = await searchCustomersByName("zzz");
  check("termo inexistente devolve lista vazia", semResultado.length === 0);

  console.log("\n=== 4. Atualizacao ===");

  const atualizada = await updateCustomer(
    beatriz.id,
    "Beatriz Lima Santos",
    "beatriz@email.com",
  );
  check("nome atualizado", atualizada.name === "Beatriz Lima Santos");
  check("e-mail atualizado", atualizada.email === "beatriz@email.com");

  const erroUpdateInexistente = await expectError(() =>
    updateCustomer(9999, "Fantasma", "fantasma@email.com"),
  );
  check(
    "atualizar cliente inexistente foi recusado",
    erroUpdateInexistente.includes("nao encontrado"),
    `(mensagem: ${erroUpdateInexistente})`,
  );

  const erroUpdateEmailDeOutro = await expectError(() =>
    updateCustomer(beatriz.id, "Beatriz Lima Santos", "ana@email.com"),
  );
  check(
    "usar e-mail de outro cliente foi recusado",
    erroUpdateEmailDeOutro.includes("ja pertence a outro cliente"),
    `(mensagem: ${erroUpdateEmailDeOutro})`,
  );

  console.log("\n=== 5. Remocao ===");

  const removida = await deleteCustomer(carlos.id);
  check("cliente removido", removida.id === carlos.id);

  const depoisDeRemover = await findCustomerById(carlos.id);
  check("cliente removido nao aparece mais", depoisDeRemover === null);

  const erroDeleteInexistente = await expectError(() =>
    deleteCustomer(carlos.id),
  );
  check(
    "remover o mesmo cliente duas vezes foi recusado",
    erroDeleteInexistente.includes("nao encontrado"),
    `(mensagem: ${erroDeleteInexistente})`,
  );

  const listaFinal = await listCustomers();
  check("sobraram 2 clientes", listaFinal.length === 2, `(tem ${listaFinal.length})`);

  console.log("\n=== Resultado ===");
  console.log(`  Testes OK:     ${totalOk}`);
  console.log(`  Testes falhos: ${totalFalhas}`);

  if (totalFalhas === 0) {
    console.log("  [OK] Modulo de clientes aprovado em todos os testes.");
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

