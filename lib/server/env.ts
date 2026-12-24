import "server-only";

/* Configuration comes from environment variables (Next.js also loads .env / .env.local). */

export function env(key: string, fallback = ""): string {
    // Values pasted into a hosting dashboard often carry spaces or quotes: ignore them.
    const value = (process.env[key] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();
    return value === "" ? fallback : value;
}

export function envInt(key: string, fallback: number): number {
    const value = env(key);
    return /^-?[0-9]+$/.test(value) ? parseInt(value, 10) : fallback;
}

export function envList(key: string): string[] {
    return env(key)
        .split(",")
        .map(item => item.trim().toUpperCase())
        .filter(item => item !== "");
}

/** Vercel's live deployment counts as production even if APP_ENV says otherwise. */
function isVercelProduction(): boolean {
    return env("VERCEL_ENV") === "production";
}

export function isProduction(): boolean {
    return isVercelProduction() || env("APP_ENV", "production").toLowerCase() === "production";
}

export function isLocalEnvironment(): boolean {
    return !isVercelProduction() && env("APP_ENV", "production").toLowerCase() === "local";
}

/** Staff are always signed out after 2 minutes of inactivity; this is not configurable. */
export function sessionIdleSeconds(): number {
    return 120;
}

/**
 * Extra seconds the server waits past the idle limit. The browser sends a
 * heartbeat at most every 10 seconds of activity, so the server's last-activity
 * time can lag the user's last action by that much; without this grace the
 * server could expire a session a few seconds before the browser signs out.
 */
export const SESSION_GRACE_SECONDS = 15;

/** How long a page that went away has to come back (a refresh) before its session ends. */
export const SESSION_LEAVE_SECONDS = 20;

export function appName(): string {
    return env("APP_NAME", "Le Prince Business");
}

/** Time zone used for dates shown as plain text (for example request times). */
export function appTimeZone(): string {
    return env("APP_TIMEZONE", "Africa/Kigali");
}
