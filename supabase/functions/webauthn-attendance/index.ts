// SI-PARKIR DATI II — WebAuthn server-verified attendance (Edge Function)
// Deploy: Actions/ciotoh supabase functions deploy webauthn-attendance  (atau connector Supabase create_edge_function)
// Secrets (default Supabase): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// Env opsional: WEBAUTHN_ORIGINS — daftar origin diizinkan, pisah koma
//   default: https://akvisomr-eng.github.io,https://localhost
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from 'npm:@simplewebauthn/server@^10.0.1';
import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ORIGIN_ALLOW = (Deno.env.get('WEBAUTHN_ORIGINS') || 'https://akvisomr-eng.github.io,https://localhost')
  .split(',').map((s) => s.trim()).filter(Boolean);

const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const cors = (origin: string | null) => ({
  'Access-Control-Allow-Origin': origin && ORIGIN_ALLOW.includes(origin) ? origin : ORIGIN_ALLOW[0],
  'Access-Control-Allow-Headers': 'authorization, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
});
const json = (origin: string | null, data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...cors(origin) } });

// base64url helpers (tanpa dependency tambahan)
const b64uToBytes = (s: string) => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(b64 + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const bytesToB64u = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors(origin) });
  if (req.method !== 'POST') return json(origin, { error: 'POST only' }, 405);
  if (origin && !ORIGIN_ALLOW.includes(origin)) return json(origin, { error: 'Origin tidak diizinkan' }, 403);

  try {
    // --- autentikasi pemanggil (JWT Supabase) ---
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '');
    if (!token) return json(origin, { error: 'Token tidak ada' }, 401);
    const { data: { user }, error: uerr } = await supabase.auth.getUser(token);
    if (uerr || !user) return json(origin, { error: 'Token tidak valid' }, 401);
    const callerRole = (user.app_metadata as Record<string, unknown> | undefined)?.role as string | undefined;
    if (!callerRole || !['jukir', 'admin', 'superadmin'].includes(callerRole)) {
      return json(origin, { error: 'Peran akun bukan jukir/admin' }, 403);
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');
    const attendant_id = String((user.app_metadata as Record<string, unknown> | undefined)?.attendant_id || body.attendant_id || 'JK-042');
    const attendant_name = String(body.attendant_name || 'Ahmad Yani');
    const rpID = origin ? new URL(origin).hostname : 'localhost';
    const expectedOrigin = origin || ORIGIN_ALLOW[0];

    // --- simpan challenge sementara (5 menit) ---
    const putChallenge = (challenge: string, kind: 'register' | 'auth') =>
      supabase.from('siparkir_webauthn_challenges').insert({ challenge, attendant_id, kind });
    const takeChallenge = async (challenge: string, kind: 'register' | 'auth') => {
      const { data } = await supabase.from('siparkir_webauthn_challenges')
        .delete().eq('challenge', challenge).eq('kind', kind).eq('attendant_id', attendant_id)
        .gt('expires_at', new Date().toISOString()).select();
      return data && data.length ? data[0] : null;
    };

    if (action === 'register-options') {
      const options = await generateRegistrationOptions({
        rpName: 'SI-PARKIR Jukir',
        rpID,
        userID: new TextEncoder().encode(attendant_id),
        userName: attendant_id,
        userDisplayName: attendant_name,
        attestationType: 'none',
        authenticatorSelection: {
          residentKey: 'preferred',
          userVerification: 'required',
          authenticatorAttachment: 'platform',
        },
      });
      await putChallenge(options.challenge, 'register');
      return json(origin, options);
    }

    if (action === 'register-verify') {
      const clientDataJSON: Uint8Array = b64uToBytes(String(body.response?.response?.clientDataJSON || ''));
      const clientData = JSON.parse(new TextDecoder().decode(clientDataJSON));
      const stored = await takeChallenge(String(clientData.challenge), 'register');
      if (!stored) return json(origin, { error: 'Challenge tidak valid/kedaluwarsa' }, 400);
      const { verified, registrationInfo } = await verifyRegistrationResponse({
        response: body.response,
        expectedChallenge: String(clientData.challenge),
        expectedOrigin,
        expectedRPID: rpID,
        requireUserVerification: true,
      });
      if (!verified || !registrationInfo) return json(origin, { error: 'Verifikasi sidik jari gagal' }, 400);
      const pubKeyB64 = bytesToB64u((registrationInfo as { credential: { publicKey: Uint8Array } }).credential.publicKey);
      const credId = String((registrationInfo as { credential: { id: string } }).credential.id);
      const transports = JSON.stringify(body.response?.response?.transports || (registrationInfo as { credential?: { transports?: string[] } }).credential?.transports || ['internal']);
      const { error } = await supabase.from('siparkir_webauthn_credentials').upsert({
        attendant_id,
        credential_id: credId,
        public_key: pubKeyB64,
        counter: Number((registrationInfo as { credential: { counter: number } }).credential.counter || 0),
        transports,
      }, { onConflict: 'attendant_id' });
      if (error) return json(origin, { error: error.message }, 500);
      return json(origin, { ok: true, attendant_id });
    }

    if (action === 'auth-options') {
      const { data: cred } = await supabase.from('siparkir_webauthn_credentials').select('*').eq('attendant_id', attendant_id).maybeSingle();
      if (!cred) return json(origin, { error: 'Sidik jari belum terdaftar. Tekan "Daftarkan Sidik Jari" di Profil.', code: 'NOT_REGISTERED' }, 400);
      const options = await generateAuthenticationOptions({
        rpID,
        allowCredentials: [{ id: cred.credential_id, type: 'public-key', transports: JSON.parse(cred.transports || '["internal"]') }],
        userVerification: 'required',
      });
      await putChallenge(options.challenge, 'auth');
      return json(origin, options);
    }

    if (action === 'auth-verify') {
      const clientDataJSON: Uint8Array = b64uToBytes(String(body.response?.response?.clientDataJSON || ''));
      const clientData = JSON.parse(new TextDecoder().decode(clientDataJSON));
      const stored = await takeChallenge(String(clientData.challenge), 'auth');
      if (!stored) return json(origin, { error: 'Challenge tidak valid/kedaluwarsa' }, 400);
      const { data: cred } = await supabase.from('siparkir_webauthn_credentials').select('*').eq('attendant_id', attendant_id).maybeSingle();
      if (!cred) return json(origin, { error: 'Sidik jari belum terdaftar', code: 'NOT_REGISTERED' }, 400);
      const { verified, authenticationInfo } = await verifyAuthenticationResponse({
        response: body.response,
        expectedChallenge: String(clientData.challenge),
        expectedOrigin,
        expectedRPID: rpID,
        requireUserVerification: true,
        credential: {
          id: cred.credential_id,
          publicKey: b64uToBytes(cred.public_key),
          counter: Number(cred.counter || 0),
          transports: JSON.parse(cred.transports || '["internal"]'),
        },
      });
      if (!verified) return json(origin, { error: 'Sidik jari tidak cocok' }, 400);
      await supabase.from('siparkir_webauthn_credentials').update({ counter: Number(authenticationInfo.newCounter || 0) }).eq('credential_id', cred.credential_id);

      // --- tulis absensi (service role, bypass RLS secara sah) ---
      const today = new Date().toISOString().slice(0, 10);
      const jam = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
      const isOut = String(body.type || 'in') === 'out';
      const { data: rows } = await supabase.from('siparkir_attendance').select('*').eq('attendant_id', attendant_id).eq('work_date', today);
      if (rows && rows.length) {
        const patch = isOut ? { check_out: jam, note: 'WEBAUTHN_SERVER' } : { check_in: rows[0].check_in || jam, note: 'WEBAUTHN_SERVER' };
        await supabase.from('siparkir_attendance').update(patch).eq('id', rows[0].id);
      } else {
        await supabase.from('siparkir_attendance').insert(isOut
          ? { attendant_id, attendant_name, work_date: today, check_out: jam, status: 'HADIR', note: 'WEBAUTHN_SERVER' }
          : { attendant_id, attendant_name, work_date: today, check_in: jam, status: 'HADIR', note: 'WEBAUTHN_SERVER' });
      }
      await supabase.from('siparkir_audit_logs').insert({
        action_type: 'ABSEN_WEBAUTHN',
        message: `${attendant_id} absen ${isOut ? 'pulang' : 'masuk'} — sidik jari terverifikasi server (${rpID})`,
        tx_hash: crypto.randomUUID().slice(0, 8),
      });
      return json(origin, { ok: true, type: isOut ? 'out' : 'in', attendant_id, work_date: today });
    }

    return json(origin, { error: 'action tidak dikenal' }, 400);
  } catch (e) {
    return json(origin, { error: 'Server error: ' + (e instanceof Error ? e.message : String(e)) }, 500);
  }
});
