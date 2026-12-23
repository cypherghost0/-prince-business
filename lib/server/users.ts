import "server-only";
import { fail } from "./errors";
import { envList } from "./env";
import { isValidEmail } from "./notify";
import { get, isArr, isScalar, type JsonMap } from "./values";

export type UserRow = {
    id: number;
    username: string;
    name: string;
    email: string | null;
    role: string;
    password_hash: string;
    profile_json: unknown;
    two_factor_method: string;
    totp_secret: string | null;
    totp_last_counter: number | null;
    session_version: number;
    is_active: boolean;
    failed_attempts: number;
    locked_until: Date | null;
};

export const USER_COLUMNS = `id, username, name, email, role, password_hash, profile_json, two_factor_method,
    totp_secret, totp_last_counter, session_version, is_active, failed_attempts, locked_until`;

export const STAFF_ROLES = ["OWNER", "STOCK", "CASHIER", "JIBU", "WAITER", "AGENCY BANKING", "MTN EXPRESS SHOP", "AIRTEL MONEY SHOP"];

export const PASSWORD_RULE = "Password must be at least 8 characters and include uppercase and lowercase letters, a number, and a symbol.";

/** Byte length, as PHP's strlen() measured it. */
export function byteLength(value: string): number {
    return Buffer.byteLength(value, "utf8");
}

export function passwordIsStrong(password: string): boolean {
    return byteLength(password) >= 8 && /[A-Z]/.test(password) && /[a-z]/.test(password) &&
        /[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password);
}

export function profileOf(row: { profile_json?: unknown }): JsonMap {
    const profile = row.profile_json;
    return isArr(profile) && !Array.isArray(profile) ? { ...(profile as JsonMap) } : {};
}

/* ---------- uploaded files (data URLs) ---------- */

function sniffMime(bytes: Buffer): string {
    if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
    if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
    if (bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
    if (bytes.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
    return "application/octet-stream";
}

function decodeBase64Strict(value: string): Buffer | null {
    return /^[A-Za-z0-9+/]*={0,2}$/.test(value) ? Buffer.from(value, "base64") : null;
}

export function validateImageDataUrl(value: unknown, label: string, maxBytes = 1_200_000): string {
    if (value === null || value === undefined || value === "") return "";
    const match = typeof value === "string" ? value.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/) : null;
    if (!match) fail(label + " must be a JPG, PNG or WebP image.", 422);
    const contents = decodeBase64Strict(match[2]);
    if (!contents || contents.length > maxBytes) fail(label + " exceeds the allowed file size.", 413);
    if (sniffMime(contents) !== match[1]) fail(label + " file content does not match its file type.", 422);
    return value as string;
}

export function validateRegistrationFile(dataUrl: string, mimeType: string, maxBytes: number, label: string): void {
    const prefix = "data:" + mimeType + ";base64,";
    if (!dataUrl.startsWith(prefix)) {
        fail(label + " must be a valid " + (mimeType === "application/pdf" ? "PDF" : "JPG") + " file.", 422);
    }
    const contents = decodeBase64Strict(dataUrl.slice(prefix.length));
    if (!contents || contents.length > maxBytes) fail(label + " exceeds the allowed file size.", 413);
    if (sniffMime(contents) !== mimeType) fail(label + " file content does not match its file type.", 422);
}

function validatePdfDataUrl(value: unknown, label: string): string {
    if (value === null || value === undefined || value === "") return "";
    validateRegistrationFile(typeof value === "string" ? value : "", "application/pdf", 1_500_000, label);
    return String(value);
}

/* ---------- profile fields ---------- */

export function validateEmail(value: unknown): string | null {
    const email = String(value ?? "").trim().toLowerCase();
    if (email === "") return null;
    if (byteLength(email) > 190 || !isValidEmail(email)) fail("Enter a valid email address.", 422);
    return email;
}

function validateAddressParts(value: unknown): JsonMap {
    const result: JsonMap = {};
    for (const field of ["province", "district", "sector", "cell", "village"]) {
        const part = isArr(value) ? get(value, field) ?? "" : "";
        if (typeof part !== "string" || byteLength(part) > 120) fail("Address fields must be short text values.", 422);
        result[field] = part.trim();
    }
    return result;
}

export function validateShortText(value: unknown, label: string, max = 160): string {
    if (value !== null && value !== undefined && !isScalar(value)) fail(label + " is not valid.", 422);
    const text = (typeof value === "boolean" ? (value ? "1" : "") : String(value ?? "")).trim();
    if (byteLength(text) > max) fail(label + " is too long.", 422);
    return text;
}

/** Cleans every profile field accepted from a client. */
export function sanitizeProfile(profile: JsonMap): JsonMap {
    const clean: JsonMap = {};
    const has = (key: string) => Object.prototype.hasOwnProperty.call(profile, key);
    for (const field of ["phone", "fatherName", "fatherPhone", "motherName", "motherPhone", "address", "nationalIdName", "capitalContractName"]) {
        if (has(field)) clean[field] = validateShortText(profile[field], field, field === "address" ? 400 : 160);
    }
    if (has("gender")) {
        const gender = String(profile.gender ?? "");
        clean.gender = ["Female", "Male", "Other"].includes(gender) ? gender : "";
    }
    if (has("addressParts")) clean.addressParts = validateAddressParts(profile.addressParts);
    if (has("image")) clean.image = validateImageDataUrl(profile.image, "Profile photo");
    if (has("nationalId")) clean.nationalId = validatePdfDataUrl(profile.nationalId, "National ID");
    if (has("capitalContract")) clean.capitalContract = validatePdfDataUrl(profile.capitalContract, "Capital contract");
    return clean;
}

const PROFILE_FIELDS = [
    "phone", "fatherName", "fatherPhone", "motherName", "motherPhone",
    "gender", "address", "addressParts", "image", "nationalId",
    "nationalIdName", "capitalContract", "capitalContractName",
    "createdFromApproval",
];

export function profileFields(profile: JsonMap): JsonMap {
    const result: JsonMap = {};
    for (const field of PROFILE_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(profile, field)) result[field] = profile[field];
    }
    return result;
}

/* ---------- views ---------- */

/** Whole seconds until a locked account unlocks itself; 0 when it is not locked. */
export function lockSecondsLeft(row: { locked_until?: Date | null }): number {
    const until = row.locked_until ? new Date(row.locked_until).getTime() : 0;
    return Math.max(0, Math.ceil((until - Date.now()) / 1000));
}

export function publicUser(
    row: Pick<UserRow, "id" | "username" | "name" | "role" | "email" | "profile_json"> & { locked_until?: Date | null },
    includePrivate = false,
    includeContact = true
): JsonMap {
    const profile = profileOf(row);
    delete profile.password;
    delete profile.password_hash;
    if (!includePrivate) {
        for (const key of ["nationalId", "nationalIdName", "capitalContract", "capitalContractName", "fatherName", "fatherPhone", "motherName", "motherPhone"]) {
            delete profile[key];
        }
    }
    if (!includeContact) {
        for (const key of ["phone", "address", "addressParts", "gender", "image"]) delete profile[key];
    }
    const result: JsonMap = { ...profile, id: Number(row.id), username: row.username, name: row.name, role: row.role };
    if (includeContact) result.email = row.email ?? "";
    // Only IT (includePrivate) sees lock status, to unlock accounts.
    if (includePrivate && lockSecondsLeft(row) > 0) result.lockedUntil = new Date(row.locked_until!).toISOString();
    return result;
}

export function twoFactorSetupRequired(row: Pick<UserRow, "two_factor_method" | "role">): boolean {
    return (row.two_factor_method ?? "none") === "none" &&
        envList("TWO_FACTOR_REQUIRED_ROLES").includes(String(row.role).toUpperCase());
}

/** The signed-in user's own view, including security settings. */
export function selfUser(row: UserRow): JsonMap {
    return {
        ...publicUser(row, false, true),
        twoFactorMethod: row.two_factor_method ?? "none",
        twoFactorSetupRequired: twoFactorSetupRequired(row),
    };
}
