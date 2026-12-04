// SI-PARKIR DATI II — 7-Day Presentation Trial Guard
(function () {
  const TRIAL_DAYS = 7;
  const KEY = "siparkir_trial_start_v1";
  let start = localStorage.getItem(KEY);
  if (!start) {
    start = Date.now();
    localStorage.setItem(KEY, String(start));
  } else {
    start = Number(start);
  }
  const elapsedMs = Date.now() - start;
  const remainingDays = Math.ceil((TRIAL_DAYS * 86400000 - elapsedMs) / 86400000);

  if (remainingDays <= 0) {
    document.addEventListener("DOMContentLoaded", () => {
      const overlay = document.createElement("div");
      overlay.style.cssText = "position:fixed;inset:0;background:#0b2545;color:#fff;z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;font-family:sans-serif;";
      overlay.innerHTML = `
        <div style="font-size:48px;margin-bottom:12px;">⏳</div>
        <h2 style="font-size:20px;margin-bottom:8px;">Masa Trial Presentasi 7 Hari Berakhir</h2>
        <p style="font-size:13px;color:#bae6fd;max-width:320px;line-height:1.5;margin-bottom:18px;">
          Terima kasih telah menguji coba <strong>SI-PARKIR DATI II</strong>. Silakan hubungi tim pengembang untuk aktivasi lisensi penuh &amp; implementasi resmi bersama Pemda.
        </p>
        <div style="font-size:11.5px;color:#94a3b8;">SI-PARKIR DATI II · Civic Enterprise Edition</div>
      `;
      document.body.appendChild(overlay);
    });
  } else {
    document.addEventListener("DOMContentLoaded", () => {
      const bar = document.createElement("div");
      bar.style.cssText = "position:fixed;top:0;left:0;right:0;background:#0f4c81;color:#e0f2fe;font-size:11px;font-weight:700;text-align:center;padding:4px 8px;z-index:9999;font-family:sans-serif;";
      bar.textContent = `⏳ Mode Presentasi Trial Pemda · Sisa ${remainingDays} Hari`;
      document.body.prepend(bar);
    });
  }
})();
