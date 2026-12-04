// database.ts
// Centraliza a conexao com o PostgreSQL.
import { Pool, types } from "pg";
import dotenv from "dotenv";

dotenv.config();

// Este parser converte todo NUMERIC (oid 1700) em number.
types.setTypeParser(1700, (valor: string) => Number(valor));

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL nao encontrada. Copie o .env.example para .env e preencha a senha.",
  );
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

// Se a conexao cair enquanto o programa roda, o erro aparece aqui
pool.on("error", (erro: Error) => {
  console.error("Erro inesperado na conexao com o banco:", erro.message);
});

/** Executa uma consulta SQL e devolve as linhas encontradas. */
export async function query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const resultado = await pool.query(sql, params);
  return resultado.rows as T[];
}

/** Testa a conexao imprimindo a data do servidor. */
export async function testConnection(): Promise<void> {
  const linhas = await query<{ now: Date }>("SELECT NOW() AS now");
  console.log("Conectado ao PostgreSQL. Hora do servidor:", linhas[0].now);
}

export default pool;
