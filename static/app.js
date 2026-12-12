const API = "";
const state = { plans: [], current: null };

const $ = (id) => document.getElementById(id);
const el = {
  planList: $("plan-list"),
  emptyState: $("empty-state"),
  planDetail: $("plan-detail"),
  planTitle: $("plan-title"),
  planDesc: $("plan-desc"),
  planDates: $("plan-dates"),
  planBudget: $("plan-budget"),
  planPublic: $("plan-public"),
  planVersion: $("plan-version"),
  locList: $("location-list"),
  toast: $("toast"),
};

async function api(path, opts = {}) {
  const res = await fetch(API + path, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.error || res.statusText;
    throw Object.assign(new Error(msg), { status: res.status, data });
  }
  return data;
}

function toast(msg, isError = false) {
  el.toast.textContent = msg;
  el.toast.className = "toast" + (isError ? " error" : "");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.toast.classList.add("hidden"), 2600);
}

function fmtDate(d) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("uk-UA");
}
function fmtMoney(v, cur) {
  if (v == null || v === "") return "—";
  return `${Number(v).toFixed(2)} ${cur || ""}`.trim();
}
function toDateInput(val) { return val ? String(val).slice(0, 10) : ""; }
function toDateTimeInput(val) { return val ? String(val).slice(0, 16) : ""; }

async function loadPlans() {
  try {
    const data = await api("/api/travel-plans?limit=100&offset=0");
    state.plans = data.items || [];
    renderPlanList();
  } catch (e) {
    toast("Не вдалося завантажити плани: " + e.message, true);
  }
}

function renderPlanList() {
  el.planList.innerHTML = "";
  if (!state.plans.length) {
    el.planList.innerHTML = '<p class="hint">Планів ще немає.</p>';
    return;
  }
  for (const p of state.plans) {
    const div = document.createElement("div");
    div.className = "plan-item" + (state.current?.id === p.id ? " active" : "");
    div.innerHTML = `<strong></strong><small></small>`;
    div.querySelector("strong").textContent = p.title;
    div.querySelector("small").textContent = `${fmtDate(p.start_date)} → ${fmtDate(p.end_date)} · v${p.version}`;
    div.onclick = () => selectPlan(p.id);
    el.planList.appendChild(div);
  }
}

async function selectPlan(id) {
  try {
    state.current = await api(`/api/travel-plans/${id}`);

    const idx = state.plans.findIndex(p => p.id === id);
    if (idx !== -1) {
      state.plans[idx] = state.current;
    }

    renderPlanDetail();
    renderPlanList();
  } catch (e) {
    toast(e.message, true);
  }
}

function renderPlanDetail() {
  const p = state.current;
  if (!p) {
    el.planDetail.classList.add("hidden");
    el.emptyState.classList.remove("hidden");
    return;
  }
  el.emptyState.classList.add("hidden");
  el.planDetail.classList.remove("hidden");

  el.planTitle.textContent = p.title;
  el.planDesc.textContent = p.description || "—";
  el.planDates.textContent =
    p.start_date || p.end_date ? `${fmtDate(p.start_date)} → ${fmtDate(p.end_date)}` : "—";
  el.planBudget.textContent = fmtMoney(p.budget, p.currency);
  el.planPublic.textContent = p.is_public ? "так" : "ні";
  el.planVersion.textContent = p.version;

  el.locList.innerHTML = "";
  const locs = p.locations || [];
  if (!locs.length) {
    el.locList.innerHTML = '<li class="hint">Локацій ще немає.</li>';
  } else {
    for (const loc of locs) {
      const li = document.createElement("li");
      const info = document.createElement("div");
      info.className = "loc-info";
      info.innerHTML = `<strong></strong><small></small>`;
      info.querySelector("strong").textContent = `${loc.visit_order}. ${loc.name}`;
      info.querySelector("small").textContent =
        [loc.address, loc.arrival_date ? fmtDate(loc.arrival_date) : null]
          .filter(Boolean).join(" · ") || "—";
      const actions = document.createElement("div");
      actions.innerHTML = `
        <button class="btn btn-sm" data-act="edit">✎</button>
        <button class="btn btn-sm btn-danger" data-act="del">✕</button>`;
      actions.querySelector('[data-act="edit"]').onclick = () => openLocationModal(loc);
      actions.querySelector('[data-act="del"]').onclick = () => deleteLocation(loc);
      li.append(info, actions);
      el.locList.appendChild(li);
    }
  }
}

const modalPlan = $("modal-plan");
const formPlan = $("form-plan");
let editingPlanId = null;

function openPlanModal(plan = null) {
  editingPlanId = plan?.id || null;
  $("modal-plan-title").textContent = plan ? "Редагувати план" : "Новий план";
  formPlan.reset();
  if (plan) {
    formPlan.title.value = plan.title || "";
    formPlan.description.value = plan.description || "";
    formPlan.start_date.value = toDateInput(plan.start_date);
    formPlan.end_date.value = toDateInput(plan.end_date);
    formPlan.budget.value = plan.budget ?? "";
    formPlan.currency.value = plan.currency || "USD";
    formPlan.is_public.checked = !!plan.is_public;
  }
  modalPlan.classList.remove("hidden");
}

function closeModal(m) { m.classList.add("hidden"); }

document.querySelectorAll("[data-close]").forEach((b) =>
  b.addEventListener("click", () => b.closest(".modal").classList.add("hidden"))
);
[modalPlan, $("modal-loc")].forEach((m) =>
  m.addEventListener("click", (e) => { if (e.target === m) closeModal(m); })
);

formPlan.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(formPlan);
  const body = {
    title: fd.get("title").trim(),
    description: fd.get("description") || null,
    start_date: fd.get("start_date") || null,
    end_date: fd.get("end_date") || null,
    budget: fd.get("budget") ? Number(fd.get("budget")) : null,
    currency: (fd.get("currency") || "USD").toUpperCase(),
    is_public: fd.get("is_public") === "on",
  };
  try {
    if (editingPlanId) {
      body.version = state.current.version;
      await api(`/api/travel-plans/${editingPlanId}`, { method: "PUT", body: JSON.stringify(body) });
      toast("План оновлено");
      await selectPlan(editingPlanId);
    } else {
      const created = await api("/api/travel-plans", { method: "POST", body: JSON.stringify(body) });
      toast("План створено");
      await loadPlans();
      await selectPlan(created.id);
    }
    closeModal(modalPlan);
  } catch (err) {
    toast(err.message, true);
  }
});

const modalLoc = $("modal-loc");
const formLoc = $("form-loc");
let editingLocId = null;

function openLocationModal(loc = null) {
  editingLocId = loc?.id || null;
  $("modal-loc-title").textContent = loc ? "Редагувати локацію" : "Нова локація";
  formLoc.reset();
  if (loc) {
    formLoc.name.value = loc.name || "";
    formLoc.address.value = loc.address || "";
    formLoc.latitude.value = loc.latitude ?? "";
    formLoc.longitude.value = loc.longitude ?? "";
    formLoc.arrival_date.value = toDateTimeInput(loc.arrival_date);
    formLoc.departure_date.value = toDateTimeInput(loc.departure_date);
    formLoc.budget.value = loc.budget ?? "";
    formLoc.notes.value = loc.notes || "";
  }
  modalLoc.classList.remove("hidden");
}

formLoc.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(formLoc);
  const num = (v) => (v === "" || v == null ? null : Number(v));
  const body = {
    name: fd.get("name").trim(),
    address: fd.get("address") || null,
    latitude: num(fd.get("latitude")),
    longitude: num(fd.get("longitude")),
    arrival_date: fd.get("arrival_date") || null,
    departure_date: fd.get("departure_date") || null,
    budget: num(fd.get("budget")),
    notes: fd.get("notes") || null,
  };
  try {
    if (editingLocId) {
      body.version = state.current.version;
      await api(`/api/locations/${editingLocId}`, { method: "PUT", body: JSON.stringify(body) });
    } else {
      body.version = state.current.version;
      await api(`/api/travel-plans/${state.current.id}/locations`, { method: "POST", body: JSON.stringify(body) });
    }
    toast("Локацію збережено");
    closeModal(modalLoc);
    await selectPlan(state.current.id);
  } catch (err) {
    toast(err.message, true);
  }
});

async function deleteLocation(loc) {
  if (!confirm(`Видалити локацію «${loc.name}»?`)) return;
  try {
    await api(`/api/locations/${loc.id}?version=${state.current.version}`, { method: "DELETE" });
    toast("Видалено");
    await selectPlan(state.current.id);
  } catch (e) {
    toast(e.message, true);
  }
}

$("btn-new").onclick = () => openPlanModal();
$("btn-edit").onclick = () => state.current && openPlanModal(state.current);
$("btn-add-loc").onclick = () => state.current && openLocationModal();
$("btn-delete").onclick = async () => {
  if (!state.current) return;
  if (!confirm(`Видалити план «${state.current.title}»?`)) return;
  try {
    await api(`/api/travel-plans/${state.current.id}`, { method: "DELETE" });
    toast("План видалено");
    state.current = null;
    renderPlanDetail();
    await loadPlans();
  } catch (e) {
    toast(e.message, true);
  }
};

loadPlans();