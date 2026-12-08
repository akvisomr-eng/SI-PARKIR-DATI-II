/* SI-PARKIR — Utilitas QR Dinamis (v1) — dipakai bersama semua app.
   Format payload (dibuat di user-app, dibaca jukir-scanner):
     {"v":1,"app":"siparkir","uid":"USR-001","veh":"R2","exp":1765199999}
   - v   : versi skema payload (1)
   - app : "siparkir" (membedakan dari QR lain)
   - uid : ID warga (siparkir_users.id)
   - veh : jenis kendaraan (SP/R2/R3/R4) — hint tarif
   - exp : batas kedaluwarsa (unix detik). QR dinamis berlaku ±45 detik.
   Kode karcis polos (WK-…, EVT-…, USR-…, B 1234 XYZ) yang TIDAK berbentuk JSON
   juga diterima sebagai "raw code" supaya kompatibel dengan kartu cetak lama.
   File ini tidak butuh internet dan tidak membaca/menulis data apa pun. */
window.SIPARKIR_QR = (function () {
  'use strict';

  function nowSec() { return Math.floor(Date.now() / 1000); }

  /* Bangun payload QR dinamis untuk user. */
  function buildUserPayload(uid, veh, ttlSec) {
    return JSON.stringify({
      v: 1,
      app: 'siparkir',
      uid: String(uid || '').trim(),
      veh: String(veh || 'R2'),
      exp: nowSec() + (Number(ttlSec) || 45)
    });
  }

  /* Parse hasil decode kamera / input manual.
     Return { ok:true, kind:'dynamic'|'raw', uid?, veh?, exp?, code, raw }
       atau { ok:false, reason, raw }                                          */
  function parse(raw) {
    const text = String(raw || '').trim();
    if (!text) return { ok: false, reason: 'Kode kosong.', raw: text };

    if (text.charAt(0) === '{') {
      let obj;
      try { obj = JSON.parse(text); }
      catch (e) { return { ok: false, reason: 'QR bukan payload SI-PARKIR yang valid.', raw: text }; }
      if (!obj || obj.app !== 'siparkir') {
        return { ok: false, reason: 'QR ini bukan QR SI-PARKIR (app tidak dikenal).', raw: text };
      }
      if (Number(obj.v) !== 1) {
        return { ok: false, reason: 'Versi payload QR tidak didukung (v=' + obj.v + ').', raw: text };
      }
      const uid = String(obj.uid || '').trim();
      if (!uid) return { ok: false, reason: 'Payload QR tanpa identitas warga (uid).', raw: text };
      const exp = Number(obj.exp || 0);
      if (!exp || nowSec() > exp) {
        return { ok: false, reason: 'QR KEDALUWARSA — minta warga membuka ulang aplikasi (QR berganti tiap 30 detik).', raw: text, expired: true, uid: uid };
      }
      return { ok: true, kind: 'dynamic', uid: uid, veh: obj.veh || null, exp: exp, code: uid, raw: text };
    }

    /* Kode mentah: USR-…, ID karcis (WK-… / EVT-…), atau plat nomor. */
    return { ok: true, kind: 'raw', code: text.toUpperCase(), raw: text };
  }

  /* Apakah kode ini ID karcis walk-in / event (bukan ID warga)? */
  function isTicketCode(code) {
    return /^(WK|EVT)-/i.test(String(code || '').trim());
  }

  return { buildUserPayload: buildUserPayload, parse: parse, isTicketCode: isTicketCode, nowSec: nowSec };
})();
