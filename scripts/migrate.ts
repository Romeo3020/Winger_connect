import fs from "node:fs";
import path from "node:path";

function loadEnv() {
  const file = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match && process.env[match[1]!] === undefined) {
      process.env[match[1]!] = match[2]!;
    }
  }
}

loadEnv();

async function main() {
  const { getDb, migrate, databasePath } = await import("../src/lib/db");
  const db = getDb();
  const ran = migrate(db);
  console.log(`Database: ${databasePath()}`);
  console.log(ran.length ? `Applied migrations: ${ran.join(", ")}` : "Database already up to date.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
