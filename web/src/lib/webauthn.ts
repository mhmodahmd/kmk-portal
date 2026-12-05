import { tr } from './i18n';
/**
 * بصمة الجهاز (مفاتيح المرور / WebAuthn) في المتصفح.
 * الجهاز يتحقق من الوجه أو الإصبع محلياً ويوقّع تحدي الخادم. لا يصلنا شيء من البيانات الحيوية.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from './api';

export interface DeviceChallenge {
  challenge: string; rpName: string;
  user: { id: string; name: string; displayName: string };
  credentialIds: string[];
}

const toB64u = (buf: ArrayBuffer) => {
  let s = '';
  new Uint8Array(buf).forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64u = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

export type DeviceSupport = 'checking' | 'yes' | 'no';

/** هل يدعم هذا الجهاز التحقق بالوجه أو البصمة أو رمز القفل؟ */
export function useDeviceSupport(): DeviceSupport {
  const [s, setS] = useState<DeviceSupport>('checking');
  useEffect(() => {
    const PKC = window.PublicKeyCredential;
    if (!PKC || !window.isSecureContext || typeof PKC.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') { setS('no'); return; }
    PKC.isUserVerifyingPlatformAuthenticatorAvailable().then((ok) => setS(ok ? 'yes' : 'no'), () => setS('no'));
  }, []);
  return s;
}

/**
 * تحدٍّ جاهز مسبقاً: بعض المتصفحات (Safari) تشترط أن يبدأ التحقق مباشرة بعد ضغطة المستخدم،
 * فنجلب التحدي قبل الضغط ونجدده كل 4 دقائق (صلاحيته 10).
 */
export function useDeviceChallenge(enabled: boolean, action = 'att.device.challenge') {
  const q = useQuery({
    queryKey: [action], queryFn: () => api<DeviceChallenge>(action),
    enabled, staleTime: 4 * 60_000, refetchInterval: 4 * 60_000, gcTime: 0, retry: 1
  });
  /** يعيد تحدياً صالحاً (من الذاكرة إن كان حديثاً) */
  const take = async () => {
    const fresh = q.data && Date.now() - q.dataUpdatedAt < 8 * 60_000;
    const ch = fresh ? q.data! : (await q.refetch()).data;
    if (!ch) throw new Error(tr("تعذّر تجهيز البصمة. تحقق من الاتصال وحاول مرة أخرى."));
    return ch;
  };
  /** كل تحدٍّ يُستخدم مرة: نجلب غيره بعد كل محاولة */
  const renew = () => { void q.refetch(); };
  return { take, renew, ready: !!q.data };
}

/** وصف مختصر للجهاز يظهر للموارد البشرية */
export function deviceLabel() {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : tr("جهاز");
  const br = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /CriOS|Chrome\//.test(ua) ? 'Chrome'
    : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return br ? os + ' · ' + br : os;
}

export async function registerDevice(ch: DeviceChallenge) {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: fromB64u(ch.challenge),
      rp: { name: ch.rpName, id: location.hostname },
      user: { id: fromB64u(ch.user.id), name: ch.user.name, displayName: ch.user.displayName },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      excludeCredentials: ch.credentialIds.map((id) => ({ type: 'public-key' as const, id: fromB64u(id) })),
      attestation: 'none',
      timeout: 90_000
    }
  }) as PublicKeyCredential | null;
  if (!cred) throw new DOMException('cancelled', 'NotAllowedError');
  const r = cred.response as AuthenticatorAttestationResponse;
  return { credentialId: cred.id, clientDataJSON: toB64u(r.clientDataJSON), attestationObject: toB64u(r.attestationObject), label: deviceLabel() };
}

export async function signWithDevice(ch: DeviceChallenge) {
  const cred = await navigator.credentials.get({
    publicKey: {
      challenge: fromB64u(ch.challenge),
      rpId: location.hostname,
      allowCredentials: ch.credentialIds.map((id) => ({ type: 'public-key' as const, id: fromB64u(id) })),
      userVerification: 'required',
      timeout: 60_000
    }
  }) as PublicKeyCredential | null;
  if (!cred) throw new DOMException('cancelled', 'NotAllowedError');
  const r = cred.response as AuthenticatorAssertionResponse;
  return { credentialId: cred.id, clientDataJSON: toB64u(r.clientDataJSON), authenticatorData: toB64u(r.authenticatorData), signature: toB64u(r.signature) };
}

/**
 * الدخول بالبصمة. إن عرف المتصفح معرّف مفتاحه طلبه بعينه: بدونه يبحث iOS في iCloud Keychain وحده
 * ويقول «لا مفاتيح محفوظة» إن كان المفتاح في مدير آخر (Chrome مثلاً). بلا معرّف: مفاتيح الموقع المحفوظة على الجهاز.
 */
export async function loginWithPasskey(challenge: string, credentialId = passkeyIdHere()) {
  const cred = await navigator.credentials.get({
    publicKey: {
      challenge: fromB64u(challenge), rpId: location.hostname, userVerification: 'required', timeout: 60_000,
      ...(credentialId ? { allowCredentials: [{ type: 'public-key' as const, id: fromB64u(credentialId) }] } : {})
    }
  }) as PublicKeyCredential | null;
  if (!cred) throw new DOMException('cancelled', 'NotAllowedError');
  const r = cred.response as AuthenticatorAssertionResponse;
  return {
    credentialId: cred.id, clientDataJSON: toB64u(r.clientDataJSON), authenticatorData: toB64u(r.authenticatorData),
    signature: toB64u(r.signature), userHandle: r.userHandle ? toB64u(r.userHandle) : ''
  };
}

/** تذكّر أن لهذا الجهاز مفتاح دخول (لإبراز زر الدخول بالبصمة)، ومعرّفه إن عُرف ('1' في النسخ السابقة) */
const HERE = 'kmk.passkey';
export function markPasskeyHere(on = true, credentialId = '') {
  try {
    if (!on) { localStorage.removeItem(HERE); return; }
    const cur = localStorage.getItem(HERE);
    localStorage.setItem(HERE, credentialId || (cur && cur !== '1' ? cur : '1'));
  } catch { /* لا تخزين */ }
}
export function hasPasskeyHere() { try { return !!localStorage.getItem(HERE); } catch { return false; } }
/** بعد الدخول بكلمة المرور: إن كان مفتاح المستخدم سُجّل من هذا الجهاز والمتصفح نفسيهما يُحفظ معرّفه هنا */
export function syncPasskeyHere(k: { credId?: string; label: string } | null | undefined) {
  if (k && k.credId && k.label === deviceLabel()) markPasskeyHere(true, k.credId);
}

/** معرّف مفتاح هذا الجهاز إن كان محفوظاً */
export function passkeyIdHere() { try { const v = localStorage.getItem(HERE); return v && v !== '1' ? v : ''; } catch { return ''; } }

/** رسالة مفهومة لأخطاء المتصفح */
export function deviceErrorText(e: unknown, registering = false) {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError') return registering
    ? tr("لم يكتمل التسجيل: أُلغي التحقق أو انتهت مهلته. حاول مرة أخرى وأكمل التحقق بوجهك أو بصمتك.")
    : tr("لم يكتمل التحقق: أُلغي أو انتهت مهلته، أو أن هذا ليس الجهاز المسجّل لك.");
  if (name === 'InvalidStateError') return tr("هذا الجهاز مسجّل مسبقاً.");
  if (name === 'SecurityError') return tr("هذا الموقع غير مؤهل لبصمة الجهاز. افتح البوابة من رابطها الرسمي.");
  if (name === 'NotSupportedError') return tr("جهازك أو متصفحك لا يدعم بصمة الجهاز.");
  return e instanceof Error && e.message && !name ? e.message : tr("تعذّر التحقق ببصمة الجهاز.");
}
