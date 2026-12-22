// Imports a MySQL/MariaDB dump of the old PHP app (for example a phpMyAdmin
// export) into the PostgreSQL database in DATABASE_URL.
//
//   npm run db:import-mysql -- path/to/prince_business.sql
//
// It copies users, app_state, user_registration_requests,
// password_reset_requests and payments. Existing passwords keep working.
// It refuses to run when the target already has users, so it cannot
// overwrite live data.

import { readFileSync, existsSync } from "node:fs";
import pg from "pg";
import { SCHEMA_SQL, SCHEMA_VERSION } from "../db/schema.mjs";

for (const file of [".env", ".env.local"]) {
    if (existsSync(file)) process.loadEnvFile(file);
}

const dumpPath = process.argv[2];
if (!dumpPath) {
    console.error("Usage: npm run db:import-mysql -- path/to/dump.sql");
    process.exit(1);
}
if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set.");
    process.exit(1);
}

const TABLES = ["users", "app_state", "user_registration_requests", "password_reset_requests", "payments"];
const JSON_COLUMNS = new Set(["profile_json", "state_value"]);
const BOOLEAN_COLUMNS = new Set(["is_active"]);
const TIME_COLUMNS = new Set(["created_at", "updated_at", "locked_until"]);

/** Parses the VALUES (...), (...) list of one INSERT statement starting at index i. */
function parseValues(sql, i) {
    const rows = [];
    let row = null;
    while (i < sql.length) {
        const c = sql[i];
        if (c === "(" && row === null) {
            row = [];
            i++;
        } else if (c === ")" && row !== null) {
            rows.push(row);
            row = null;
            i++;
        } else if (c === ";" && row === null) {
            return { rows, end: i + 1 };
        } else if (c === "'") {
            let value = "";
            i++;
            while (i < sql.length) {
                const ch = sql[i];
                if (ch === "\\") {
                    const next = sql[i + 1];
                    value += { n: "\n", r: "\r", t: "\t", 0: "\0", Z: "\x1a", b: "\b" }[next] ?? next;
                    i += 2;
                } else if (ch === "'" && sql[i + 1] === "'") {
                    value += "'";
                    i += 2;
                } else if (ch === "'") {
                    i++;
                    break;
                } else {
                    value += ch;
                    i++;
                }
            }
            row.push(value);
        } else if (row !== null && /[-0-9A-Za-z.]/.test(c)) {
            let token = "";
            while (i < sql.length && /[-0-9A-Za-z.+]/.test(sql[i])) token += sql[i++];
            row.push(token.toUpperCase() === "NULL" ? null : token);
        } else {
            i++;
        }
    }
    throw new Error("Unterminated INSERT statement.");
}

function parseDump(sql) {
    const data = Object.fromEntries(TABLES.map(table => [table, []]));
    const insert = /INSERT INTO `(\w+)` \(([^)]*)\) VALUES\s*/g;
    let match;
    while ((match = insert.exec(sql))) {
        const table = match[1];
        const columns = match[2].split(",").map(column => column.trim().replace(/`/g, ""));
        const { rows, end } = parseValues(sql, insert.lastIndex);
        insert.lastIndex = end;
        if (!data[table]) continue;
        for (const values of rows) {
            data[table].push(Object.fromEntries(columns.map((column, index) => [column, values[index]])));
        }
    }
    return data;
}

function convert(column, value) {
    if (value === null || value === undefined) return null;
    if (BOOLEAN_COLUMNS.has(column)) return value !== "0";
    if (JSON_COLUMNS.has(column)) {
        JSON.parse(value); // must be valid JSON
        return value;
    }
    if (TIME_COLUMNS.has(column)) return value.replace(" ", "T") + "Z"; // phpMyAdmin dumps use UTC
    return value;
}

const url = new URL(process.env.DATABASE_URL);
if (process.env.DATABASE_PASSWORD) url.password = encodeURIComponent(process.env.DATABASE_PASSWORD);
url.searchParams.delete("sslmode");
const local = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
const sslMode = (process.env.DATABASE_SSL || (local ? "disable" : "require")).toLowerCase();
const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n");
const client = new pg.Client({
    connectionString: url.toString(),
    ssl: sslMode === "disable" ? false : ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false },
});

const data = parseDump(readFileSync(dumpPath, "utf8"));
await client.connect();
try {
    await client.query("BEGIN");
    await client.query(SCHEMA_SQL);
    await client.query(
        `INSERT INTO app_meta (meta_key, meta_value) VALUES ('schema_version', $1)
         ON CONFLICT (meta_key) DO UPDATE SET meta_value = EXCLUDED.meta_value`,
        [String(SCHEMA_VERSION)]
    );
    const existing = await client.query("SELECT COUNT(*)::int AS count FROM users");
    if (existing.rows[0].count > 0) {
        throw new Error("The target database already has users. Import only into an empty database.");
    }

    for (const table of TABLES) {
        const targetColumns = new Set(
            (await client.query("SELECT column_name FROM information_schema.columns WHERE table_name = $1", [table]))
                .rows.map(row => row.column_name)
        );
        for (const row of data[table]) {
            const columns = Object.keys(row).filter(column => targetColumns.has(column));
            const values = columns.map(column => convert(column, row[column]));
            const placeholders = columns.map((column, index) => `$${index + 1}${JSON_COLUMNS.has(column) ? "::jsonb" : ""}`);
            await client.query(
                `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${placeholders.join(", ")})`,
                values
            );
        }
        if (targetColumns.has("id")) {
            await client.query(
                `SELECT setval(pg_get_serial_sequence('${table}', 'id'), GREATEST((SELECT MAX(id) FROM ${table}), 1), (SELECT MAX(id) FROM ${table}) IS NOT NULL)`
            );
        }
        console.log(`${table}: ${data[table].length} rows`);
    }
    await client.query("COMMIT");
    console.log("Import complete.");
} catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("Import failed, nothing was changed:", error.message);
    process.exitCode = 1;
} finally {
    await client.end();
}
