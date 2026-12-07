// SI-PARKIR DATI II — Unified Supabase REST Client
// Connects all 4 separate applications to the single integrated Supabase database.
window.SIPARKIR_DB = (function () {
  const SUPABASE_URL = "https://jchezcgblexrjnsxjxhr.supabase.co";
  const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpjaGV6Y2dibGV4cmpuc3hqeGhyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzNDQ2MTQsImV4cCI6MjExMTkyMDYxNH0.v8oHSua2nQbEaZ980oV1hbAC1cyqrCm-buPefXGJFx8";

  const headers = {
    "apikey": SUPABASE_ANON_KEY,
    "Authorization": "Bearer " + SUPABASE_ANON_KEY,
    "Content-Type": "application/json",
    "Prefer": "return=representation"
  };

  async function req(path, options = {}) {
    const res = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
      ...options,
      headers: { ...headers, ...(options.headers || {}) }
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Supabase error (${res.status}): ${txt}`);
    }
    const text = await res.text();
    return text ? JSON.parse(text) : [];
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
      return req("siparkir_audit_logs", {
        method: "POST",
        body: JSON.stringify({ action_type, message, tx_hash })
      });
    },
    formatRp: (n) => "Rp " + Number(n || 0).toLocaleString("id-ID"),
    formatTime: (iso) => {
      if (!iso) return "-";
      const d = new Date(iso);
      return d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
    }
  };
})();
