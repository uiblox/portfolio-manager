import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "./db.js";
import { createApp } from "./app.js";
import { yahooProvider } from "./prices.js";

const dir = path.dirname(fileURLToPath(import.meta.url));
const db = openDb(process.env.DB_FILE ?? path.join(dir, "../data/portfolio.db"));
const port = Number(process.env.PORT ?? 3001);
createApp(db, yahooProvider).listen(port, () => console.log(`API on http://localhost:${port}`));
