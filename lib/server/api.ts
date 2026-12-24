import "server-only";
import { randomInt, randomUUID } from "node:crypto";
import { NextResponse, after, type NextRequest } from "next/server";
import { query, transaction, isUniqueViolation } from "./db";
import { SESSION_GRACE_SECONDS, SESSION_LEAVE_SECONDS, appName, appTimeZone, env, envInt, envList, sessionIdleSeconds } from "./env";
import { ApiError, fail } from "./errors";
import {
    burnPasswordCheck, decryptSecret, encryptSecret, hashPassword, randomHex, safeEqual, sha256Hex, verifyPassword,
} from "./crypto";
import { totpGenerateSecret, totpUri, totpVerify } from "./totp";
import {
    emailAvailable, isValidEmail, maskEmail, maskPhone, normalizePhone, notifyUser, sendEmail, sendSms, smsAvailable,
} from "./notify";
import {
    PAYMENT_PROVIDERS, failureMessageFor, fetchDepositStatus, initiateDeposit, isUuid, paymentCurrency, paymentDriver,
    predictProvider, type PaymentRow,
} from "./payments";
import { businessDate, isDateKey, previousDate, sendDailySalesSummary } from "./reports";
import { Session, type CodeSlot } from "./session";
import {
    SALES_ROLES, canWriteInventories, canWriteProducts, canWriteStateKey, filterStateForUser, isOwnerRole,
    mergeScopedState, nameIsUnique, roleCode, stateDefaults, validateScopedWrites, type Scope,
} from "./state";
import {
    PASSWORD_RULE, STAFF_ROLES, USER_COLUMNS, byteLength, lockSecondsLeft, passwordIsStrong, profileFields, profileOf, publicUser,
    sanitizeProfile, selfUser, twoFactorSetupRequired, validateEmail, validateRegistrationFile, type UserRow,
} from "./users";
import { normalizedJson, numberValue, type JsonMap } from "./values";

const MAX_BODY_BYTES = 7_000_000;

/** "Chrome on Windows" style summary of a User-Agent header. */
function describeDevice(userAgent: string): string {
    const ua = userAgent.slice(0, 400);
    if (ua === "") return "Unknown device";
    const browser =
        /Edg\//.test(ua) ? "Edge" :
        /OPR\/|Opera/.test(ua) ? "Opera" :
        /SamsungBrowser\//.test(ua) ? "Samsung Internet" :
        /Firefox\/|FxiOS/.test(ua) ? "Firefox" :
        /Chrome\/|CriOS/.test(ua) ? "Chrome" :
        /Safari\//.test(ua) ? "Safari" : "Unknown browser";
    const os =
        /Windows NT/.test(ua) ? "Windows" :
        /iPhone/.test(ua) ? "iPhone" :
        /iPad/.test(ua) ? "iPad" :
        /Android/.test(ua) ? "Android" :
        /Mac OS X|Macintosh/.test(ua) ? "macOS" :
        /CrOS/.test(ua) ? "ChromeOS" :
        /Linux/.test(ua) ? "Linux" : "an unknown system";
    return `${browser} on ${os}`;
}

/** One API request: its session, body and helpers (the PHP globals). */
class Context {
    private bodyCache: JsonMap | undefined;

    constructor(public request: NextRequest, public session: Session) {}

    get method(): string {
        return this.request.method;
    }

    /**
     * The client address as reported by the hosting proxy (Vercel, nginx...).
     * The last x-forwarded-for entry is the one the nearest proxy added.
     */
    get ip(): string {
        const forwarded = this.request.headers.get("x-forwarded-for");
        const ip = forwarded ? forwarded.split(",").pop()!.trim() : this.request.headers.get("x-real-ip") || "unknown";
        return ip.slice(0, 45);
    }

    /** Readable sign-in details for security emails: device, IP, approximate location and time. */
    signInDetails(): string {
        const headers = this.request.headers;
        const decode = (value: string | null) => {
            try {
                return value ? decodeURIComponent(value).replace(/[\r\n]/g, " ").slice(0, 60) : "";
            } catch {
                return "";
            }
        };
        const location = [decode(headers.get("x-vercel-ip-city")), decode(headers.get("x-vercel-ip-country-region")), decode(headers.get("x-vercel-ip-country"))]
            .filter(part => part !== "")
            .join(", ");
        const time = new Intl.DateTimeFormat("en-GB", {
            dateStyle: "medium", timeStyle: "short", timeZone: appTimeZone(),
        }).format(new Date());
        return [
            `Device: ${describeDevice(headers.get("user-agent") ?? "")}`,
            `IP address: ${this.ip}`,
            location !== "" ? `Location (approximate): ${location}` : "",
            `Time: ${time} (${appTimeZone()})`,
        ].filter(line => line !== "").join("\n");
    }

    async body(): Promise<JsonMap> {
        if (this.bodyCache) return this.bodyCache;
        const raw = await this.request.text();
        if (Buffer.byteLength(raw) > MAX_BODY_BYTES) fail("Request is too large.", 413);
        if (raw === "") return (this.bodyCache = {});
        let body: unknown;
        try {
            body = JSON.parse(raw);
        } catch {
            fail("Request body must be valid JSON.", 400);
        }
        if (body === null || typeof body !== "object") fail("Request body must be a JSON object.", 400);
        return (this.bodyCache = body as JsonMap);
    }

    checkSameOrigin(): void {
        const origin = this.request.headers.get("origin") ?? "";
        if (origin === "") return;
        let originHost = "";
        try {
            originHost = new URL(origin).host.toLowerCase();
        } catch {
            fail("Cross-origin requests are not allowed.", 403);
        }
        const host = (this.request.headers.get("x-forwarded-host") ?? this.request.headers.get("host") ?? "")
            .split(",")[0].trim().toLowerCase();
        const sameHost = (a: string, b: string) => a === b || a.replace(/:(80|443)$/, "") === b.replace(/:(80|443)$/, "");
        if (!originHost || !sameHost(originHost, host)) fail("Cross-origin requests are not allowed.", 403);
    }

    requireCsrf(): void {
        const token = this.request.headers.get("x-csrf-token") ?? "";
        const expected = this.session.data.csrf ?? "";
        if (expected === "" || !safeEqual(expected, token)) {
            fail("Your security token expired. Reload the page and try again.", 419);
        }
    }

    async authenticatedUser(required: true): Promise<UserRow>;
    async authenticatedUser(required: false): Promise<UserRow | null>;
    async authenticatedUser(required: boolean): Promise<UserRow | null> {
        const data = this.session.data;
        const unauthenticated = (message: string) => {
            if (required) fail(message, 401);
            return null;
        };
        if (!data.user_id) return unauthenticated("Please sign in again.");

        if (Date.now() / 1000 - (data.last_activity ?? 0) > sessionIdleSeconds() + SESSION_GRACE_SECONDS) {
            this.session.reset();
            return unauthenticated("Your session expired. Please sign in again.");
        }
        // The page was closed or hidden. A refresh loads the page again within seconds (auth/me
        // then clears left_at); after that the session is over.
        if (data.left_at !== undefined && Date.now() / 1000 - data.left_at > SESSION_LEAVE_SECONDS) {
            this.session.reset();
            return unauthenticated("You were signed out because you left the app. Please sign in again.");
        }

        const user = await userById(data.user_id);
        if (!user || !user.is_active || user.session_version !== (data.session_version ?? -1)) {
            this.session.reset();
            return unauthenticated("Your session is no longer valid. Please sign in again.");
        }
        data.last_activity = Math.floor(Date.now() / 1000);
        return user;
    }

    async requireRole(roles: string[]): Promise<UserRow> {
        const user = await this.authenticatedUser(true);
        if (!roles.includes(user.role)) fail("You do not have permission to perform this action.", 403);
        return user;
    }

    async recordAttempt(kind: string, username = ""): Promise<void> {
        await query("INSERT INTO auth_attempts (ip, username, kind) VALUES ($1, $2, $3)", [
            this.ip, username.slice(0, 120).toLowerCase(), kind,
        ]);
        if (randomInt(1, 101) === 1) {
            await query("DELETE FROM auth_attempts WHERE created_at < now() - interval '1 day'");
        }
    }

    /**
     * Throttles by client IP (and username where given). This is separate from
     * the per-account lockout after LOGIN_MAX_FAILED_ATTEMPTS wrong passwords.
     */
    async throttle(kind: string, limit: number, minutes: number, username: string | null = null): Promise<void> {
        let sql = "SELECT COUNT(*)::int AS count FROM auth_attempts WHERE kind = $1 AND ip = $2 AND created_at > now() - make_interval(mins => $3)";
        const params: unknown[] = [kind, this.ip, minutes];
        if (username !== null) {
            sql += " AND username = $4";
            params.push(username.toLowerCase());
        }
        const result = await query<{ count: number }>(sql, params);
        if (result.rows[0].count >= limit) fail(`Too many attempts. Wait ${minutes} minutes and try again.`, 429);
    }
}

/* ---------- database helpers ---------- */

async function userById(id: number): Promise<UserRow | null> {
    const result = await query<UserRow>(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [id]);
    return result.rows[0] ?? null;
}

async function userByUsername(username: string): Promise<UserRow | null> {
    const result = await query<UserRow>(`SELECT ${USER_COLUMNS} FROM users WHERE lower(username) = lower($1)`, [username]);
    return result.rows[0] ?? null;
}

async function activeUsers(): Promise<UserRow[]> {
    const result = await query<UserRow>(
        "SELECT id, username, name, email, role, profile_json, locked_until FROM users WHERE is_active ORDER BY name, id"
    );
    return result.rows;
}

async function notifyRole(role: string, subject: string, message: string): Promise<void> {
    try {
        const result = await query<UserRow>(`SELECT ${USER_COLUMNS} FROM users WHERE role = $1 AND is_active`, [role]);
        for (const row of result.rows) await notifyUser(row, subject, message);
    } catch (error) {
        console.error("Role notification failed:", (error as Error).message);
    }
}

/* ---------- account lockout ---------- */

const maxFailedPasswords = () => Math.max(1, envInt("LOGIN_MAX_FAILED_ATTEMPTS", 3));
const lockMinutes = () => Math.max(1, envInt("LOGIN_LOCK_MINUTES", 15));

function lockedMessage(seconds: number): string {
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    return `This account is locked after too many wrong passwords. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}, or ask the IT System Manager to unlock it.`;
}

/**
 * Counts a wrong password. The row lock taken by UPDATE makes concurrent wrong
 * guesses count one by one. Returns true when this guess locked the account;
 * the counter starts again from zero once the lock ends.
 */
async function recordWrongPassword(user: UserRow): Promise<boolean> {
    const result = await query<{ locked: boolean }>(
        `UPDATE users SET
            failed_attempts = CASE WHEN failed_attempts + 1 >= $2 THEN 0 ELSE failed_attempts + 1 END,
            locked_until = CASE WHEN failed_attempts + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE locked_until END
         WHERE id = $1 AND (locked_until IS NULL OR locked_until <= now())
         RETURNING coalesce(locked_until > now(), false) AS locked`,
        [user.id, maxFailedPasswords(), lockMinutes()]
    );
    return Boolean(result.rows[0]?.locked);
}

/** Emails the account holder and IT that an account was locked, after the response is sent. */
function sendLockoutAlerts(ctx: Context, user: UserRow): void {
    if (!emailAvailable()) return;
    const details = ctx.signInDetails();
    const minutes = lockMinutes();
    after(async () => {
        try {
            if (user.email) {
                await sendEmail(user.email, "Your Le Prince Business account was locked",
                    `Hello ${user.name},\n\nYour account "${user.username}" was locked for ${minutes} minutes after ${maxFailedPasswords()} wrong passwords in a row.\n\n` +
                    `Last attempt:\n${details}\n\nIf this was you, wait ${minutes} minutes or ask the IT System Manager to unlock it. ` +
                    "If it was not you, someone may be trying to guess your password: ask IT to reset it.");
            }
            const admins = await query<{ email: string }>(
                "SELECT email FROM users WHERE role = 'IT' AND is_active AND email IS NOT NULL AND email <> '' AND id <> $1",
                [user.id]
            );
            for (const admin of admins.rows) {
                await sendEmail(admin.email, `Account locked: ${user.username}`,
                    `The account "${user.username}" (${user.name}, ${user.role}) was locked for ${minutes} minutes after ${maxFailedPasswords()} wrong passwords in a row.\n\n` +
                    `Last attempt:\n${details}\n\nYou can unlock it under System Users.`);
            }
        } catch (error) {
            console.error("Lockout alert email failed:", (error as Error).message);
        }
    });
}

/** Formats a timestamp as plain "YYYY-MM-DD HH:MM:SS" in the business time zone. */
const LOCAL_TIME = (column: string) => `to_char(${column} AT TIME ZONE '${appTimeZone().replace(/'/g, "")}', 'YYYY-MM-DD HH24:MI:SS')`;

/* ---------- users ---------- */

async function addUser(profile: JsonMap, password: string): Promise<JsonMap> {
    const name = String(profile.name ?? "").trim();
    const username = String(profile.username ?? "").trim();
    const role = roleCode(String(profile.role ?? ""));
    if (name === "" || byteLength(name) > 160 || username === "" || byteLength(username) > 120) {
        fail("A valid name and username are required.", 422);
    }
    if (![...STAFF_ROLES, "IT"].includes(role)) fail("The selected user role is not supported.", 422);
    if (!passwordIsStrong(password)) fail(PASSWORD_RULE, 422);

    const email = validateEmail(profile.email);
    const safeProfile = profileFields(sanitizeProfile(profile));
    let id: number;
    try {
        const result = await query<{ id: number }>(
            `INSERT INTO users (username, name, email, role, password_hash, profile_json)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb) RETURNING id`,
            [username, name, email, role, await hashPassword(password), JSON.stringify(safeProfile)]
        );
        id = result.rows[0].id;
    } catch (error) {
        if (isUniqueViolation(error)) fail("That username is already in use.", 409);
        throw error;
    }
    return publicUser((await userById(id))!, true);
}

async function createRegistrationRequest(input: JsonMap, password: string): Promise<void> {
    const profile: JsonMap = { ...input };
    const name = String(profile.name ?? "").trim();
    const username = String(profile.username ?? "").trim();
    const role = "CASHIER"; // Compatibility placeholder only; IT assigns the actual account role at approval.
    if (name === "" || byteLength(name) > 160 || username === "" || byteLength(username) > 120) {
        fail("A valid name and username are required.", 422);
    }
    if (!passwordIsStrong(password)) fail(PASSWORD_RULE, 422);

    for (const field of ["phone", "fatherName", "fatherPhone", "motherName", "motherPhone"]) {
        if (String(profile[field] ?? "").trim() === "") fail("Complete all required registration form fields.", 422);
    }
    if (!["Female", "Male", "Other"].includes(String(profile.gender ?? ""))) fail("Select a valid gender.", 422);

    const addressParts = profile.addressParts;
    if (addressParts === null || typeof addressParts !== "object") fail("Complete all address fields.", 422);
    const parts = ["province", "district", "sector", "cell", "village"];
    for (const field of parts) {
        if (String((addressParts as JsonMap)[field] ?? "").trim() === "") fail("Complete all address fields.", 422);
    }

    profile.email = validateEmail(profile.email) ?? "";
    profile.name = name;
    profile.username = username;
    delete profile.role;
    delete profile.capitalContract;
    delete profile.capitalContractName;
    profile.address = parts.map(part => String((addressParts as JsonMap)[part]).trim()).join(", ");

    validateRegistrationFile(String(profile.image ?? ""), "image/jpeg", 1_200_000, "Profile photo");
    validateRegistrationFile(String(profile.nationalId ?? ""), "application/pdf", 1_500_000, "National ID");

    const safeProfile = { ...profileFields(sanitizeProfile(profile)), email: profile.email };
    const passwordHash = await hashPassword(password);
    try {
        await transaction(async client => {
            const existing = await client.query(
                `SELECT 1 FROM users WHERE lower(username) = lower($1)
                 UNION ALL
                 SELECT 1 FROM user_registration_requests WHERE lower(username) = lower($1)
                 LIMIT 1`,
                [username]
            );
            if (existing.rowCount) fail("That username is already in use or has a pending request.", 409);
            await client.query(
                `INSERT INTO user_registration_requests (username, name, role, password_hash, profile_json)
                 VALUES ($1, $2, $3, $4, $5::jsonb)`,
                [username, name, role, passwordHash, JSON.stringify(safeProfile)]
            );
        });
    } catch (error) {
        if (isUniqueViolation(error)) fail("That username is already in use or has a pending request.", 409);
        throw error;
    }
}

/* ---------- sign-in and two-step verification ---------- */

function clientConfig(): JsonMap {
    return {
        appName: appName(),
        sessionIdleSeconds: sessionIdleSeconds(),
        timeZone: appTimeZone(),
        twoFactor: { totp: true, sms: smsAvailable(), email: emailAvailable() },
        payments: {
            enabled: paymentDriver() !== "none",
            testMode: paymentDriver() === "fake" || (process.env.PAWAPAY_ENV || "sandbox").toLowerCase() !== "production",
            currency: paymentCurrency(),
            providers: Object.entries(PAYMENT_PROVIDERS).map(([code, label]) => ({ code, label })),
        },
    };
}

async function completeLogin(ctx: Context, user: UserRow): Promise<JsonMap> {
    ctx.session.regenerate();
    const data = ctx.session.data;
    delete data.pending_2fa;
    data.user_id = user.id;
    data.session_version = user.session_version;
    data.last_activity = Math.floor(Date.now() / 1000);
    data.csrf = randomHex(32);
    await query("DELETE FROM auth_attempts WHERE kind IN ('login', '2fa') AND username = $1 AND ip = $2", [
        user.username.toLowerCase(), ctx.ip,
    ]);
    await query(
        "UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = $1 AND (failed_attempts <> 0 OR locked_until IS NOT NULL)",
        [user.id]
    );
    sendSignInAlert(ctx, user);
    return { user: selfUser(user), csrf: data.csrf, config: clientConfig() };
}

/** Emails the user that their account was just signed in to, after the response is sent. */
function sendSignInAlert(ctx: Context, user: UserRow): void {
    if (!user.email || !emailAvailable()) return;
    const email = user.email;
    const details = ctx.signInDetails();
    const message = `Hello ${user.name},\n\nYour Le Prince Business account "${user.username}" was just signed in to.\n\n${details}\n\n` +
        "If this was you, no action is needed. If it was not you, change your password now and contact the IT System Manager.";
    after(() => sendEmail(email, "New sign-in to your Le Prince Business account", message)
        .catch(error => console.error("Sign-in alert email failed:", (error as Error).message)));
}

function secondFactorDestination(user: UserRow, method: string): string {
    if (method === "sms") {
        if (!smsAvailable()) {
            fail("SMS sending is not configured on this server. Ask IT to configure it or choose another method.", 503);
        }
        const phone = normalizePhone(String(profileOf(user).phone ?? ""));
        if (phone === null) fail("Add a valid phone number to your profile first.", 422);
        return phone;
    }
    if (method === "email") {
        if (!emailAvailable()) {
            fail("Email sending is not configured on this server. Ask IT to configure it or choose another method.", 503);
        }
        if (!user.email) fail("Add an email address to your profile first.", 422);
        return user.email;
    }
    fail("Unsupported verification method.", 422);
}

async function assertEmailFree(email: string, userId: number): Promise<void> {
    const taken = await query("SELECT 1 FROM users WHERE lower(email) = $1 AND id <> $2", [email, userId]);
    if (taken.rowCount) fail("This email address is already used by another account.", 409);
}

/** Generates a 6-digit code into a session slot and sends it. Returns the masked destination. */
async function issueCode(ctx: Context, slot: CodeSlot, user: UserRow, method: string, purpose: string): Promise<string> {
    const destination = secondFactorDestination(user, method);
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const now = Math.floor(Date.now() / 1000);
    slot.code_hash = sha256Hex(code);
    slot.code_expires = now + 600;
    slot.sent_at = now;
    const message = `Your Le Prince Business ${purpose} code is ${code}. It expires in 10 minutes. Never share it.`;
    await ctx.recordAttempt("2fa-send", user.username);
    try {
        if (method === "sms") {
            await sendSms(destination, message);
            return maskPhone(destination);
        }
        await sendEmail(destination, `Your ${purpose} verification code: ${code}`,
            `${message}\n\nRequested from:\n${ctx.signInDetails()}\n\nIf you did not request this code, change your password and contact the IT System Manager.`);
        return maskEmail(destination);
    } catch (error) {
        console.error("Verification code delivery failed:", (error as Error).message);
        fail("The verification code could not be sent. Try again shortly or contact IT.", 502);
    }
}

function codeMatches(slot: CodeSlot, code: string): boolean {
    const clean = code.replace(/\s+/g, "");
    return Boolean(slot.code_hash) && (slot.code_expires ?? 0) >= Date.now() / 1000 &&
        /^[0-9]{6}$/.test(clean) && safeEqual(slot.code_hash!, sha256Hex(clean));
}

async function verifySecondFactor(user: UserRow, method: string, code: string, pending: CodeSlot): Promise<boolean> {
    if (method !== "totp") return codeMatches(pending, code);
    if (!user.totp_secret) return false;
    const counter = totpVerify(decryptSecret(user.totp_secret), code, user.totp_last_counter);
    if (counter === null) return false;
    await query("UPDATE users SET totp_last_counter = $1 WHERE id = $2", [counter, user.id]);
    return true;
}

/* ---------- payments ---------- */

/* Ages are computed by the database so server and database clocks never disagree. */
const PAYMENT_SELECT = `SELECT payments.*,
    EXTRACT(EPOCH FROM (now() - payments.created_at))::int AS age_seconds,
    EXTRACT(EPOCH FROM (now() - payments.updated_at))::int AS idle_seconds,
    EXTRACT(EPOCH FROM payments.created_at)::bigint AS created_unix
    FROM payments`;

async function findPayment(column: "id" | "deposit_id", value: string | number): Promise<PaymentRow | null> {
    const result = await query<PaymentRow>(`${PAYMENT_SELECT} WHERE payments.${column} = $1`, [value]);
    return result.rows[0] ?? null;
}

function paymentView(row: PaymentRow): JsonMap {
    return {
        depositId: row.deposit_id,
        status: row.status,
        amount: Number(row.amount),
        currency: row.currency,
        provider: row.provider,
        providerLabel: PAYMENT_PROVIDERS[row.provider] ?? row.provider,
        phone: maskPhone(row.phone),
        failureMessage: row.status === "FAILED" ? failureMessageFor(row.failure_code, row.failure_message) : null,
        saleId: row.sale_id,
        createdAt: new Date(Number(row.created_unix) * 1000).toISOString().replace(/\.\d{3}Z$/, "+00:00"),
    };
}

/** Re-checks a non-final payment with the provider and stores the result. */
async function refreshPayment(row: PaymentRow): Promise<PaymentRow> {
    if (!["PENDING", "PROCESSING"].includes(row.status)) return row;
    const result = await fetchDepositStatus(row);
    let status = result.status;
    if (status === "NOT_FOUND") {
        if (Number(row.age_seconds) < 120) return row;
        status = "FAILED";
        result.failureCode = "NOT_STARTED";
        result.failureMessage = "The payment was not started by the provider. Try again.";
    }
    if (!["PROCESSING", "COMPLETED", "FAILED"].includes(status) || status === row.status) return row;
    await query(
        `UPDATE payments SET status = $1, failure_code = $2, failure_message = $3, provider_transaction_id = $4
         WHERE id = $5 AND status IN ('PENDING', 'PROCESSING')`,
        [
            status,
            result.failureCode ?? null,
            result.failureMessage ? String(result.failureMessage).slice(0, 255) : null,
            result.providerTransactionId ?? null,
            row.id,
        ]
    );
    return { ...row, ...((await findPayment("id", row.id)) ?? {}) };
}

/* ---------- request handling ---------- */

type Result = { payload: JsonMap; status?: number };

async function handle(ctx: Context): Promise<Result> {
    ctx.checkSameOrigin();
    const action = ctx.request.nextUrl.searchParams.get("action") ?? "";
    const method = ctx.method;
    const session = ctx.session;
    let match: RegExpMatchArray | null;

    if (!action.startsWith("auth/") && action !== "payments/callback") {
        const current = await ctx.authenticatedUser(false);
        if (current && twoFactorSetupRequired(current)) fail("Set up two-step verification to continue.", 403);
    }

    if (action === "payments/callback" && method === "POST") {
        // pawaPay server-to-server callback. The body is never trusted: the
        // deposit's state is re-read from pawaPay before anything changes.
        let depositId = "";
        try {
            const payload = JSON.parse(await ctx.request.text());
            depositId = String(payload?.depositId ?? "");
        } catch {
            depositId = "";
        }
        const row = isUuid(depositId) ? await findPayment("deposit_id", depositId) : null;
        if (row) await refreshPayment(row);
        return { payload: { ok: true } };
    }

    if (action === "cron/daily-sales-summary" && (method === "GET" || method === "POST")) {
        // Called by a scheduler (vercel.json crons) with "Authorization: Bearer <CRON_SECRET>".
        const secret = env("CRON_SECRET");
        if (secret === "") fail("CRON_SECRET is not set on the server.", 503);
        if (!safeEqual(`Bearer ${secret}`, ctx.request.headers.get("authorization") ?? "")) fail("Unauthorized.", 401);
        const params = ctx.request.nextUrl.searchParams;
        // Default: yesterday in the business time zone, so the whole day is included.
        const date = params.get("date") ?? previousDate(businessDate(new Date()));
        if (!isDateKey(date)) fail("date must be YYYY-MM-DD.", 422);
        return { payload: await sendDailySalesSummary(date, params.get("force") === "1") };
    }

    if (action === "payments/deposits" && method === "POST") {
        const user = await ctx.requireRole(SALES_ROLES);
        ctx.requireCsrf();
        if (paymentDriver() === "none") fail("Mobile-money payments are not configured. Ask IT to set up pawaPay.", 503);
        await ctx.throttle("payment", 20, 10, user.username);
        const body = await ctx.body();
        const maxAmount = envInt("PAYMENT_MAX_AMOUNT", 5000000);
        const amount = numberValue(body.amount ?? null);
        if (amount === null || amount < 1 || Math.floor(amount) !== amount || amount > maxAmount) {
            fail(`Enter a whole amount between 1 and ${maxAmount.toLocaleString("en-US")} ${paymentCurrency()}.`, 422);
        }
        const phone = normalizePhone(String(body.phone ?? ""));
        if (phone === null || (paymentCurrency() === "RWF" && !phone.startsWith("250"))) {
            fail("Enter the customer’s mobile-money number, for example 0788123456.", 422);
        }
        const provider = String(body.provider ?? "") || predictProvider(phone) || "";
        if (!(provider in PAYMENT_PROVIDERS)) fail("Choose MTN MoMo or Airtel Money.", 422);

        await ctx.recordAttempt("payment", user.username);
        const depositId = randomUUID();
        await query(
            `INSERT INTO payments (deposit_id, provider, phone, amount, currency, status, created_by)
             VALUES ($1, $2, $3, $4, $5, 'PENDING', $6)`,
            [depositId, provider, phone, amount, paymentCurrency(), user.id]
        );
        const result = await initiateDeposit(depositId, amount, phone, provider, `SALE-${user.id}-${Math.floor(Date.now() / 1000)}`);
        const status = result.status === "ACCEPTED" ? "PROCESSING" : result.status === "REJECTED" ? "FAILED" : "PENDING";
        await query("UPDATE payments SET status = $1, failure_code = $2, failure_message = $3 WHERE deposit_id = $4", [
            status, result.failureCode, result.failureMessage ? result.failureMessage.slice(0, 255) : null, depositId,
        ]);
        return { payload: { payment: paymentView((await findPayment("deposit_id", depositId))!) }, status: 201 };
    }

    if ((match = action.match(/^payments\/deposits\/([0-9a-fA-F-]{36})$/)) && method === "GET") {
        const user = await ctx.authenticatedUser(true);
        const row = await findPayment("deposit_id", match[1].toLowerCase());
        if (!row || (!isOwnerRole(user) && Number(row.created_by) !== user.id)) fail("Payment was not found.", 404);
        return { payload: { payment: paymentView(await refreshPayment(row)) } };
    }

    if (action === "payments" && method === "GET") {
        const user = await ctx.authenticatedUser(true);
        const select = PAYMENT_SELECT.replace("payments.*,", "payments.*, users.name AS cashier_name,") +
            " LEFT JOIN users ON users.id = payments.created_by";
        let rows: PaymentRow[];
        if (isOwnerRole(user)) {
            rows = (await query<PaymentRow>(`${select} ORDER BY payments.created_at DESC, payments.id DESC LIMIT 200`)).rows;
        } else if (SALES_ROLES.includes(user.role)) {
            rows = (await query<PaymentRow>(
                `${select} WHERE payments.created_by = $1 ORDER BY payments.created_at DESC, payments.id DESC LIMIT 30`,
                [user.id]
            )).rows;
        } else {
            fail("You do not have permission to view payments.", 403);
        }
        const payments = [];
        for (let row of rows) {
            if (["PENDING", "PROCESSING"].includes(row.status) && Number(row.idle_seconds) > 20 && Number(row.age_seconds) < 86400) {
                row = { ...row, ...(await refreshPayment(row)) };
            }
            payments.push({ ...paymentView(row), cashier: row.cashier_name ?? "Former user" });
        }
        return { payload: { payments } };
    }

    if (action === "auth/me" && method === "GET") {
        const user = await ctx.authenticatedUser(false);
        delete session.data.left_at;
        session.data.csrf ||= randomHex(32);
        return { payload: { user: user ? selfUser(user) : null, csrf: session.data.csrf, config: clientConfig() } };
    }

    if (action === "auth/register" && method === "POST") {
        ctx.requireCsrf();
        await ctx.throttle("register", 5, 60);
        const body = await ctx.body();
        if (body.profile === null || typeof body.profile !== "object") fail("Registration profile is required.", 422);
        await createRegistrationRequest(body.profile as JsonMap, String(body.password ?? ""));
        await ctx.recordAttempt("register");
        await notifyRole("IT", "New account request", "A new staff account request is waiting for IT review in Le Prince Business Group.");
        return { payload: { ok: true }, status: 201 };
    }

    if (action === "auth/password-reset-request" && method === "POST") {
        ctx.requireCsrf();
        await ctx.throttle("reset-request", 5, 60);
        const body = await ctx.body();
        const username = String(body.username ?? "").trim();
        if (username === "" || byteLength(username) > 120) fail("Enter a valid username.", 422);
        await ctx.recordAttempt("reset-request", username);

        const found = await query<{ id: number }>("SELECT id FROM users WHERE lower(username) = lower($1) AND is_active", [username]);
        if (found.rows[0]) {
            const inserted = await query(
                "INSERT INTO password_reset_requests (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
                [found.rows[0].id]
            );
            if (inserted.rowCount) {
                await notifyRole("IT", "Password reset requested", `A password reset was requested for account "${username}". Review it in Le Prince Business Group.`);
            }
        }
        return { payload: { ok: true }, status: 202 };
    }

    if (action === "auth/login" && method === "POST") {
        ctx.requireCsrf();
        const body = await ctx.body();
        const username = String(body.username ?? "").trim();
        const password = String(body.password ?? "");
        if (username === "" || password === "") fail("Enter your username and password.", 422);
        await ctx.throttle("login", 30, 15);
        await ctx.throttle("login", 5, 15, username);

        const user = await userByUsername(username);
        if (user && user.is_active && lockSecondsLeft(user) > 0) {
            // Locked: refuse even a correct password, without checking it.
            await burnPasswordCheck(password);
            await ctx.recordAttempt("login", username);
            fail(lockedMessage(lockSecondsLeft(user)), 423);
        }
        if (!user) await burnPasswordCheck(password);
        const valid = Boolean(user && user.is_active && (await verifyPassword(password, user.password_hash)));
        if (!valid || !user) {
            await ctx.recordAttempt("login", username);
            if (user && user.is_active && (await recordWrongPassword(user))) {
                sendLockoutAlerts(ctx, user);
                fail(lockedMessage(lockMinutes() * 60), 423);
            }
            fail("Invalid username or password.", 401);
        }

        // Every sign-in is confirmed with a code sent by email, whatever 2FA method the user chose.
        if (!emailAvailable()) fail("Sign-in codes cannot be sent because email is not configured. Contact IT.", 503);
        session.regenerate();
        delete session.data.user_id;
        delete session.data.session_version;
        delete session.data.last_activity;
        session.data.pending_2fa = {
            user_id: user.id,
            method: "email",
            expires: Math.floor(Date.now() / 1000) + 600,
            attempts: 0,
        };
        if (!user.email) {
            // No email on the account yet: the user enters one next (auth/2fa/email).
            return { payload: { twoFactorRequired: true, method: "email", needsEmail: true, destination: null, csrf: session.data.csrf } };
        }
        const destination = await issueCode(ctx, session.data.pending_2fa, user, "email", "sign-in");
        return { payload: { twoFactorRequired: true, method: "email", destination, csrf: session.data.csrf } };
    }

    if (action === "auth/2fa/email" && method === "POST") {
        ctx.requireCsrf();
        const pending = session.data.pending_2fa;
        if (!pending || pending.expires < Date.now() / 1000) {
            delete session.data.pending_2fa;
            fail("Your verification step expired. Sign in again.", 401);
        }
        const user = await userById(pending.user_id);
        if (!user || !user.is_active) {
            delete session.data.pending_2fa;
            fail("Sign in again.", 401);
        }
        if (user.email) fail("Your account already has an email address. Sign in again.", 409);
        const email = validateEmail((await ctx.body()).email);
        if (email === null) fail("Enter your email address.", 422);
        await assertEmailFree(email, user.id);
        if (pending.sent_at && Date.now() / 1000 - pending.sent_at < 30) fail("Wait 30 seconds before requesting another code.", 429);
        await ctx.throttle("2fa-send", 6, 60);
        pending.email = email;
        return { payload: { ok: true, destination: await issueCode(ctx, pending, { ...user, email }, "email", "sign-in") } };
    }

    if (action === "auth/2fa/verify" && method === "POST") {
        ctx.requireCsrf();
        const pending = session.data.pending_2fa;
        if (!pending || pending.expires < Date.now() / 1000) {
            delete session.data.pending_2fa;
            fail("Your verification step expired. Sign in again.", 401);
        }
        await ctx.throttle("2fa", 10, 15);
        const user = await userById(pending.user_id);
        if (!user || !user.is_active) {
            delete session.data.pending_2fa;
            fail("Sign in again.", 401);
        }
        const code = String((await ctx.body()).code ?? "");
        if (!user.email && !pending.email) fail("Enter your email address to receive a code.", 422);
        if (!(await verifySecondFactor(user, pending.method, code, pending))) {
            await ctx.recordAttempt("2fa", user.username);
            pending.attempts += 1;
            if (pending.attempts >= 5) {
                delete session.data.pending_2fa;
                fail("Too many incorrect codes. Sign in again.", 401);
            }
            fail("The verification code is incorrect or expired.", 422);
        }
        if (!user.email && pending.email) {
            // The code proved the user owns this address: keep it on the account.
            await query("UPDATE users SET email = $1 WHERE id = $2 AND (email IS NULL OR email = '')", [pending.email, user.id]);
            user.email = pending.email;
        }
        delete session.data.pending_2fa;
        return { payload: await completeLogin(ctx, user) };
    }

    if (action === "auth/2fa/resend" && method === "POST") {
        ctx.requireCsrf();
        const pending = session.data.pending_2fa;
        if (!pending || pending.expires < Date.now() / 1000 || pending.method === "totp") {
            fail("Sign in again to receive a new code.", 401);
        }
        if (Date.now() / 1000 - (pending.sent_at ?? 0) < 30) fail("Wait 30 seconds before requesting another code.", 429);
        await ctx.throttle("2fa-send", 6, 60);
        const user = await userById(pending.user_id);
        if (!user) fail("Sign in again.", 401);
        const email = user.email || pending.email;
        if (!email) fail("Enter your email address first.", 422);
        return { payload: { ok: true, destination: await issueCode(ctx, pending, { ...user, email }, "email", "sign-in") } };
    }

    if (action === "auth/logout" && method === "POST") {
        await ctx.authenticatedUser(false);
        ctx.requireCsrf();
        session.reset();
        return { payload: { ok: true, csrf: session.data.csrf } };
    }

    if (action === "auth/leave" && method === "POST") {
        const user = await ctx.authenticatedUser(false);
        ctx.requireCsrf();
        if (user) session.data.left_at = Math.floor(Date.now() / 1000);
        return { payload: { ok: true } };
    }

    if (action === "auth/heartbeat" && method === "POST") {
        await ctx.authenticatedUser(true);
        ctx.requireCsrf();
        return { payload: { ok: true } };
    }

    if (action === "auth/profile" && method === "PUT") {
        const user = await ctx.authenticatedUser(true);
        ctx.requireCsrf();
        const body = await ctx.body();
        // Name and username identify a user's records, so only IT can change them.
        if (("name" in body && String(body.name ?? "").trim() !== user.name) ||
            ("username" in body && String(body.username ?? "").trim() !== user.username)) {
            fail("Ask the IT System Manager to change your name or username.", 403);
        }

        const profile = profileOf(user);
        const allowed: JsonMap = {};
        for (const key of ["phone", "address", "addressParts", "image"]) if (key in body) allowed[key] = body[key];
        const changes = sanitizeProfile(allowed);
        if ("phone" in changes && changes.phone === "") fail("A phone number is required.", 422);
        const phoneChanged = "phone" in changes && changes.phone !== String(profile.phone ?? "");
        if (phoneChanged && normalizePhone(String(changes.phone)) === null) {
            fail("Enter a valid phone number, for example 0788123456.", 422);
        }
        // Sign-in codes go to this address, so it is required, and a new one must be confirmed
        // with a code sent to it (a typo would otherwise lock the user out at the next sign-in).
        const email = "email" in body ? validateEmail(body.email) : (user.email || null);
        if (email === null) fail("An email address is required: your sign-in codes are sent there.", 422);
        if (email !== (user.email || "").toLowerCase()) {
            const pending = session.data.pending_email_change;
            if (!pending || pending.email !== email || (pending.code_expires ?? 0) < Date.now() / 1000) {
                fail("Confirm your new email address with the code we send to it.", 428);
            }
            if (!codeMatches(pending, String(body.emailCode ?? ""))) {
                pending.attempts += 1;
                if (pending.attempts >= 5) delete session.data.pending_email_change;
                fail("The email confirmation code is incorrect or expired.", 422);
            }
            await assertEmailFree(email, user.id);
            delete session.data.pending_email_change;
        }

        if (user.two_factor_method === "sms" && phoneChanged) {
            fail("Turn off two-step verification before changing the phone number it uses.", 409);
        }

        await query("UPDATE users SET email = $1, profile_json = $2::jsonb WHERE id = $3", [
            email, JSON.stringify(profileFields({ ...profile, ...changes })), user.id,
        ]);
        return { payload: { user: selfUser((await userById(user.id))!) } };
    }

    if (action === "auth/profile/email-code" && method === "POST") {
        const user = await ctx.authenticatedUser(true);
        ctx.requireCsrf();
        const email = validateEmail((await ctx.body()).email);
        if (email === null) fail("Enter your email address.", 422);
        if (email === (user.email || "").toLowerCase()) fail("This is already your email address.", 422);
        await assertEmailFree(email, user.id);
        const previous = session.data.pending_email_change;
        if (previous?.sent_at && Date.now() / 1000 - previous.sent_at < 30) fail("Wait 30 seconds before requesting another code.", 429);
        await ctx.throttle("2fa-send", 6, 60);
        session.data.pending_email_change = { email, attempts: 0 };
        const destination = await issueCode(ctx, session.data.pending_email_change, { ...user, email }, "email", "email confirmation");
        return { payload: { ok: true, destination } };
    }

    if (action === "auth/2fa/setup" && method === "POST") {
        const user = await ctx.authenticatedUser(true);
        ctx.requireCsrf();
        const body = await ctx.body();
        if (!(await verifyPassword(String(body.password ?? ""), user.password_hash))) {
            await ctx.recordAttempt("2fa-setup", user.username);
            await ctx.throttle("2fa-setup", 5, 15, user.username);
            fail("Your current password is incorrect.", 422);
        }
        const requested = String(body.method ?? "");
        const now = Math.floor(Date.now() / 1000);
        if (requested === "totp") {
            const secret = totpGenerateSecret();
            session.data.pending_2fa_setup = { method: "totp", secret, expires: now + 900 };
            return {
                payload: {
                    method: "totp",
                    secret: secret.match(/.{1,4}/g)!.join(" "),
                    otpauthUri: totpUri(secret, user.username, appName()),
                },
            };
        }
        if (requested !== "sms" && requested !== "email") fail("Choose an authenticator app, SMS, or email.", 422);
        await ctx.throttle("2fa-send", 6, 60);
        session.data.pending_2fa_setup = { method: requested, expires: now + 600 };
        const destination = await issueCode(ctx, session.data.pending_2fa_setup, user, requested, "setup");
        return { payload: { method: requested, destination } };
    }

    if (action === "auth/2fa/enable" && method === "POST") {
        const user = await ctx.authenticatedUser(true);
        ctx.requireCsrf();
        const pending = session.data.pending_2fa_setup;
        if (!pending || pending.expires < Date.now() / 1000) fail("Setup expired. Start again.", 410);
        await ctx.throttle("2fa", 10, 15);
        const code = String((await ctx.body()).code ?? "");
        if (pending.method === "totp") {
            const counter = totpVerify(String(pending.secret ?? ""), code);
            if (counter === null) {
                await ctx.recordAttempt("2fa", user.username);
                fail("That code is not correct. Check the time on your phone and try the newest code.", 422);
            }
            let encrypted: string;
            try {
                encrypted = encryptSecret(String(pending.secret));
            } catch (error) {
                console.error(error);
                fail("The server is missing APP_KEY. Ask IT to set APP_KEY in the server environment.", 500);
            }
            await query(
                "UPDATE users SET two_factor_method = 'totp', totp_secret = $1, totp_last_counter = $2 WHERE id = $3",
                [encrypted, counter, user.id]
            );
        } else {
            if (!codeMatches(pending, code)) {
                await ctx.recordAttempt("2fa", user.username);
                fail("That code is not correct or has expired.", 422);
            }
            await query(
                "UPDATE users SET two_factor_method = $1, totp_secret = NULL, totp_last_counter = NULL WHERE id = $2",
                [pending.method, user.id]
            );
        }
        delete session.data.pending_2fa_setup;
        return { payload: { user: selfUser((await userById(user.id))!) } };
    }

    if (action === "auth/2fa/disable" && method === "POST") {
        const user = await ctx.authenticatedUser(true);
        ctx.requireCsrf();
        if (!(await verifyPassword(String((await ctx.body()).password ?? ""), user.password_hash))) {
            await ctx.recordAttempt("2fa-setup", user.username);
            await ctx.throttle("2fa-setup", 5, 15, user.username);
            fail("Your current password is incorrect.", 422);
        }
        if (envList("TWO_FACTOR_REQUIRED_ROLES").includes(user.role.toUpperCase())) {
            fail("Two-step verification is required for your role. Switch to another method instead.", 403);
        }
        await query(
            "UPDATE users SET two_factor_method = 'none', totp_secret = NULL, totp_last_counter = NULL WHERE id = $1",
            [user.id]
        );
        return { payload: { user: selfUser((await userById(user.id))!) } };
    }

    if (action === "notifications/test" && method === "POST") {
        const user = await ctx.requireRole(["IT"]);
        ctx.requireCsrf();
        const body = await ctx.body();
        const channel = String(body.channel ?? "");
        const to = String(body.to ?? "").trim();
        if (channel !== "sms" && channel !== "email") fail("Choose SMS or email.", 422);
        try {
            if (channel === "sms") {
                await sendSms(to, "Test SMS from Le Prince Business Group. SMS delivery is working.");
            } else {
                await sendEmail(to, "Test email from Le Prince Business Group", `Hello,\n\nEmail delivery is working.\n\nSent by ${user.name}.`);
            }
        } catch (error) {
            fail((error as Error).message, 502);
        }
        return { payload: { ok: true } };
    }

    if (action === "users" && method === "GET") {
        const current = await ctx.authenticatedUser(true);
        const users = (await activeUsers()).map(row => publicUser(row, current.role === "IT", isOwnerRole(current)));
        return { payload: { users } };
    }

    if (action === "users" && method === "POST") {
        await ctx.requireRole(["IT"]);
        ctx.requireCsrf();
        const body = await ctx.body();
        if (body.profile === null || typeof body.profile !== "object") fail("User profile is required.", 422);
        return { payload: { user: await addUser(body.profile as JsonMap, String(body.password ?? "")) }, status: 201 };
    }

    if (action === "users/password-reset-requests" && method === "GET") {
        await ctx.requireRole(["IT"]);
        const result = await query(
            `SELECT requests.id, users.username, users.name, users.role, ${LOCAL_TIME("requests.created_at")} AS requested_at
             FROM password_reset_requests AS requests
             INNER JOIN users ON users.id = requests.user_id
             ORDER BY requests.created_at, requests.id`
        );
        const requests = result.rows.map(row => ({
            id: Number(row.id), username: row.username, name: row.name, role: row.role, requestedAt: row.requested_at,
        }));
        return { payload: { requests } };
    }

    if ((match = action.match(/^users\/password-reset-requests\/([0-9]+)\/dismiss$/)) && method === "POST") {
        await ctx.requireRole(["IT"]);
        ctx.requireCsrf();
        const deleted = await query("DELETE FROM password_reset_requests WHERE id = $1", [Number(match[1])]);
        if (!deleted.rowCount) fail("Password-reset request was not found.", 404);
        return { payload: { ok: true } };
    }

    if (action === "users/registrations" && method === "GET") {
        await ctx.requireRole(["IT"]);
        const result = await query(
            `SELECT id, username, name, role, profile_json, ${LOCAL_TIME("created_at")} AS requested_at
             FROM user_registration_requests ORDER BY created_at, id`
        );
        const requests = result.rows.map(row => ({
            ...profileOf(row), id: Number(row.id), username: row.username, name: row.name, role: row.role, requestedAt: row.requested_at,
        }));
        return { payload: { requests } };
    }

    if ((match = action.match(/^users\/registrations\/([0-9]+)\/(approve|reject)$/)) && method === "POST") {
        await ctx.requireRole(["IT"]);
        ctx.requireCsrf();
        const requestId = Number(match[1]);
        if (match[2] === "reject") {
            const deleted = await query("DELETE FROM user_registration_requests WHERE id = $1", [requestId]);
            if (!deleted.rowCount) fail("Registration request was not found.", 404);
            return { payload: { ok: true } };
        }

        const role = roleCode(String((await ctx.body()).role ?? ""));
        if (!STAFF_ROLES.includes(role)) fail("IT must assign a valid role before approving this account.", 422);

        let newUserId: number;
        try {
            newUserId = await transaction(async client => {
                const found = await client.query(
                    `SELECT id, username, name, role, password_hash, profile_json
                     FROM user_registration_requests WHERE id = $1 FOR UPDATE`,
                    [requestId]
                );
                const registration = found.rows[0];
                if (!registration) fail("Registration request was not found.", 404);
                const profile: JsonMap = { ...profileOf(registration), createdFromApproval: true };
                const email = isValidEmail(String(profile.email ?? "")) ? String(profile.email) : null;
                const inserted = await client.query<{ id: number }>(
                    `INSERT INTO users (username, name, email, role, password_hash, profile_json)
                     VALUES ($1, $2, $3, $4, $5, $6::jsonb) RETURNING id`,
                    [registration.username, registration.name, email, role, registration.password_hash, JSON.stringify(profileFields(profile))]
                );
                await client.query("DELETE FROM user_registration_requests WHERE id = $1", [requestId]);
                return inserted.rows[0].id;
            });
        } catch (error) {
            if (isUniqueViolation(error)) {
                fail("That username is already in use. Reject this request and ask the applicant to choose another.", 409);
            }
            throw error;
        }
        const newUser = (await userById(newUserId))!;
        await notifyUser(newUser, "Your account was approved", `Hello ${newUser.name}, your Le Prince Business Group account "${newUser.username}" was approved. You can now sign in.`);
        return { payload: { user: publicUser(newUser, true) }, status: 201 };
    }

    if ((match = action.match(/^users\/([0-9]+)$/)) && method === "DELETE") {
        await ctx.requireRole(["IT"]);
        ctx.requireCsrf();
        const target = await userById(Number(match[1]));
        if (!target) fail("User account was not found.", 404);
        if (isOwnerRole(target)) fail("Business Owner and IT accounts are protected.", 403);
        await query("DELETE FROM users WHERE id = $1", [target.id]);
        return { payload: { ok: true } };
    }

    if ((match = action.match(/^users\/([0-9]+)\/unlock$/)) && method === "POST") {
        await ctx.requireRole(["IT"]);
        ctx.requireCsrf();
        const updated = await query<{ username: string }>(
            "UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = $1 RETURNING username",
            [Number(match[1])]
        );
        if (!updated.rowCount) fail("User account was not found.", 404);
        // Also clear the per-username sign-in throttle so the user can sign in straight away.
        await query("DELETE FROM auth_attempts WHERE kind = 'login' AND username = $1", [updated.rows[0].username.toLowerCase()]);
        return { payload: { ok: true } };
    }

    if (action === "users/reset-password" && method === "POST") {
        await ctx.requireRole(["IT"]);
        ctx.requireCsrf();
        const body = await ctx.body();
        const username = String(body.username ?? "").trim();
        const password = String(body.password ?? "");
        if (!passwordIsStrong(password)) fail(PASSWORD_RULE, 422);
        const resetTwoFactor = Boolean(body.resetTwoFactor);
        const updated = await query(
            `UPDATE users SET password_hash = $1, failed_attempts = 0, locked_until = NULL,
             session_version = session_version + 1` +
            (resetTwoFactor ? ", two_factor_method = 'none', totp_secret = NULL, totp_last_counter = NULL" : "") +
            " WHERE lower(username) = lower($2)",
            [await hashPassword(password), username]
        );
        if (!updated.rowCount) fail("No account was found for that username.", 404);
        await query("DELETE FROM auth_attempts WHERE kind = 'login' AND username = $1", [username.toLowerCase()]);
        const target = await userByUsername(username);
        if (target) {
            await notifyUser(target, "Your password was reset", `Hello ${target.name}, the IT System Manager reset the password for your Le Prince Business Group account` +
                (resetTwoFactor ? " and turned off two-step verification" : "") + ". If you did not ask for this, contact IT immediately.");
        }
        await query(
            `DELETE FROM password_reset_requests AS requests USING users
             WHERE users.id = requests.user_id AND lower(users.username) = lower($1)`,
            [username]
        );
        return { payload: { ok: true } };
    }

    if (action === "state" && method === "GET") {
        const user = await ctx.authenticatedUser(true);
        const result = await query<{ state_key: string; state_value: unknown; state_version: number }>(
            "SELECT state_key, state_value, state_version FROM app_state"
        );
        const state = stateDefaults();
        const versions: Record<string, number> = {};
        for (const row of result.rows) {
            state[row.state_key] = row.state_value;
            versions[row.state_key] = Number(row.state_version);
        }
        const scope: Scope = { user, nameIsUnique: await nameIsUnique(user.name) };
        const filtered = await filterStateForUser(state, scope);
        const users = (await activeUsers()).map(row => publicUser(row, user.role === "IT", isOwnerRole(user)));
        return { payload: { state: filtered, versions, users } };
    }

    if (action === "state" && method === "PUT") {
        const user = await ctx.authenticatedUser(true);
        ctx.requireCsrf();
        const body = await ctx.body();
        const state = body.state;
        const versions = body.versions ?? [];
        if (state === null || typeof state !== "object" || versions === null || typeof versions !== "object") {
            fail("State must be a JSON object.", 422);
        }
        const defaults = stateDefaults();
        const scope: Scope = { user, nameIsUnique: await nameIsUnique(user.name) };
        const conflict = "Application data changed in another session. Reload the page before saving again.";

        await transaction(async client => {
            const oldValues: JsonMap = {};
            const newValues: JsonMap = {};
            const load = async (key: string) => (await client.query<{ state_value: unknown; state_version: number }>(
                "SELECT state_value, state_version FROM app_state WHERE state_key = $1 FOR UPDATE",
                [key]
            )).rows[0];

            for (const [key, submitted] of Object.entries(state as JsonMap)) {
                if (!Object.prototype.hasOwnProperty.call(defaults, key)) fail("Unsupported application data key.", 422);
                const row = await load(key);
                const oldValue = row ? row.state_value : structuredClone(defaults[key]);
                const value = await mergeScopedState(key, oldValue, submitted, scope, client);
                oldValues[key] = oldValue;
                newValues[key] = value;

                if (normalizedJson(oldValue) === normalizedJson(value)) continue;
                const canWrite = key === "bar_products"
                    ? canWriteProducts(oldValue, value, user)
                    : key === "bar_cashier_inventories"
                        ? canWriteInventories(oldValue, value, user)
                        : canWriteStateKey(key, user.role);
                if (!canWrite) fail("You do not have permission to update this application data.", 403);

                const expectedVersion = Math.trunc(Number((versions as JsonMap)[key] ?? 0)) || 0;
                const currentVersion = row ? Number(row.state_version) : 0;
                if (expectedVersion !== currentVersion) fail(conflict, 409);

                const encoded = JSON.stringify(value ?? null);
                if (row) {
                    const updated = await client.query(
                        `UPDATE app_state SET state_value = $1::jsonb, state_version = state_version + 1, updated_by = $2
                         WHERE state_key = $3 AND state_version = $4`,
                        [encoded, user.id, key, currentVersion]
                    );
                    if (updated.rowCount !== 1) fail(conflict, 409);
                } else {
                    try {
                        await client.query(
                            "INSERT INTO app_state (state_key, state_value, updated_by) VALUES ($1, $2::jsonb, $3)",
                            [key, encoded, user.id]
                        );
                    } catch (error) {
                        if (isUniqueViolation(error)) fail(conflict, 409);
                        throw error;
                    }
                }
            }
            if ("bar_sales" in newValues && !("bar_cashier_inventories" in newValues)) {
                const row = await load("bar_cashier_inventories");
                oldValues.bar_cashier_inventories = row ? row.state_value : structuredClone(defaults.bar_cashier_inventories);
                newValues.bar_cashier_inventories = oldValues.bar_cashier_inventories;
            }
            await validateScopedWrites(client, oldValues, newValues, scope);
        });

        const saved = await query<{ state_key: string; state_version: number }>("SELECT state_key, state_version FROM app_state");
        const savedVersions = Object.fromEntries(saved.rows.map(row => [row.state_key, Number(row.state_version)]));
        return { payload: { ok: true, versions: savedVersions } };
    }

    fail("Endpoint not found.", 404);
}

export async function handleApiRequest(request: NextRequest): Promise<NextResponse> {
    let session: Session | null = null;
    let payload: JsonMap;
    let status = 200;
    try {
        session = await Session.load(request);
        const result = await handle(new Context(request, session));
        payload = result.payload;
        status = result.status ?? 200;
    } catch (error) {
        if (error instanceof ApiError) {
            payload = { error: error.message };
            status = error.status;
        } else {
            console.error(error);
            payload = { error: "The server could not complete the request. Check the server log." };
            status = 500;
        }
    }

    const response = NextResponse.json(payload, { status, headers: { "Cache-Control": "no-store" } });
    if (session) {
        try {
            const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0].trim();
            await session.save(response, (forwarded || request.nextUrl.protocol.replace(":", "")) === "https");
        } catch (error) {
            console.error("Could not save the session:", error);
            return NextResponse.json(
                { error: "The server could not complete the request. Check the server log." },
                { status: 500, headers: { "Cache-Control": "no-store" } }
            );
        }
    }
    return response;
}
