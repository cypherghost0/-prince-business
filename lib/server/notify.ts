import "server-only";
import { env, isProduction } from "./env";

/*
 * SMS and email delivery.
 *   SMS_DRIVER  = brevo | africastalking | twilio | log | none
 *   MAIL_DRIVER = brevo | resend | log | none
 * The brevo drivers use Brevo's HTTP API with BREVO_API_KEY.
 * The resend mail driver uses Resend's HTTP API with RESEND_API_KEY.
 * The "log" drivers print messages to the server log and are only honoured
 * outside production, so codes never end up in production logs.
 */

export function smsDriver(): string {
    const driver = env("SMS_DRIVER", "none").toLowerCase();
    if (driver === "log" && isProduction()) return "none";
    return ["brevo", "africastalking", "twilio", "log"].includes(driver) ? driver : "none";
}

export function mailDriver(): string {
    // With a Resend key and no valid MAIL_DRIVER, Resend is used.
    const fallback = env("RESEND_API_KEY") !== "" ? "resend" : "none";
    let driver = env("MAIL_DRIVER", fallback).toLowerCase();
    if (!["brevo", "resend", "log", "none"].includes(driver)) driver = fallback;
    if (driver === "log" && isProduction()) return "none";
    return ["brevo", "resend", "log"].includes(driver) ? driver : "none";
}

export const smsAvailable = () => smsDriver() !== "none";
export const emailAvailable = () => mailDriver() !== "none";

/**
 * Normalizes a phone number to international digits without "+".
 * Local Rwandan numbers (07XXXXXXXX) get the 250 country code.
 */
export function normalizePhone(phone: string): string | null {
    let digits = phone.replace(/[^0-9]/g, "");
    const defaultCountry = env("DEFAULT_COUNTRY_CODE", "250").replace(/[^0-9]/g, "") || "250";
    if (digits.startsWith("00")) {
        digits = digits.slice(2);
    } else if (digits.startsWith("0")) {
        digits = defaultCountry + digits.slice(1);
    }
    if (defaultCountry === "250" && digits.startsWith("250") && !/^2507[2389][0-9]{7}$/.test(digits)) {
        return null;
    }
    return /^[1-9][0-9]{7,14}$/.test(digits) ? digits : null;
}

export function maskPhone(phone: string): string {
    const digits = phone.replace(/[^0-9]/g, "");
    return digits.length < 6 ? "••••" : "+" + digits.slice(0, 3) + " ••• ••• " + digits.slice(-3);
}

export function maskEmail(email: string): string {
    const at = email.indexOf("@");
    const local = at < 0 ? email : email.slice(0, at);
    const domain = at < 0 ? "" : email.slice(at + 1);
    return local.slice(0, 1) + "•".repeat(Math.max(2, local.length - 1)) + "@" + domain;
}

export function isValidEmail(value: string): boolean {
    return value.length <= 254 && /^[^\s@"(),:;<>[\\\]]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(value);
}

/** Minimal HTTPS client for SMS and payment providers. Throws on network errors. */
export async function httpRequest(
    method: string,
    url: string,
    headers: Record<string, string>,
    body: string | null = null,
    timeoutSeconds = 20
): Promise<{ status: number; json: Record<string, unknown> | null; raw: string }> {
    let response: Response;
    try {
        response = await fetch(url, {
            method,
            headers,
            body,
            redirect: "manual",
            signal: AbortSignal.timeout(timeoutSeconds * 1000),
        });
    } catch (error) {
        throw new Error(`Network error contacting ${new URL(url).host}: ${(error as Error).message}`);
    }
    const raw = await response.text();
    let json: unknown = null;
    try {
        json = JSON.parse(raw);
    } catch {
        json = null;
    }
    return {
        status: response.status,
        json: json !== null && typeof json === "object" ? (json as Record<string, unknown>) : null,
        raw,
    };
}

export async function sendSms(phone: string, message: string): Promise<void> {
    const to = normalizePhone(phone);
    if (to === null) throw new Error("The phone number is not valid for SMS.");

    switch (smsDriver()) {
        case "log":
            console.log(`[PRINCE SMS to +${to}] ${message}`);
            return;

        case "brevo": {
            // Sender: up to 11 letters/digits, or up to 15 digits (Brevo's rule).
            const sender = env("BREVO_SMS_SENDER", "LePrince").replace(/[^A-Za-z0-9]/g, "");
            if (!/^([A-Za-z0-9]{1,11}|[0-9]{1,15})$/.test(sender)) {
                throw new Error("BREVO_SMS_SENDER must be up to 11 letters and digits, or up to 15 digits.");
            }
            const { status, json, raw } = await brevoCall("/v3/transactionalSMS/send", {
                sender,
                recipient: to,
                content: message,
                type: "transactional",
            });
            if (status >= 300) {
                throw new Error("SMS delivery failed: " + String(json?.message ?? raw.slice(0, 200)));
            }
            return;
        }

        case "africastalking": {
            const username = env("AFRICASTALKING_USERNAME");
            const apiKey = env("AFRICASTALKING_API_KEY");
            if (username === "" || apiKey === "") throw new Error("Africa's Talking is not configured.");
            const host = username === "sandbox" ? "https://api.sandbox.africastalking.com" : "https://api.africastalking.com";
            const fields = new URLSearchParams({ username, to: "+" + to, message });
            if (env("AFRICASTALKING_SENDER_ID") !== "") fields.set("from", env("AFRICASTALKING_SENDER_ID"));
            const { status, json, raw } = await httpRequest("POST", host + "/version1/messaging", {
                apiKey,
                Accept: "application/json",
                "Content-Type": "application/x-www-form-urlencoded",
            }, fields.toString());
            const data = json?.SMSMessageData as { Recipients?: Array<{ statusCode?: number; status?: string }> } | undefined;
            const recipient = data?.Recipients?.[0];
            if (status >= 300 || !recipient || ![100, 101, 102].includes(Number(recipient.statusCode ?? 0))) {
                const reason = recipient ? String(recipient.status ?? "") : raw.slice(0, 200);
                throw new Error("SMS delivery failed: " + reason);
            }
            return;
        }

        case "twilio": {
            const sid = env("TWILIO_ACCOUNT_SID");
            const token = env("TWILIO_AUTH_TOKEN");
            const from = env("TWILIO_FROM");
            if (sid === "" || token === "" || from === "") throw new Error("Twilio is not configured.");
            const fields = new URLSearchParams({ To: "+" + to, Body: message });
            fields.set(from.startsWith("MG") ? "MessagingServiceSid" : "From", from);
            const { status, json, raw } = await httpRequest(
                "POST",
                `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
                {
                    Authorization: "Basic " + Buffer.from(sid + ":" + token).toString("base64"),
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                fields.toString()
            );
            if (status >= 300) {
                throw new Error("SMS delivery failed: " + String(json?.message ?? raw.slice(0, 200)));
            }
            return;
        }
    }
    throw new Error("SMS sending is not configured. Set SMS_DRIVER in the environment.");
}

export async function sendEmail(to: string, subject: string, text: string): Promise<void> {
    if (!isValidEmail(to)) throw new Error("The email address is not valid.");
    const cleanSubject = subject.replace(/[\r\n]/g, " ").trim();

    switch (mailDriver()) {
        case "log":
            console.log(`[PRINCE EMAIL to ${to}] ${cleanSubject} — ${text.replace(/\n/g, " | ")}`);
            return;
        case "brevo":
            await brevoEmail(to, cleanSubject, text);
            return;
        case "resend":
            await resendEmail(to, cleanSubject, text);
            return;
    }
    throw new Error("Email sending is not configured. Set MAIL_DRIVER in the environment.");
}

function brevoCall(path: string, body: unknown) {
    const apiKey = env("BREVO_API_KEY");
    if (apiKey === "") throw new Error("Brevo is not configured. Set BREVO_API_KEY in the environment.");
    if (apiKey.startsWith("xsmtpsib-")) {
        throw new Error("BREVO_API_KEY is a Brevo SMTP key. Create an API key (it starts with xkeysib-) under Brevo > Settings > SMTP & API > API Keys.");
    }
    return httpRequest("POST", "https://api.brevo.com" + path, {
        "api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
    }, JSON.stringify(body));
}

function mailSender(): { name: string; address: string } {
    const address = env("MAIL_FROM_ADDRESS");
    if (!isValidEmail(address)) {
        throw new Error("Set MAIL_FROM_ADDRESS to a sender address verified with your mail provider.");
    }
    return { name: env("MAIL_FROM_NAME", "Le Prince Business Group").replace(/[\r\n"]/g, ""), address };
}

function emailHtml(text: string): string {
    const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return `<p style="font-family:Arial,sans-serif;white-space:pre-line">${escaped}</p>`;
}

async function resendEmail(to: string, subject: string, text: string): Promise<void> {
    const apiKey = env("RESEND_API_KEY");
    if (apiKey === "") throw new Error("Resend is not configured. Set RESEND_API_KEY in the environment.");
    const sender = mailSender();
    const { status, json, raw } = await httpRequest("POST", "https://api.resend.com/emails", {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
    }, JSON.stringify({
        from: `${sender.name.slice(0, 70)} <${sender.address}>`,
        to: [to],
        subject,
        text,
        html: emailHtml(text),
    }));
    if (status >= 300) {
        throw new Error("Email delivery failed: " + String(json?.message ?? raw.slice(0, 200)));
    }
}

async function brevoEmail(to: string, subject: string, text: string): Promise<void> {
    const sender = mailSender();
    const { status, json, raw } = await brevoCall("/v3/smtp/email", {
        sender: { name: sender.name.slice(0, 70), email: sender.address },
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: emailHtml(text),
    });
    if (status >= 300) {
        throw new Error("Email delivery failed: " + String(json?.message ?? raw.slice(0, 200)));
    }
}

/**
 * Sends to a user through SMS and/or email. Best-effort: failures are logged,
 * never thrown, so a notification problem cannot break the main action.
 */
export async function notifyUser(
    user: { email?: string | null; profile_json?: unknown },
    subject: string,
    message: string
): Promise<void> {
    const profile = user.profile_json && typeof user.profile_json === "object" ? (user.profile_json as Record<string, unknown>) : {};
    const phone = typeof profile.phone === "string" ? profile.phone : "";
    const email = user.email ?? "";

    if (email !== "" && emailAvailable()) {
        await sendEmail(email, subject, message).catch(error => console.error("Email notification failed:", error.message));
    }
    if (phone !== "" && smsAvailable()) {
        await sendSms(phone, message).catch(error => console.error("SMS notification failed:", error.message));
    }
}
