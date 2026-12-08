const path = require("path");
const crypto = require("crypto");
const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { Pool } = require("pg");
const { getDatabaseConfig } = require("./scripts/database-config");
require("dotenv").config();

const app = express();
const port = Number(process.env.PORT || 3000);
const pool = new Pool(getDatabaseConfig());

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: process.env.APP_URL || true, credentials: true }));
app.use("/api/mercadopago/webhook", express.raw({ type: "application/json" }));
app.use(express.json({ limit: "1mb" }));

function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: "8h" });
}

function auth(requiredRole) {
  return async (req, res, next) => {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) return res.status(401).json({ error: "Autenticacao necessaria." });
    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ error: "Sessao invalida ou expirada." });
    }
    try {
      const result = await pool.query(
        "SELECT id,role,active FROM users WHERE id=$1",
        [payload.sub]
      );
      const user = result.rows[0];
      if (!user || !user.active) {
        return res.status(401).json({ error: "Sessao invalida ou expirada." });
      }
      if (requiredRole && user.role !== requiredRole) {
        return res.status(403).json({ error: "Acesso nao autorizado." });
      }
      req.user = { sub: user.id, role: user.role };
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

function normalizeCpf(value = "") {
  return value.replace(/\D/g, "").slice(0, 11);
}

async function mercadoPago(pathname, options = {}) {
  if (!process.env.MERCADO_PAGO_ACCESS_TOKEN) throw new Error("MERCADO_PAGO_ACCESS_TOKEN nao configurado");
  const response = await fetch(`https://api.mercadopago.com${pathname}`, {
    ...options,
    headers: {
      "Authorization": `Bearer ${process.env.MERCADO_PAGO_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": options.idempotencyKey || crypto.randomUUID(),
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.message || data.error || "Erro no Mercado Pago";
    const error = new Error(message);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

async function audit(actorId, action, entityType, entityId, details) {
  await pool.query(
    "INSERT INTO audit_logs (actor_id,action,entity_type,entity_id,details) VALUES ($1,$2,$3,$4,$5)",
    [actorId || null, action, entityType || null, entityId || null, JSON.stringify(details || {})]
  );
}

app.get("/api/health", async (req, res) => {
  await pool.query("SELECT 1");
  res.json({ ok: true });
});

app.post("/api/auth/register", async (req, res, next) => {
  try {
    const { name, email, phone, cpf, password, community, consentRanking, consentReminders } = req.body;
    if (!name || !email || !password || password.length < 8) {
      return res.status(400).json({ error: "Informe nome, e-mail e uma senha com 8 caracteres." });
    }
    const hash = await bcrypt.hash(password, 12);
    const result = await pool.query(
      `INSERT INTO users (name,email,phone,cpf,password_hash,community,consent_ranking,consent_reminders)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (email) DO NOTHING
       RETURNING id,name,email,role,community,consent_ranking,consent_reminders`,
      [name.trim(), email.trim().toLowerCase(), phone || null, normalizeCpf(cpf), hash,
       community || null, Boolean(consentRanking), consentReminders !== false]
    );
    if (!result.rows.length) return res.status(409).json({ error: "Este e-mail ja esta cadastrado." });
    const user = result.rows[0];
    await audit(user.id, "fiel_cadastrado", "user", user.id, { email: user.email });
    res.status(201).json({ token: signToken(user), user });
  } catch (error) { next(error); }
});

app.post("/api/auth/login", async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: "Informe e-mail e senha." });
    const result = await pool.query(
      "SELECT id,name,email,password_hash,role,community,consent_ranking,consent_reminders,active FROM users WHERE email=$1",
      [email.trim().toLowerCase()]
    );
    const user = result.rows[0];
    if (!user || !user.active || !user.password_hash) return res.status(401).json({ error: "Credenciais invalidas." });
    if (!(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ error: "Credenciais invalidas." });
    const safe = { id:user.id, name:user.name, email:user.email, role:user.role, community:user.community };
    res.json({ token: signToken(user), user: safe });
  } catch (error) { next(error); }
});

app.get("/api/auth/me", auth(), async (req, res, next) => {
  try {
    const result = await pool.query(
      "SELECT id,name,email,phone,cpf,role,community,consent_ranking,consent_reminders,monthly_commitment FROM users WHERE id=$1",
      [req.user.sub]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Usuario nao encontrado." });
    res.json({ user: result.rows[0] });
  } catch (error) { next(error); }
});

app.patch("/api/auth/me", auth(), async (req, res, next) => {
  try {
    const { name, phone, cpf, community, consentRanking, consentReminders } = req.body;
    const result = await pool.query(
      `UPDATE users SET name=COALESCE($1,name),phone=COALESCE($2,phone),cpf=COALESCE($3,cpf),
       community=COALESCE($4,community),consent_ranking=COALESCE($5,consent_ranking),
       consent_reminders=COALESCE($6,consent_reminders),updated_at=NOW()
       WHERE id=$7 RETURNING id,name,email,phone,cpf,role,community,consent_ranking,consent_reminders`,
      [name || null, phone || null, normalizeCpf(cpf) || null, community || null,
       typeof consentRanking === "boolean" ? consentRanking : null,
       typeof consentReminders === "boolean" ? consentReminders : null, req.user.sub]
    );
    await audit(req.user.sub, "perfil_atualizado", "user", req.user.sub, {});
    res.json({ user: result.rows[0] });
  } catch (error) { next(error); }
});

app.get("/api/campaigns", async (req, res, next) => {
  try {
    const result = await pool.query("SELECT id,name,description,goal FROM campaigns WHERE active=true ORDER BY created_at DESC");
    res.json({ campaigns: result.rows });
  } catch (error) { next(error); }
});

app.get("/api/donations/me", auth(), async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT d.id,d.amount,d.kind,d.frequency,d.status,d.manual,d.receipt_number,d.paid_at,d.created_at,c.name campaign_name
       FROM donations d LEFT JOIN campaigns c ON c.id=d.campaign_id
       WHERE d.user_id=$1 ORDER BY d.created_at DESC`,
      [req.user.sub]
    );
    res.json({ donations: result.rows });
  } catch (error) { next(error); }
});

app.post("/api/donations/checkout", auth(), async (req, res, next) => {
  try {
    const { amount, campaignId, kind = "oferta", frequency = "one_time" } = req.body;
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount < 5) {
      return res.status(400).json({ error: "Valor minimo: R$ 5,00." });
    }
    if (!["oferta", "dizimo", "campanha"].includes(kind)) return res.status(400).json({ error: "Tipo invalido." });
    if (!["one_time", "monthly"].includes(frequency)) return res.status(400).json({ error: "Periodicidade invalida." });

    const userResult = await pool.query("SELECT id,name,email,phone,cpf FROM users WHERE id=$1", [req.user.sub]);
    const user = userResult.rows[0];
    if (!user) return res.status(404).json({ error: "Usuario nao encontrado." });

    const donationResult = await pool.query(
      `INSERT INTO donations (user_id,campaign_id,amount,kind,frequency,due_date)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [user.id, campaignId || null, numericAmount, kind, frequency,
       frequency === "monthly" ? new Date().toISOString().slice(0, 10) : null]
    );
    const donation = donationResult.rows[0];

    const preference = await mercadoPago("/checkout/preferences", {
      idempotencyKey: donation.id,
      method: "POST",
      body: JSON.stringify({
        purpose: "wallet_purchase",
        statement_descriptor: "PAROQUIA SAO PAULO",
        external_reference: donation.id,
        notification_url: `${process.env.APP_URL}/api/mercadopago/webhook`,
        back_urls: {
          success: `${process.env.APP_URL}/donacao.html?status=approved`,
          pending: `${process.env.APP_URL}/donacao.html?status=pending`,
          failure: `${process.env.APP_URL}/donacao.html?status=rejected`
        },
        auto_return: "approved",
        payer: {
          name: user.name,
          email: user.email,
          phone: user.phone ? { number: user.phone } : undefined,
          identification: user.cpf ? { type: "CPF", number: user.cpf } : undefined
        },
        items: [{
          id: donation.id,
          title: kind === "dizimo" ? "Dizimo paroquial" : "Contribuicao paroquial",
          description: kind === "dizimo" ? "Contribuicao mensal a Paroquia" : "Contribuicao a Paroquia Sao Paulo Apostolo",
          quantity: 1,
          currency_id: "BRL",
          unit_price: numericAmount
        }],
        metadata: { donation_id: donation.id, campaign_id: campaignId || null, frequency }
      })
    });

    await pool.query(
      "UPDATE donations SET provider_preference_id=$1,updated_at=NOW() WHERE id=$2",
      [preference.id, donation.id]
    );
    await audit(user.id, "checkout_criado", "donation", donation.id, { amount:numericAmount, kind, frequency });
    res.status(201).json({ donationId: donation.id, initPoint: preference.init_point });
  } catch (error) { next(error); }
});

app.post("/api/mercadopago/webhook", async (req, res, next) => {
  try {
    if (process.env.MERCADO_PAGO_WEBHOOK_SECRET) {
      const signature = req.headers["x-signature"] || "";
      const requestId = req.headers["x-request-id"] || "";
      if (!signature || !requestId) return res.status(401).json({ error: "Webhook sem assinatura." });
      const tsMatch = signature.match(/ts=([^,]+)/);
      const v1Match = signature.match(/v1=([a-f0-9]+)/i);
      if (!tsMatch || !v1Match) return res.status(401).json({ error: "Assinatura invalida." });
      const manifest = `id:${requestId};request_timestamp:${tsMatch[1]};`;
      const expected = crypto.createHmac("sha256", process.env.MERCADO_PAGO_WEBHOOK_SECRET)
        .update(manifest)
        .digest("hex");
      if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(v1Match[1]))) {
        return res.status(401).json({ error: "Assinatura invalida." });
      }
    }
    const payload = req.body && Buffer.isBuffer(req.body) ? JSON.parse(req.body.toString("utf8")) : req.body;
    const paymentId = payload.data?.id || req.query["data.id"];
    if (!paymentId) return res.status(200).json({ received: true });

    const payment = await mercadoPago(`/v1/payments/${paymentId}`);
    const donationId = payment.external_reference || payment.metadata?.donation_id;
    if (!donationId) return res.status(200).json({ received: true });

    let status = "pending";
    if (["approved"].includes(payment.status)) status = "approved";
    if (["rejected", "cancelled", "charged_back"].includes(payment.status)) status = "rejected";
    if (["refunded"].includes(payment.status)) status = "refunded";

    const result = await pool.query(
      `UPDATE donations SET status=$1,provider_payment_id=$2,paid_at=CASE WHEN $1='approved' THEN COALESCE(paid_at,NOW()) ELSE paid_at END,
       receipt_number=COALESCE(receipt_number,'PSA-'||to_char(NOW(),'YYYY')||'-'||upper(substr(id::text,1,8))),
       updated_at=NOW() WHERE id=$3 RETURNING id,user_id,status`,
      [status, String(paymentId), donationId]
    );
    if (result.rows[0]?.user_id) {
      await audit(result.rows[0].user_id, "pagamento_atualizado", "donation", donationId,
        { provider_status: payment.status, status });
    }
    res.status(200).json({ received: true });
  } catch (error) { next(error); }
});

app.post("/api/admin/donations/manual", auth("admin"), async (req, res, next) => {
  try {
    const { userId, amount, kind = "dizimo", frequency = "one_time", dueDate, notes } = req.body;
    if (!userId || !Number(amount) || Number(amount) <= 0) return res.status(400).json({ error: "Informe fiel e valor." });
    const result = await pool.query(
      `INSERT INTO donations (user_id,amount,kind,frequency,status,manual,paid_at,due_date,notes,receipt_number)
       VALUES ($1,$2,$3,$4,'approved',true,NOW(),$5,$6,'MANUAL-'||to_char(NOW(),'YYYYMMDD')||'-'||upper(substr(gen_random_uuid()::text,1,8)))
       RETURNING *`,
      [userId, Number(amount), kind, frequency, dueDate || null, notes || null]
    );
    await audit(req.user.sub, "doacao_manual_registrada", "donation", result.rows[0].id, { amount: Number(amount) });
    res.status(201).json({ donation: result.rows[0] });
  } catch (error) { next(error); }
});

app.get("/api/admin/dashboard", auth("admin"), async (req, res, next) => {
  try {
    const month = req.query.month || new Date().toISOString().slice(0, 7);
    const totals = await pool.query(`
      SELECT COALESCE(SUM(amount) FILTER (WHERE status='approved'),0) total,
             COUNT(DISTINCT user_id) FILTER (WHERE status='approved') donors,
             COALESCE(SUM(amount) FILTER (WHERE status='approved' AND kind='dizimo'),0) tithes
      FROM donations WHERE date_trunc('month',COALESCE(paid_at,created_at))=($1::date)
    `, [`${month}-01`]);
    const ranking = await pool.query(`
      SELECT u.id,u.name,u.consent_ranking,COALESCE(SUM(d.amount),0) amount
      FROM donations d JOIN users u ON u.id=d.user_id
      WHERE d.status='approved' AND date_trunc('month',d.paid_at)=($1::date)
      GROUP BY u.id,u.name,u.consent_ranking ORDER BY amount DESC LIMIT 10
    `, [`${month}-01`]);
    const monthly = await pool.query(`
      SELECT to_char(month_bucket,'YYYY-MM') AS month,COALESCE(SUM(amount),0) AS amount
      FROM (
        SELECT date_trunc('month',paid_at) AS month_bucket,amount FROM donations
        WHERE status='approved' AND paid_at >= NOW()-INTERVAL '12 months'
      ) s GROUP BY month_bucket ORDER BY month_bucket
    `);
    res.json({ month, totals: totals.rows[0], ranking: ranking.rows, monthly: monthly.rows });
  } catch (error) { next(error); }
});

app.get("/api/admin/users", auth("admin"), async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT u.id,u.name,u.email,u.phone,u.community,u.monthly_commitment,u.consent_ranking,u.consent_reminders,u.active,
       COALESCE(SUM(d.amount) FILTER (WHERE d.status='approved'),0) lifetime_total
       FROM users u LEFT JOIN donations d ON d.user_id=u.id
       WHERE u.role='fiel'
       GROUP BY u.id ORDER BY u.name`
    );
    res.json({ users: result.rows });
  } catch (error) { next(error); }
});

app.patch("/api/admin/users/:id", auth("admin"), async (req, res, next) => {
  try {
    const { monthlyCommitment, community, active } = req.body;
    const result = await pool.query(
      `UPDATE users SET monthly_commitment=$1,community=COALESCE($2,community),
       active=COALESCE($3,active),updated_at=NOW() WHERE id=$4
       RETURNING id,name,email,monthly_commitment,community,active`,
      [monthlyCommitment === null ? null : Number(monthlyCommitment), community || null,
       typeof active === "boolean" ? active : null, req.params.id]
    );
    await audit(req.user.sub, "fiel_atualizado", "user", req.params.id, { monthlyCommitment, community, active });
    res.json({ user: result.rows[0] });
  } catch (error) { next(error); }
});

app.get("/api/admin/pending", auth("admin"), async (req, res, next) => {
  try {
    const month = req.query.month || new Date().toISOString().slice(0, 7);
    const result = await pool.query(`
      SELECT u.id,u.name,u.email,u.phone,u.community,u.monthly_commitment,
             COALESCE(SUM(d.amount) FILTER (WHERE d.status='approved'),0) paid_this_month
      FROM users u LEFT JOIN donations d
        ON d.user_id=u.id AND d.status='approved'
        AND date_trunc('month',COALESCE(d.paid_at,d.created_at))=($1::date)
      WHERE u.role='fiel' AND u.active=true AND u.monthly_commitment>0
      GROUP BY u.id
      HAVING COALESCE(SUM(d.amount) FILTER (WHERE d.status='approved'),0) < u.monthly_commitment
      ORDER BY u.name
    `, [`${month}-01`]);
    res.json({ pending: result.rows });
  } catch (error) { next(error); }
});

app.post("/api/admin/reminders/run", auth("admin"), async (req, res, next) => {
  try {
    const pending = await pool.query(`
      SELECT u.id,u.name,u.email,u.phone,u.monthly_commitment,u.consent_reminders
      FROM users u WHERE u.role='fiel' AND u.active=true AND u.consent_reminders=true
        AND u.monthly_commitment>0
    `);
    let scheduled = 0;
    for (const user of pending.rows) {
      const existing = await pool.query(
        `SELECT 1 FROM reminders WHERE user_id=$1 AND status='scheduled' AND scheduled_at>=NOW() LIMIT 1`,
        [user.id]
      );
      if (existing.rows.length) continue;
      await pool.query(
        `INSERT INTO reminders (user_id,channel,scheduled_at,message)
         VALUES ($1,$2,NOW()+INTERVAL '1 hour',$3)`,
        [user.id, user.phone ? "whatsapp" : "email",
         `Olá, ${user.name}. Este é um lembrete da contribuição mensal da Paróquia. Você pode realizar sua doação pelo site.`]
      );
      scheduled++;
    }
    await audit(req.user.sub, "lembretes_agendados", "reminder", null, { scheduled });
    res.json({ scheduled });
  } catch (error) { next(error); }
});

app.use(express.static(path.join(__dirname), {
  index: "index.html",
  extensions: ["html"]
}));

app.use((error, req, res, next) => {
  console.error(error);
  const status = error.status || 500;
  res.status(status).json({
    error: status === 500 ? "Erro interno do servidor." : error.message
  });
});

app.listen(port, () => {
  console.log(`Servidor da paroquia iniciado na porta ${port}`);
});
