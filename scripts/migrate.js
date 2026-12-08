const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");
const { getDatabaseConfig } = require("./database-config");
require("dotenv").config();

async function migrate() {
  const pool = new Pool(getDatabaseConfig());
  const schema = fs.readFileSync(path.join(__dirname, "..", "db", "schema.sql"), "utf8");
  await pool.query(schema);
  await pool.end();
  console.log("Migracao concluida.");
}

migrate().catch(error => {
  console.error(error);
  process.exit(1);
});
