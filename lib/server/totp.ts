import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { safeEqual } from "./crypto";

/* RFC 6238 time-based one-time passwords (Google Authenticator, Authy, Microsoft Authenticator). */

const PERIOD = 30;
const DIGITS = 6;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(bytes: Buffer): string {
    let bits = "";
    for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
    let output = "";
    for (let i = 0; i < bits.length; i += 5) output += ALPHABET[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)];
    return output;
}

function base32Decode(encoded: string): Buffer {
    const clean = encoded.replace(/[\s=-]/g, "").toUpperCase();
    let bits = "";
    for (const char of clean) {
        const position = ALPHABET.indexOf(char);
        if (position < 0) throw new Error("Invalid base32 secret.");
        bits += position.toString(2).padStart(5, "0");
    }
    const bytes: number[] = [];
    for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
    return Buffer.from(bytes);
}

export function totpGenerateSecret(): string {
    return base32Encode(randomBytes(20));
}

function codeAt(secret: string, counter: number): string {
    const message = Buffer.alloc(8);
    message.writeBigUInt64BE(BigInt(counter));
    const hash = createHmac("sha1", base32Decode(secret)).update(message).digest();
    const offset = hash[19] & 0x0f;
    const value = ((hash[offset] & 0x7f) << 24) | (hash[offset + 1] << 16) | (hash[offset + 2] << 8) | hash[offset + 3];
    return String(value % 10 ** DIGITS).padStart(DIGITS, "0");
}

/**
 * Verifies a code within ±1 time step. Returns the matched counter, or null.
 * Codes at or below lastCounter are rejected to prevent replay.
 */
export function totpVerify(secret: string, code: string, lastCounter: number | null = null): number | null {
    const clean = code.replace(/\s+/g, "");
    if (!/^[0-9]{6}$/.test(clean)) return null;
    const current = Math.floor(Date.now() / 1000 / PERIOD);
    for (let drift = -1; drift <= 1; drift++) {
        const counter = current + drift;
        if (lastCounter !== null && counter <= lastCounter) continue;
        if (safeEqual(codeAt(secret, counter), clean)) return counter;
    }
    return null;
}

export function totpUri(secret: string, accountName: string, issuer: string): string {
    return "otpauth://totp/" + encodeURIComponent(issuer + ":" + accountName) +
        "?secret=" + secret + "&issuer=" + encodeURIComponent(issuer) +
        "&algorithm=SHA1&digits=" + DIGITS + "&period=" + PERIOD;
}
