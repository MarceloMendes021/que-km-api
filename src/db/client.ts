import { Pool } from "pg";
import dotenv from "dotenv";

dotenv.config();

export const db = new Pool({
  connectionString: process.env.NODE_ENV === "test" ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === "test" ? false : { rejectUnauthorized: false },
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 30000,
});

db.on("error", (err: Error) => {
  console.error("❌ Erro inesperado no banco de dados:", err);
});

if (process.env.NODE_ENV !== "test") {
  db.query("SELECT 1")
    .then(() => console.log("✅ Banco de dados conectado"))
    .catch((err: Error) => console.error("❌ Erro ao conectar:", err));
}
