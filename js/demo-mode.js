(function () {
  const isGitHubPages = /\.github\.io$/i.test(location.hostname);
  const isLocalDemo = new URLSearchParams(location.search).get("demo") === "1";
  const enabled = isGitHubPages || isLocalDemo;

  if (!enabled) {
    window.parishDemo = { enabled: false };
    return;
  }

  const USERS_KEY = "paroquiaDemoUsersV1";
  const DONATIONS_KEY = "paroquiaDemoDonationsV1";
  const ADMIN_TOKEN = "demo-admin-session";
  const adminUser = {
    id: "demo-admin",
    name: "Administrador de demonstração",
    email: "admin@demo.local",
    role: "admin",
    community: null,
    active: true,
    consent_ranking: false,
    consent_reminders: false,
    monthly_commitment: null
  };

  function readList(key) {
    const stored = localStorage.getItem(key);
    if (stored === null) return [];
    const value = JSON.parse(stored);
    if (!Array.isArray(value)) {
      throw new Error("Os dados DEMO deste navegador estão inválidos. Limpe os dados do site e tente novamente.");
    }
    return value;
  }

  function saveList(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  async function hashPassword(password) {
    const bytes = new TextEncoder().encode(password);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  }

  function userView(user) {
    const { password_hash, ...safeUser } = user;
    return safeUser;
  }

  function actorFor(options, users) {
    const headers = options.headers || {};
    const authorization = headers.Authorization || headers.authorization || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (token === ADMIN_TOKEN) return adminUser;
    if (token.startsWith("demo-user:")) {
      return users.find(user => user.id === token.slice("demo-user:".length) && user.active);
    }
    return null;
  }

  function requireActor(actor, role) {
    if (!actor) throw new Error("Sessão DEMO inválida ou expirada.");
    if (role && actor.role !== role) throw new Error("Acesso não autorizado no modo DEMO.");
    return actor;
  }

  function monthOf(donation) {
    return String(donation.paid_at || donation.created_at).slice(0, 7);
  }

  async function api(path, options) {
    const request = options || {};
    const method = (request.method || "GET").toUpperCase();
    const url = new URL(path, location.href);
    const route = url.pathname;
    const body = request.body ? JSON.parse(request.body) : {};
    const users = readList(USERS_KEY);

    if (route === "/api/auth/register" && method === "POST") {
      const name = String(body.name || "").trim();
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
        throw new Error("Informe nome, e-mail válido e uma senha com pelo menos 8 caracteres.");
      }
      if (email === adminUser.email || users.some(user => user.email === email)) {
        throw new Error("Este e-mail já está cadastrado nesta demonstração.");
      }
      const user = {
        id: crypto.randomUUID(),
        name,
        email,
        password_hash: await hashPassword(password),
        role: "fiel",
        community: String(body.community || "").trim() || null,
        active: true,
        consent_ranking: Boolean(body.consentRanking),
        consent_reminders: body.consentReminders !== false,
        monthly_commitment: null,
        created_at: new Date().toISOString()
      };
      saveList(USERS_KEY, [...users, user]);
      return { token: `demo-user:${user.id}`, user: userView(user) };
    }

    if (route === "/api/auth/login" && method === "POST") {
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (email === adminUser.email && password === "Demo123!") {
        return { token: ADMIN_TOKEN, user: userView(adminUser) };
      }
      const user = users.find(item => item.email === email && item.active);
      if (!user || user.password_hash !== await hashPassword(password)) {
        throw new Error("E-mail ou senha inválidos para esta demonstração.");
      }
      return { token: `demo-user:${user.id}`, user: userView(user) };
    }

    const actor = actorFor(request, users);
    if (route === "/api/auth/me" && method === "GET") {
      return { user: userView(requireActor(actor)) };
    }

    if (route === "/api/campaigns" && method === "GET") {
      return { campaigns: [] };
    }

    if (route === "/api/donations/me" && method === "GET") {
      const user = requireActor(actor, "fiel");
      const donations = readList(DONATIONS_KEY)
        .filter(donation => donation.user_id === user.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      return { donations };
    }

    if (route === "/api/donations/checkout" && method === "POST") {
      const user = requireActor(actor, "fiel");
      const amount = Number(body.amount);
      const kind = body.kind || "oferta";
      const frequency = body.frequency || "one_time";
      if (!Number.isFinite(amount) || amount < 5) throw new Error("O valor mínimo da simulação é R$ 5,00.");
      if (!["oferta", "dizimo", "campanha"].includes(kind)) throw new Error("Tipo de doação inválido.");
      if (!["one_time", "monthly"].includes(frequency)) throw new Error("Periodicidade inválida.");

      const now = new Date().toISOString();
      const donation = {
        id: crypto.randomUUID(),
        user_id: user.id,
        campaign_id: null,
        amount,
        kind,
        frequency,
        status: "approved",
        manual: false,
        receipt_number: `DEMO-${Date.now()}`,
        paid_at: now,
        created_at: now,
        campaign_name: null
      };
      saveList(DONATIONS_KEY, [...readList(DONATIONS_KEY), donation]);
      return {
        donationId: donation.id,
        demo: true,
        message: "Doação DEMO simulada. Nenhum PIX, cartão ou cobrança real foi realizado."
      };
    }

    if (route === "/api/admin/dashboard" && method === "GET") {
      requireActor(actor, "admin");
      const month = url.searchParams.get("month") || new Date().toISOString().slice(0, 7);
      const donations = readList(DONATIONS_KEY).filter(
        donation => donation.status === "approved" && monthOf(donation) === month
      );
      const allApproved = readList(DONATIONS_KEY).filter(donation => donation.status === "approved");
      const totals = {
        total: donations.reduce((sum, donation) => sum + Number(donation.amount), 0),
        tithes: donations.filter(donation => donation.kind === "dizimo")
          .reduce((sum, donation) => sum + Number(donation.amount), 0),
        donors: new Set(donations.map(donation => donation.user_id)).size
      };
      const usersById = new Map(users.map(user => [user.id, user]));
      const rankingById = new Map();
      donations.forEach(donation => {
        const user = usersById.get(donation.user_id);
        if (!user) return;
        const row = rankingById.get(user.id) || {
          id: user.id,
          name: user.name,
          consent_ranking: user.consent_ranking,
          amount: 0
        };
        row.amount += Number(donation.amount);
        rankingById.set(user.id, row);
      });
      const monthlyTotals = new Map();
      allApproved.forEach(donation => {
        const monthKey = monthOf(donation);
        monthlyTotals.set(monthKey, (monthlyTotals.get(monthKey) || 0) + Number(donation.amount));
      });
      const monthly = Array.from(monthlyTotals, ([monthKey, amount]) => ({ month: monthKey, amount }))
        .sort((a, b) => a.month.localeCompare(b.month));
      return {
        month,
        totals,
        ranking: Array.from(rankingById.values()).sort((a, b) => b.amount - a.amount).slice(0, 10),
        monthly
      };
    }

    if (route === "/api/admin/users" && method === "GET") {
      requireActor(actor, "admin");
      const donations = readList(DONATIONS_KEY);
      return {
        users: users.filter(user => user.role === "fiel").map(user => ({
          id: user.id,
          name: user.name,
          email: user.email,
          phone: null,
          community: user.community,
          monthly_commitment: user.monthly_commitment,
          consent_ranking: user.consent_ranking,
          consent_reminders: user.consent_reminders,
          active: user.active,
          lifetime_total: donations
            .filter(donation => donation.user_id === user.id && donation.status === "approved")
            .reduce((sum, donation) => sum + Number(donation.amount), 0)
        }))
      };
    }

    if (route === "/api/admin/pending" && method === "GET") {
      requireActor(actor, "admin");
      const month = url.searchParams.get("month") || new Date().toISOString().slice(0, 7);
      const donations = readList(DONATIONS_KEY);
      const pending = users.filter(user => user.role === "fiel" && user.active && Number(user.monthly_commitment) > 0)
        .map(user => {
          const paid = donations
            .filter(donation => donation.user_id === user.id && donation.status === "approved" && monthOf(donation) === month)
            .reduce((sum, donation) => sum + Number(donation.amount), 0);
          return {
            id: user.id,
            name: user.name,
            email: user.email,
            community: user.community,
            monthly_commitment: user.monthly_commitment,
            paid_this_month: paid
          };
        })
        .filter(user => Number(user.paid_this_month) < Number(user.monthly_commitment));
      return { pending };
    }

    if (route === "/api/admin/reminders/run" && method === "POST") {
      requireActor(actor, "admin");
      return { scheduled: 0 };
    }

    throw new Error("Esta operação não está disponível na demonstração estática.");
  }

  const banner = document.createElement("aside");
  banner.className = "demo-mode-banner";
  banner.setAttribute("role", "status");
  banner.textContent = "MODO DEMONSTRAÇÃO — não use dados reais. Cadastros e simulações ficam só neste navegador; nenhum pagamento é processado.";
  document.body.prepend(banner);

  const donationDescription = document.querySelector(".donation-hero p");
  if (donationDescription) {
    donationDescription.textContent = "Demonstração estática: cadastros e doações são fictícios e ficam apenas neste navegador.";
  }
  const donationButton = document.querySelector("#checkoutForm button[type='submit']");
  if (donationButton) donationButton.textContent = "Simular doação DEMO";

  const adminLogin = document.getElementById("adminLogin");
  if (adminLogin) {
    const credentials = document.createElement("p");
    credentials.className = "demo-credentials";
    credentials.textContent = "Acesso DEMO: admin@demo.local / Demo123!";
    adminLogin.append(credentials);
  }

  document.querySelectorAll("a[href]").forEach(link => {
    const target = new URL(link.href, location.href);
    if (target.origin === location.origin && target.pathname.endsWith(".html")) {
      target.searchParams.set("demo", "1");
      link.href = target.href;
    }
  });

  window.parishDemo = {
    enabled: true,
    adminEmail: adminUser.email,
    adminPassword: "Demo123!",
    api
  };
})();
