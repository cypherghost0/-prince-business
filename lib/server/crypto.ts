import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { env } from "./env";

export function randomHex(bytes = 32): string {
    return randomBytes(bytes).toString("hex");
}

export function sha256Hex(value: string): string {
    return createHash("sha256").update(value).digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
    const left = Buffer.from(a);
    const right = Buffer.from(b);
    return left.length === right.length && timingSafeEqual(left, right);
}

/* Passwords: bcrypt, compatible with hashes created by PHP's password_hash ($2y$). */
export async function hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
    if (!/^\$2[aby]\$/.test(hash)) {
        return false;
    }
    return bcrypt.compare(password, hash.replace(/^\$2y\$/, "$2b$"));
}

// Used when the username does not exist, so the response takes as long as a real check.
const DUMMY_HASH = "$2b$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2uheWG/igi.";
export async function burnPasswordCheck(password: string): Promise<void> {
    await bcrypt.compare(password, DUMMY_HASH);
}

/*
 * Secrets stored in the database (authenticator keys) are encrypted with
 * APP_KEY using AES-256-GCM. Same format as the PHP version: "v1:" + base64(iv|tag|cipher).
 */
function appKey(): Buffer {
    let key: Buffer | string = env("APP_KEY");
    if (key.startsWith("base64:")) {
        key = Buffer.from(key.slice(7), "base64");
    }
    const bytes = Buffer.isBuffer(key) ? key : Buffer.from(key, "utf8");
    if (bytes.length < 32) {
        throw new Error("APP_KEY is missing or too short. Set APP_KEY in the environment (see README).");
    }
    return createHash("sha256").update(bytes).digest();
}

export function appKeyConfigured(): boolean {
    try {
        appKey();
        return true;
    } catch {
        return false;
    }
}

export function encryptSecret(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", appKey(), iv);
    const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return "v1:" + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
}

export function decryptSecret(stored: string): string {
    if (!stored.startsWith("v1:")) {
        throw new Error("Unsupported secret format.");
    }
    const raw = Buffer.from(stored.slice(3), "base64");
    if (raw.length < 29) {
        throw new Error("Corrupted secret.");
    }
    try {
        const decipher = createDecipheriv("aes-256-gcm", appKey(), raw.subarray(0, 12));
        decipher.setAuthTag(raw.subarray(12, 28));
        return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
    } catch {
        throw new Error("The secret could not be decrypted. Was APP_KEY changed?");
    }
}
