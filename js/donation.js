(function () {
  const demo = window.parishDemo || { enabled: false };
  const tokenKey = demo.enabled ? "paroquiaDemoUserToken" : "paroquiaToken";
  const authFeedback = document.getElementById("authFeedback");
  const checkoutNotice = document.getElementById("checkoutNotice");
  const checkoutForm = document.getElementById("checkoutForm");
  const checkoutCard = document.getElementById("checkoutCard");
  let token = localStorage.getItem(tokenKey) || "";

  function api(path, options = {}) {
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (demo.enabled) return demo.api(path, { ...options, headers });
    return fetch(path, { ...options, headers }).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível concluir a operação.");
      return data;
    });
  }

  async function loadCampaigns() {
    const data = await api("/api/campaigns");
    const select = document.getElementById("campaignSelect");
    data.campaigns.forEach(campaign => {
      const option = document.createElement("option");
      option.value = campaign.id;
      option.textContent = campaign.name;
      select.appendChild(option);
    });
  }

  async function loadHistory() {
    if (!token) return;
    try {
      const data = await api("/api/donations/me");
      const container = document.getElementById("donationHistory");
      if (!data.donations.length) {
        container.textContent = "Nenhuma doação encontrada.";
        return;
      }
      const statuses = {pending:"Pendente",approved:"Aprovada",rejected:"Recusada",cancelled:"Cancelada",refunded:"Estornada"};
      const rows = data.donations.map(donation => {
        const item = document.createElement("div");
        item.className = "history-row";
        const details = document.createElement("div");
        const amount = document.createElement("strong");
        amount.textContent = new Intl.NumberFormat("pt-BR", { style:"currency", currency:"BRL" }).format(donation.amount);
        const campaign = document.createElement("small");
        campaign.textContent = donation.campaign_name || donation.kind;
        details.append(amount, campaign);
        const status = document.createElement("span");
        status.className = `status ${donation.status}`;
        status.textContent = statuses[donation.status] || "Status desconhecido";
        item.append(details, status);
        return item;
      });
      container.replaceChildren(...rows);
    } catch (error) {
      authFeedback.textContent = error.message;
    }
  }

  function setCheckoutEnabled(enabled) {
    checkoutCard.setAttribute("aria-disabled", String(!enabled));
    checkoutForm.querySelectorAll("input,select,button").forEach(control => {
      control.disabled = !enabled;
    });
  }

  async function setSession(data) {
    token = data.token;
    localStorage.setItem(tokenKey, token);
    checkoutNotice.textContent = `Olá, ${data.user.name}. Escolha o valor da sua contribuição.`;
    setCheckoutEnabled(true);
    await loadHistory();
  }

  document.querySelectorAll("[data-auth-tab]").forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll("[data-auth-tab]").forEach(item => item.classList.remove("active"));
      tab.classList.add("active");
      document.getElementById("loginForm").hidden = tab.dataset.authTab !== "login";
      document.getElementById("registerForm").hidden = tab.dataset.authTab !== "register";
    });
  });

  document.getElementById("loginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    authFeedback.textContent = "Entrando...";
    try {
      await setSession(await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: form.get("email"), password: form.get("password") })
      }));
      authFeedback.textContent = "Acesso realizado.";
    } catch (error) { authFeedback.textContent = error.message; }
  });

  document.getElementById("registerForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    authFeedback.textContent = "Criando conta...";
    try {
      await setSession(await api("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          name: form.get("name"), email: form.get("email"), phone: form.get("phone"),
          cpf: form.get("cpf"), community: form.get("community"), password: form.get("password"),
          consentRanking: form.has("consentRanking"), consentReminders: form.has("consentReminders")
        })
      }));
      authFeedback.textContent = "Conta criada com sucesso.";
    } catch (error) { authFeedback.textContent = error.message; }
  });

  checkoutForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!token) {
      checkoutNotice.textContent = "Entre ou cadastre-se antes de continuar.";
      return;
    }
    const form = new FormData(checkoutForm);
    checkoutNotice.textContent = "Criando pagamento seguro...";
    try {
      const data = await api("/api/donations/checkout", {
        method: "POST",
        body: JSON.stringify({
          amount: form.get("amount"),
          kind: form.get("kind"),
          campaignId: form.get("campaignId") || null,
          frequency: form.get("frequency")
        })
      });
      if (demo.enabled) {
        checkoutNotice.textContent = data.message;
        await loadHistory();
        return;
      }
      window.location.assign(data.initPoint);
    } catch (error) { checkoutNotice.textContent = error.message; }
  });

  setCheckoutEnabled(false);

  loadCampaigns().catch(error => { authFeedback.textContent = error.message; });
  if (token) {
    api("/api/auth/me").then(data => setSession({ token, user: data.user })).catch(() => {
      localStorage.removeItem(tokenKey);
      token = "";
      setCheckoutEnabled(false);
    });
  }

  const status = new URLSearchParams(location.search).get("status");
  if (status && !demo.enabled) {
    const messages = {
      approved: "Pagamento aprovado. Obrigado pela sua contribuição.",
      pending: "Pagamento registrado. Aguarde a confirmação.",
      rejected: "Pagamento não aprovado. Nenhuma alteração foi aplicada ao total."
    };
    checkoutNotice.textContent = messages[status] || "";
  }
})();
