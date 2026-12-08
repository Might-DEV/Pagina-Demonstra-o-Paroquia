const bcrypt = require("bcryptjs");
const { Pool } = require("pg");
const { getDatabaseConfig } = require("./database-config");
require("dotenv").config();

async function createAdmin() {
  const email = process.env.ADMIN_BOOTSTRAP_EMAIL;
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  if (!email || !password || password.includes("troque")) {
    throw new Error("Configure ADMIN_BOOTSTRAP_EMAIL e ADMIN_BOOTSTRAP_PASSWORD no ambiente.");
  }
  const pool = new Pool(getDatabaseConfig());
  const hash = await bcrypt.hash(password, 12);
  await pool.query(`
    INSERT INTO users (name,email,password_hash,role)
    VALUES ('Administrador da Paroquia',$1,$2,'admin')
    ON CONFLICT (email) DO UPDATE
    SET password_hash=EXCLUDED.password_hash, role='admin', active=true, updated_at=NOW()
  `, [email.toLowerCase(), hash]);
  await pool.end();
  console.log("Administrador criado ou atualizado.");
}

createAdmin().catch(error => {
  console.error(error);
  process.exit(1);
});
