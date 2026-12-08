const test = require("node:test");
const assert = require("node:assert/strict");
const { getDatabaseConfig } = require("../scripts/database-config");

test("requires a database connection string", () => {
  assert.throws(() => getDatabaseConfig({}), /DATABASE_URL nao configurada/);
});

test("keeps local database connections unencrypted only when explicitly selected", () => {
  assert.deepEqual(
    getDatabaseConfig({ DATABASE_URL: "postgresql://localhost/app", DATABASE_SSL: "false" }),
    { connectionString: "postgresql://localhost/app", ssl: false }
  );
});

test("validates the database certificate when TLS is enabled", () => {
  assert.deepEqual(
    getDatabaseConfig({ DATABASE_URL: "postgresql://db.example/app", DATABASE_SSL: "true" }),
    { connectionString: "postgresql://db.example/app", ssl: { rejectUnauthorized: true } }
  );
});
