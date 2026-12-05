// setup.ts
// Cria o banco "virtual_store" 
// Rodar com: npm run db:setup

import fs from "fs";
import path from "path";
import { Client } from "pg";
import dotenv from "dotenv";

dotenv.config();

const DATABASE_NAME = "virtual_store";

// Troca apenas o nome do banco na connection string do .env,
function connectionStringFor(databaseName: string): string {
  const base = process.env.DATABASE_URL;

  if (base === undefined) {
    throw new Error(
      "DATABASE_URL nao encontrada. Crie o arquivo .env a partir do .env.example.",
    );
  }

  const url = new URL(base);
  url.pathname = "/" + databaseName;
  return url.toString();
}

// ------------------------------------------------------------
// Passo 1: o banco precisa existir antes de receber tabelas.
// ------------------------------------------------------------
async function createDatabaseIfNeeded(): Promise<void> {
  const client = new Client({
    connectionString: connectionStringFor("postgres"),
  });

  try {
    await client.connect();

    const existente = await client.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [DATABASE_NAME],
    );

    if ((existente.rowCount ?? 0) === 0) {
            await client.query(`CREATE DATABASE ${DATABASE_NAME}`);
      console.log(`Banco "${DATABASE_NAME}" criado.`);
    } else {
      console.log(`Banco "${DATABASE_NAME}" ja existia.`);
    }
  } finally {
    await client.end();
  }
}

// ------------------------------------------------------------
// Passo 2: localizar o schema.sql 
// ------------------------------------------------------------
function findSchemaPath(): string {
  const tentativas = [
    path.join(__dirname, "..", "database", "schema.sql"),
    path.join(process.cwd(), "database", "schema.sql"),
  ];

  for (const tentativa of tentativas) {
    if (fs.existsSync(tentativa)) {
      return tentativa;
    }
  }

  throw new Error(
    "database/schema.sql nao encontrado. Confira se o arquivo esta na pasta database.",
  );
}

// ------------------------------------------------------------
// Passo 3: executar o script SQL.
// ------------------------------------------------------------
async function applySchema(): Promise<void> {
  const schemaPath = findSchemaPath();
  const sql = fs.readFileSync(schemaPath, "utf8");

  const client = new Client({
    connectionString: connectionStringFor(DATABASE_NAME),
  });

  try {
    await client.connect();
    await client.query(sql);
    console.log("Estrutura das tabelas aplicada com sucesso.");
  } finally {
    await client.end();
  }
}

// ------------------------------------------------------------
// Passo 4: conferir o resultado direto no banco.
// ------------------------------------------------------------
async function listTables(): Promise<void> {
  const client = new Client({
    connectionString: connectionStringFor(DATABASE_NAME),
  });

  try {
    await client.connect();

    const tabelas = await client.query<{ table_name: string }>(
      `SELECT table_name
         FROM information_schema.tables
        WHERE table_schema = 'public'
        ORDER BY table_name`,
    );

    console.log("Tabelas no banco:");
    for (const tabela of tabelas.rows) {
      console.log("  - " + tabela.table_name);
    }
  } finally {
    await client.end();
  }
}

async function main(): Promise<void> {
  try {
    await createDatabaseIfNeeded();
    await applySchema();
    await listTables();
    console.log("Banco pronto para uso.");
  } catch (erro) {
    console.error("Falha ao preparar o banco:", (erro as Error).message);
    process.exitCode = 1;
  }
}

main();
