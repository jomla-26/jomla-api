// إرسال الرسائل النصية (SMS) لرموز الدخول. المزوّد يتحدد بمتغير SMS_PROVIDER: resala | twilio | infobip
// المتغيرات المطلوبة:
//   resala : RESALA_TOKEN  (التوكن من لوحة رسالة)
//            اختياري: RESALA_SENDER (اسم المرسل المعتمد مثل Jomla)، RESALA_BASE_URL، RESALA_TEST=1 (تجربة بدون إرسال ولا خصم)
//   twilio : TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM  (رقم أو اسم مرسل)
//   infobip: INFOBIP_BASE_URL (مثل xxxx.api.infobip.com), INFOBIP_API_KEY, INFOBIP_FROM
// مفتاح أمان: الإرسال الفعلي مقفول افتراضيًا (يوفر الرصيد أثناء التجربة). يُفتح بإضافة SMS_ENABLED=1 في Railway.
// قراءة متغيرات البيئة بتسامح مع مسافات أو أسطر زائدة جت من اللصق
const env = (k) => String(process.env[k] ?? "").trim();
export const smsEnabled = () => env("SMS_ENABLED") === "1";

export function smsConfigured() {
  const p = env("SMS_PROVIDER").toLowerCase();
  if (p === "resala") return Boolean(env("RESALA_TOKEN"));
  if (p === "twilio") return Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM);
  if (p === "infobip") return Boolean(process.env.INFOBIP_BASE_URL && process.env.INFOBIP_API_KEY && process.env.INFOBIP_FROM);
  return false;
}

export function toInternational(rawPhone) {
  let p = String(rawPhone).replace(/\D/g, "");
  if (p.startsWith("00")) p = p.slice(2);
  if (p.startsWith("0")) p = "218" + p.slice(1);
  if (!p.startsWith("218")) p = "218" + p;
  return p;
}


// إرسال رمز التحقق عبر Resala: نستعمل واجهة /pins المخصصة لرموز التحقق (تولّد الرمز وترسله وترجّعه لنا).
// مفتاح public يكفي لها، بعكس /messages (نص حر) الذي يطلب صلاحية admin/own.
export const usesResalaPins = () => env("SMS_PROVIDER").toLowerCase() === "resala" && Boolean(env("RESALA_TOKEN"));

export async function sendResalaPin(phone, len = 4) {
  if (!smsEnabled()) throw new Error("SMS مقفول (SMS_ENABLED غير مفعّل)");
  const to = toInternational(phone);
  const base = (env("RESALA_BASE_URL") || "https://dev.resala.ly/api/v1").replace(/\/+$/, "");
  const qs = new URLSearchParams({ service_name: env("RESALA_SERVICE_NAME") || "Jomla", len: String(len) });
  if (env("RESALA_SENDER")) qs.set("sender", env("RESALA_SENDER"));
  const test = env("RESALA_TEST") === "1";
  const r = await fetch(`${base}/pins?${qs}${test ? "&test" : ""}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESALA_TOKEN")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ phone: to }),
    signal: AbortSignal.timeout(15_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Resala ${r.status} ${j.type || ""}: ${j.message || ""}`);
  const pin = String(j.pin ?? "");
  if (!new RegExp(`^\\d{${len}}$`).test(pin)) throw new Error("Resala: رد بدون رمز صالح");
  console.log(`[SMS] resala pin OK http=${r.status} test=${test} sender=${j.sender_name ?? "-"} to=${to.slice(0, 5)}***${to.slice(-2)}`);
  return pin;
}

export async function sendSms(phone, text) {
  if (!smsEnabled()) throw new Error("SMS مقفول (SMS_ENABLED غير مفعّل)");
  const to = toInternational(phone);
  const provider = env("SMS_PROVIDER").toLowerCase();
  if (provider === "resala") {
    const base = (env("RESALA_BASE_URL") || "https://dev.resala.ly/api/v1").replace(/\/+$/, "");
    const qs = new URLSearchParams();
    if (env("RESALA_SENDER")) qs.set("sender", env("RESALA_SENDER"));
    const url = `${base}/messages${env("RESALA_TEST") === "1" ? "?test&" : "?"}${qs}`;
    const r = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${env("RESALA_TOKEN")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ phone: to, content: text }),
      signal: AbortSignal.timeout(15_000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Resala ${r.status} ${j.type || ""}: ${j.message || ""}`);
    // سطر نتيجة بدون رقم كامل ولا نص الرسالة: يكفي لمعرفة هل خرجت فعليًا أم تجربة
    console.log(`[SMS] resala OK http=${r.status} env=${j.env ?? (env("RESALA_TEST") === "1" ? "test" : "?")} status=${j.status ?? "-"} sender=${j.sender_name ?? "-"} to=${to.slice(0, 5)}***${to.slice(-2)}`);
    return;
  }
  if (provider === "twilio") {
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64"),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ To: "+" + to, From: process.env.TWILIO_FROM, Body: text }),
      signal: AbortSignal.timeout(15_000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Twilio ${r.status}: ${j.message || ""}`);
    return;
  }
  if (provider === "infobip") {
    const base = process.env.INFOBIP_BASE_URL.replace(/^https?:\/\//, "");
    const r = await fetch(`https://${base}/sms/2/text/advanced`, {
      method: "POST",
      headers: { Authorization: `App ${process.env.INFOBIP_API_KEY}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ messages: [{ from: process.env.INFOBIP_FROM, destinations: [{ to }], text }] }),
      signal: AbortSignal.timeout(15_000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Infobip ${r.status}: ${j.requestError?.serviceException?.text || ""}`);
    return;
  }
  throw new Error("مزوّد الرسائل النصية غير مضبوط");
}
