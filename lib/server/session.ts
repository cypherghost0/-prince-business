import "server-only";
import type { NextRequest, NextResponse } from "next/server";
import { query } from "./db";
import { randomHex, sha256Hex } from "./crypto";
import { sessionIdleSeconds } from "./env";

/*
 * Server-side sessions stored in PostgreSQL (the PHP app used PHP sessions).
 * The cookie holds a random token; the table stores only its SHA-256.
 */

export const SESSION_COOKIE = "prince_session";

export type CodeSlot = {
    code_hash?: string;
    code_expires?: number;
    sent_at?: number;
};

export type SessionData = {
    csrf?: string;
    user_id?: number;
    session_version?: number;
    last_activity?: number;
    /** When the page was hidden or closed; the session ends unless the page comes back soon (a refresh). */
    left_at?: number;
    /** email: an address entered at sign-in by a user who has none; saved once its code is confirmed. */
    pending_2fa?: CodeSlot & { user_id: number; method: string; expires: number; attempts: number; email?: string };
    /** A new email address the signed-in user is confirming with a code. */
    pending_email_change?: CodeSlot & { email: string; attempts: number };
    pending_2fa_setup?: CodeSlot & { method: string; expires: number; secret?: string };
};

function lifetimeSeconds(): number {
    return Math.max(1440, sessionIdleSeconds());
}

/** Everything except the activity time, to tell whether a full write is needed. */
function snapshotOf(data: SessionData): string {
    return JSON.stringify({ ...data, last_activity: undefined });
}

export class Session {
    data: SessionData = {};
    private token: string | null = null;
    private loadedToken: string | null = null;
    private snapshot = snapshotOf({});
    private rotated = false;

    static async load(request: NextRequest): Promise<Session> {
        const session = new Session();
        const token = request.cookies.get(SESSION_COOKIE)?.value ?? "";
        if (/^[0-9a-f]{64}$/.test(token)) {
            const result = await query<{ data: SessionData }>(
                "SELECT data FROM sessions WHERE id = $1 AND updated_at > now() - make_interval(secs => $2)",
                [sha256Hex(token), lifetimeSeconds()]
            );
            if (result.rows[0]) {
                session.data = result.rows[0].data ?? {};
                session.token = token;
                session.loadedToken = token;
                session.snapshot = snapshotOf(session.data);
            }
        }
        return session;
    }

    /** New session id with the same data (session_regenerate_id). */
    regenerate(): void {
        this.token = null;
        this.rotated = true;
    }

    /** Clears the session but keeps a fresh CSRF token so the sign-in form keeps working. */
    reset(): void {
        this.data = { csrf: randomHex(32) };
        this.regenerate();
    }

    async save(response: NextResponse, secure: boolean): Promise<void> {
        if (this.rotated && this.loadedToken) {
            await query("DELETE FROM sessions WHERE id = $1", [sha256Hex(this.loadedToken)]);
        }
        if (Object.keys(this.data).length === 0) {
            return;
        }
        if (this.token && snapshotOf(this.data) === this.snapshot) {
            // Only the activity time changed. Never resurrect a session that a
            // concurrent request (sign-out) has deleted in the meantime.
            await query(
                "UPDATE sessions SET data = data || $2::jsonb, updated_at = now() WHERE id = $1",
                [sha256Hex(this.token), JSON.stringify({ last_activity: this.data.last_activity ?? null })]
            );
            return;
        }
        if (!this.token) {
            this.token = randomHex(32);
        }
        await query(
            `INSERT INTO sessions (id, data, updated_at) VALUES ($1, $2::jsonb, now())
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
            [sha256Hex(this.token), JSON.stringify(this.data)]
        );
        if (this.token !== this.loadedToken) {
            response.cookies.set(SESSION_COOKIE, this.token, {
                httpOnly: true,
                secure,
                sameSite: "strict",
                path: "/",
            });
        }
        if (Math.random() < 0.01) {
            await query("DELETE FROM sessions WHERE updated_at < now() - make_interval(secs => $1)", [lifetimeSeconds()]);
        }
    }
}
