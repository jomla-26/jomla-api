// تحقق رقم الهاتف عند التسجيل الذاتي (قبل ما يوجد حساب): رمز 6 أرقام يُرسل بالـSMS،
// والخادم يعطي العميل "تحدّي" موقّع (HMAC) بدون تخزين شي بقاعدة البيانات.
// التحدّي لا يحتوي الرمز؛ فقط توقيع الرقم + الرمز + وقت الانتهاء بمفتاح JWT_SECRET.
import crypto from "node:crypto";

const TTL_MS = 10 * 60 * 1000;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const sign = (phone, exp, code) =>
  crypto.createHmac("sha256", process.env.JWT_SECRET || "").update(`${phone}|${exp}|${code}`).digest("base64url");

export function makeRegisterChallenge(phone, givenCode) {
  const code = givenCode ? String(givenCode) : String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  const exp = Date.now() + TTL_MS;
  return { code, challenge: `${b64({ p: phone, e: exp })}.${sign(phone, exp, code)}` };
}

export function checkRegisterChallenge(phone, code, challenge) {
  try {
    if (!process.env.JWT_SECRET) return false;
    const [body, sig] = String(challenge || "").split(".");
    const { p, e } = JSON.parse(Buffer.from(body, "base64url").toString());
    if (p !== phone || !Number.isFinite(e) || e < Date.now()) return false;
    const want = Buffer.from(sign(phone, e, String(code)));
    const got = Buffer.from(String(sig || ""));
    return want.length === got.length && crypto.timingSafeEqual(want, got);
  } catch { return false; }
}
