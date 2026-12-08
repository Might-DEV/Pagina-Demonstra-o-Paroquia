const fs = require("fs");

function getDatabaseConfig(env = process.env) {
  if (!env.DATABASE_URL) {
    throw new Error("DATABASE_URL nao configurada");
  }

  if (env.DATABASE_SSL !== "true") {
    return { connectionString: env.DATABASE_URL, ssl: false };
  }

  const ssl = { rejectUnauthorized: true };
  if (env.DATABASE_CA) {
    ssl.ca = fs.readFileSync(env.DATABASE_CA, "utf8");
  }

  return { connectionString: env.DATABASE_URL, ssl };
}

module.exports = { getDatabaseConfig };
