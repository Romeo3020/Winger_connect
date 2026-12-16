import fs from "node:fs";
import path from "node:path";

function loadEnv() {
  const file = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match && process.env[match[1]!] === undefined) process.env[match[1]!] = match[2]!;
  }
}

loadEnv();

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to reset the database in production.");
  }
  const file = process.env.DATABASE_PATH || "./data/winger-connect.db";
  for (const suffix of ["", "-wal", "-shm"]) {
    const target = path.resolve(process.cwd(), `${file}${suffix}`);
    if (fs.existsSync(target)) fs.rmSync(target);
  }
  fs.rmSync(path.resolve(process.cwd(), process.env.OBJECT_STORAGE_LOCAL_ROOT || "./data/uploads"), {
    recursive: true,
    force: true,
  });
  console.log("Removed the local development database and uploads directory.");
  console.log("Run `npm run db:migrate && npm run db:seed` to rebuild demo data.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
