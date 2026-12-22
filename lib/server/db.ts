import "server-only";
import { Pool, types, type PoolClient, type QueryResultRow } from "pg";
import { SCHEMA_SQL, SCHEMA_VERSION } from "@/db/schema.mjs";

// bigint columns hold ids, versions and amounts that fit in a JS number.
types.setTypeParser(types.builtins.INT8, value => parseInt(value, 10));

export type Db = Pool | PoolClient;

type Globals = { princePool?: Pool; princeSchemaReady?: Promise<void> };
const globals = globalThis as typeof globalThis & Globals;

function poolConfig() {
    const raw = process.env.DATABASE_URL;
    if (!raw) {
        throw new Error("DATABASE_URL is not set. Copy the connection string from Supabase into .env.");
    }
    const url = new URL(raw);
    // The password can be kept in DATABASE_PASSWORD so it needs no URL encoding.
    if (process.env.DATABASE_PASSWORD) url.password = encodeURIComponent(process.env.DATABASE_PASSWORD);
    // pg lets sslmode in the URL override the ssl option below, so it is removed here.
    url.searchParams.delete("sslmode");
    const local = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
    const mode = (process.env.DATABASE_SSL || (local ? "disable" : "require")).toLowerCase();
    const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n");
    return {
        connectionString: url.toString(),
        max: Number(process.env.DATABASE_POOL_MAX) || 5,
        idleTimeoutMillis: 10_000,
        connectionTimeoutMillis: 10_000,
        // With DATABASE_CA_CERT (Supabase: Project Settings > Database > SSL) the
        // server certificate is verified; otherwise the connection is encrypted only.
        ssl: mode === "disable" ? false : ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false },
    };
}

function pool(): Pool {
    if (!globals.princePool) {
        globals.princePool = new Pool(poolConfig());
        globals.princePool.on("error", error => console.error("PostgreSQL pool error:", error));
    }
    return globals.princePool;
}

async function migrate(): Promise<void> {
    const client = await pool().connect();
    try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(hashtext('prince_schema_migration'))");
        const meta = await client.query<{ exists: string | null }>("SELECT to_regclass('app_meta') AS exists");
        if (meta.rows[0].exists) {
            const version = await client.query<{ meta_value: string }>(
                "SELECT meta_value FROM app_meta WHERE meta_key = 'schema_version'"
            );
            if (Number(version.rows[0]?.meta_value ?? 0) >= SCHEMA_VERSION) {
                await client.query("COMMIT");
                return;
            }
        }
        await client.query(SCHEMA_SQL);
        await client.query(
            `INSERT INTO app_meta (meta_key, meta_value) VALUES ('schema_version', $1)
             ON CONFLICT (meta_key) DO UPDATE SET meta_value = EXCLUDED.meta_value`,
            [String(SCHEMA_VERSION)]
        );
        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }
}

/** The connection pool, with the schema created or upgraded on first use. */
export async function database(): Promise<Pool> {
    if (!globals.princeSchemaReady) {
        globals.princeSchemaReady = migrate().catch(error => {
            globals.princeSchemaReady = undefined;
            throw error;
        });
    }
    await globals.princeSchemaReady;
    return pool();
}

export async function query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = [], db?: Db) {
    return (db ?? (await database())).query<T>(sql, params);
}

/** Runs fn inside a transaction; rolls back when it throws. */
export async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await (await database()).connect();
    try {
        await client.query("BEGIN");
        const result = await fn(client);
        await client.query("COMMIT");
        return result;
    } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }
}

export function isUniqueViolation(error: unknown): boolean {
    return typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";
}
