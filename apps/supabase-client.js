// SI-PARKIR DATI II — Unified Supabase REST Client (v2 · RLS + Auth)
// Koneksi 4 aplikasi ke satu database Supabase. Sejak v2:
//   - Semua panggilan data membawa JWT sesi (Bearer <access_token>) bila ada; anon key hanya fallback.
//   - Tabel personal/operasional DIKUNCI lewat RLS (migration 004_rls_hardening.sql).
//   - SIPARKIR_DB.requireAuth() menampilkan layar login email+password (akun diterbitkan Admin/Dishub).
window.SIPARKIR_DB = (function () {
  const SUPABASE_URL = "https://jchezcgblexrjnsxjxhr.supabase.co";
  const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpjaGV6Y2dibGV4cmpuc3hqeGhyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzNDQ2MTQsImV4cCI6MjExMTkyMDYxNH0.v8oHSua2nQbEaZ980oV1hbAC1cyqrCm-buPefXGJFx8";
  const SESSION_KEY = "siparkir_session_v1";

  function loadSession() { try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch (_) { return null; } }
  function saveSession(s) { if (s) { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } else { localStorage.removeItem(SESSION_KEY); } }
  function bearerToken() { const s = loadSession(); return (s && s.access_token) ? s.access_token : SUPABASE_ANON_KEY; }
  function headers() {
    return {
      "apikey": SUPABASE_ANON_KEY,
      "Authorization": "Bearer " + bearerToken(),
      "Content-Type": "application/json",
      "Prefer": "return=representation"
    };
  }

  async function req(path, options = {}) {
    const res = await fetch(SUPABASE_URL + "/rest/v1/" + path, { ...options, headers: { ...headers(), ...(options.headers || {}) } });
    if (res.status === 401 && await refreshSession()) {
      const res2 = await fetch(SUPABASE_URL + "/rest/v1/" + path, { ...options, headers: { ...headers(), ...(options.headers || {}) } });
      return handle(res2);
    }
    return handle(res);
  }
  async function handle(res) {
    if (!res.ok) { const txt = await res.text(); throw new Error(`Supabase error (${res.status}): ${txt}`); }
    const text = await res.text(); return text ? JSON.parse(text) : [];
  }
  async function refreshSession() {
    const s = loadSession(); if (!s || !s.refresh_token) return false;
    try {
      const res = await fetch(SUPABASE_URL + "/auth/v1/token?grant_type=refresh_token", {
        method: "POST",
        headers: { "apikey": SUPABASE_ANON_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: s.refresh_token })
      });
      if (!res.ok) { saveSession(null); return false; }
      const data = await res.json(); saveSession(data); return true;
    } catch (_) { return false; }
  }

  async function signIn(email, password) {
    const res = await fetch(SUPABASE_URL + "/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: { "apikey": SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ email: String(email || "").trim(), password: String(password || "") })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error_description || data.msg || data.message || "Email atau kata sandi salah.");
    saveSession(data); return data;
  }
  async function signOut() {
    const h = headers();
    try { await fetch(SUPABASE_URL + "/auth/v1/logout", { method: "POST", headers: h }); } catch (_) {}
    saveSession(null);
  }
  function role() { const s = loadSession(); return (s && s.user && s.user.app_metadata && s.user.app_metadata.role) || "user"; }
  function user() { const s = loadSession(); return s ? s.user : null; }
  function session() { return loadSession(); }

  // Layar login full-screen. opts: { appName, subtitle, roles:[..]|null (null = semua role boleh) }
  function requireAuth(opts) {
    opts = opts || {};
    const appName = opts.appName || "SI-PARKIR DATI II";
    const roles = opts.roles || null;
    const s = loadSession();
    if (s && s.access_token && (!roles || roles.includes(role()))) return; // sudah login & berwenang
    if (document.getElementById("siparkir-gate")) return;
    const css = `
      #siparkir-gate{position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:24px;
        background:radial-gradient(1200px 600px at 20% -10%, #14532d33, transparent), linear-gradient(160deg,#0b2530 0%,#082f3a 60%,#062028 100%);
        font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;}
      #siparkir-gate .card{width:min(420px,100%);background:#0f3340;border:1px solid #1e4b5a;border-radius:18px;padding:28px 26px;box-shadow:0 30px 80px #000a;}
      #siparkir-gate h1{font-size:20px;color:#f8fafc;margin:0 0 2px;letter-spacing:.3px}
      #siparkir-gate .sub{font-size:12px;color:#7dd3fc;margin-bottom:18px}
      #siparkir-gate label{font-size:11px;color:#94a3b8;display:block;margin:12px 0 6px;text-transform:uppercase;letter-spacing:.08em}
      #siparkir-gate input{width:100%;box-sizing:border-box;background:#0a2830;border:1px solid #1e4b5a;color:#e2e8f0;border-radius:10px;padding:12px 14px;font-size:14px;outline:none}
      #siparkir-gate input:focus{border-color:#22d3ee;box-shadow:0 0 0 3px #22d3ee22}
      #siparkir-gate button{margin-top:16px;width:100%;border:0;border-radius:10px;padding:13px;font-size:14px;font-weight:700;color:#062028;cursor:pointer;background:linear-gradient(135deg,#34d399,#2dd4bf)}
      #siparkir-gate button:hover{filter:brightness(1.08)}
      #siparkir-gate .err{display:none;margin-top:12px;background:#7f1d1d33;border:1px solid #ef4444;color:#fecaca;font-size:12px;border-radius:10px;padding:10px 12px;line-height:1.45}
      #siparkir-gate .note{margin-top:14px;font-size:11px;color:#64748b;line-height:1.5;text-align:center}
      #siparkir-gate .brand{display:flex;align-items:center;gap:10px;margin-bottom:14px}
      #siparkir-gate .logo{width:40px;height:40px;border-radius:10px;background:linear-gradient(135deg,#0ea5e9,#14b8a6);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:18px}`;
    const div = document.createElement("div");
    div.id = "siparkir-gate";
    div.innerHTML = `<style>${css}</style>
      <div class="card">
        <div class="brand"><div class="logo">P</div><div><h1>SI-PARKIR DATI II</h1><div class="sub">${appName}</div></div></div>
        <form id="sg-form" autocomplete="on">
          <label for="sg-email">Email</label>
          <input id="sg-email" type="email" required autocomplete="username" placeholder="nama@pemda.dati2.go.id" />
          <label for="sg-pass">Kata Sandi</label>
          <input id="sg-pass" type="password" required autocomplete="current-password" placeholder="••••••••" />
          <button type="submit">Masuk</button>
          <div class="err" id="sg-err"></div>
        </form>
        <div class="note">Akses terbatas untuk perangkat resmi Pemda Dati II.<br/>Akun diterbitkan oleh Admin / Dinas Perhubungan.</div>
      </div>`;
    document.addEventListener("DOMContentLoaded", () => document.body.appendChild(div));
    if (document.body) document.body.appendChild(div);
    const doSignIn = async () => {
      const err = document.getElementById("sg-err");
      try {
        await signIn(document.getElementById("sg-email").value, document.getElementById("sg-pass").value);
        if (roles && !roles.includes(role())) {
          await signOut();
          err.textContent = "Akun Anda tidak memiliki hak akses ke aplikasi ini.";
          err.style.display = "block"; return;
        }
        location.reload();
      } catch (e) { err.textContent = e.message || "Gagal masuk."; err.style.display = "block"; }
    };
    document.addEventListener("submit", (ev) => { if (ev.target && ev.target.id === "sg-form") { ev.preventDefault(); doSignIn(); } });
  }

  return {
    url: SUPABASE_URL,
    rpc: (fn, payload = {}) => req(`rpc/${fn}`, { method: "POST", body: JSON.stringify(payload) }),
    select: (table, query = "") => req(`${table}?${query}`),
    insert: (table, payload) => req(table, { method: "POST", body: JSON.stringify(payload) }),
    update: (table, matchQuery, payload) => req(`${table}?${matchQuery}`, { method: "PATCH", body: JSON.stringify(payload) }),
    del: (table, matchQuery) => req(`${table}?${matchQuery}`, { method: "DELETE" }),
    addAudit: async (action_type, message) => {
      const tx_hash = Math.random().toString(16).slice(2, 10);
      return req("siparkir_audit_logs", { method: "POST", body: JSON.stringify({ action_type, message, tx_hash }) });
    },
    formatRp: (n) => "Rp " + Number(n || 0).toLocaleString("id-ID"),
    formatTime: (iso) => {
      if (!iso) return "-";
      const d = new Date(iso);
      return d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
    },
    signIn, signOut, role, user, session, requireAuth,
    isAuthed: () => !!loadSession()
  };
})();
