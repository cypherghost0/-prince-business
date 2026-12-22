import "server-only";

/* Configuration comes from environment variables (Next.js also loads .env / .env.local). */

export function env(key: string, fallback = ""): string {
    const value = process.env[key];
    return value === undefined || value === "" ? fallback : value;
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

export function sessionIdleSeconds(): number {
    return Math.max(60, Math.min(8 * 3600, envInt("SESSION_IDLE_MINUTES", 15) * 60));
}

export function appName(): string {
    return env("APP_NAME", "Le Prince Business");
}

/** Time zone used for dates shown as plain text (for example request times). */
export function appTimeZone(): string {
    return env("APP_TIMEZONE", "Africa/Kigali");
}
