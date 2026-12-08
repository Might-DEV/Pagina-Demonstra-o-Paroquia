(function () {
  const demo = window.parishDemo || { enabled: false };
  const tokenKey = demo.enabled ? "paroquiaDemoAdminToken" : "paroquiaAdminToken";
  let token = localStorage.getItem(tokenKey) || "";
  const login = document.getElementById("adminLogin");
  const dashboard = document.getElementById("adminDashboard");

  function api(path, options = {}) {
    const request = {
      ...options,
      headers: { "Content-Type":"application/json", Authorization:`Bearer ${token}`, ...(options.headers || {}) }
    };
    if (demo.enabled) return demo.api(path, request);
    return fetch(path, {
      ...request
    }).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível concluir a operação.");
      return data;
    });
  }

  function money(value) {
    return new Intl.NumberFormat("pt-BR", { style:"currency", currency:"BRL" }).format(Number(value || 0));
  }

  function textElement(tagName, text) {
    const element = document.createElement(tagName);
    element.textContent = String(text ?? "");
    return element;
  }

  function showEmptyState(container, message) {
    container.replaceChildren(textElement("p", message));
  }

  function showDashboard() {
    login.hidden = true;
    dashboard.hidden = false;
  }

  document.getElementById("adminLoginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const feedback = document.getElementById("adminLoginFeedback");
    feedback.textContent = "Entrando...";
    try {
      const data = await api("/api/auth/login", {
        method:"POST",
        headers: { "Content-Type":"application/json" },
        body:JSON.stringify({ email:form.get("email"), password:form.get("password") })
      });
      if (data.user.role !== "admin") throw new Error("Esta conta não possui acesso administrativo.");
      token = data.token;
      localStorage.setItem(tokenKey, token);
      showDashboard();
      await loadDashboard();
    } catch (error) { feedback.textContent = error.message; }
  });

  document.getElementById("adminLogout").addEventListener("click", () => {
    localStorage.removeItem(tokenKey);
    token = "";
    dashboard.hidden = true;
    login.hidden = false;
  });

  async function loadDashboard() {
    const month = document.getElementById("reportMonth").value ||
      new Date().toISOString().slice(0,7);
    const data = await api(`/api/admin/dashboard?month=${encodeURIComponent(month)}`);
    document.getElementById("metricTotal").textContent = money(data.totals.total);
    document.getElementById("metricTithes").textContent = money(data.totals.tithes);
    document.getElementById("metricDonors").textContent = data.totals.donors;

    const rankingList = document.getElementById("rankingList");
    rankingList.replaceChildren();
    if (data.ranking.length) {
      data.ranking.forEach((row, index) => {
        const item = document.createElement("div");
        item.className = "ranking-row";
        item.append(
          textElement("span", index + 1),
          textElement("strong", row.consent_ranking ? row.name : "Fiel protegido"),
          textElement("b", money(row.amount))
        );
        rankingList.append(item);
      });
    } else {
      showEmptyState(rankingList, "Nenhuma doação aprovada no período.");
    }

    const values = data.monthly.map(row => Number(row.amount));
    const max = Math.max(...values, 1);
    const monthlyChart = document.getElementById("monthlyChart");
    monthlyChart.replaceChildren();
    data.monthly.forEach(row => {
      const amount = Number(row.amount);
      const column = document.createElement("div");
      column.className = "bar-column";
      const bar = document.createElement("div");
      bar.className = "bar";
      bar.style.height = `${Math.max(8, amount / max * 140)}px`;
      bar.title = money(amount);
      column.append(bar, textElement("small", `${row.month.slice(5,7)}/${row.month.slice(2,4)}`));
      monthlyChart.append(column);
    });

    await loadPending();
  }

  async function loadPending() {
    const month = document.getElementById("reportMonth").value ||
      new Date().toISOString().slice(0,7);
    const data = await api(`/api/admin/pending?month=${encodeURIComponent(month)}`);
    const pendingList = document.getElementById("pendingList");
    pendingList.replaceChildren();
    if (data.pending.length) {
      data.pending.forEach(row => {
        const item = document.createElement("div");
        item.className = "pending-row";
        const details = document.createElement("div");
        details.append(
          textElement("strong", row.name),
          textElement("small", `${row.community || "Comunidade não informada"} · ${row.email}`)
        );
        item.append(
          details,
          textElement("span", `${money(row.paid_this_month)} de ${money(row.monthly_commitment)}`)
        );
        pendingList.append(item);
      });
    } else {
      showEmptyState(pendingList, "Não há pendências cadastradas no período.");
    }
  }

  document.getElementById("reportMonth").addEventListener("change", () => loadDashboard().catch(showError));
  document.getElementById("runReminders").addEventListener("click", async () => {
    try {
      const data = await api("/api/admin/reminders/run", { method:"POST", body:"{}" });
      alert(`${data.scheduled} lembrete(s) agendado(s).`);
    } catch (error) { alert(error.message); }
  });
  document.getElementById("loadUsers").addEventListener("click", async () => {
    try {
      const data = await api("/api/admin/users");
      const panel = document.getElementById("usersPanel");
      panel.hidden = false;
      const usersList = document.getElementById("usersList");
      usersList.replaceChildren();
      if (data.users.length) {
        data.users.forEach(user => {
          const item = document.createElement("div");
          item.className = "pending-row";
          const details = document.createElement("div");
          details.append(
            textElement("strong", user.name),
            textElement("small", `${user.email} · ${user.community || "Sem comunidade"}`)
          );
          item.append(details, textElement("span", `${money(user.lifetime_total)} acumulado`));
          usersList.append(item);
        });
      } else {
        showEmptyState(usersList, "Nenhum fiel cadastrado.");
      }
    } catch (error) { alert(error.message); }
  });

  function showError(error) { alert(error.message); }

  const now = new Date();
  document.getElementById("reportMonth").value = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}`;

  if (token) {
    showDashboard();
    api("/api/auth/me").then(() => loadDashboard()).catch(() => {
      localStorage.removeItem(tokenKey);
      token = "";
      dashboard.hidden = true;
      login.hidden = false;
    });
  }
})();
