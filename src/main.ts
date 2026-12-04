// main.ts
// Versao inicial: apenas testa a conexao com o banco.

import pool, { testConnection } from "./database";

async function main(): Promise<void> {
  try {
    await testConnection();
    console.log("Ambiente configurado com sucesso.");
  } catch (erro) {
    console.error("Falha ao conectar no banco:", (erro as Error).message);
    process.exitCode = 1;
  } finally {
    // Fecha o pool para o processo terminar sem ficar travado.
    await pool.end();
  }
}

main();