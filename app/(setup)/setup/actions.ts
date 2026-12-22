"use server";

import { redirect } from "next/navigation";
import { transaction } from "@/lib/server/db";
import { hashPassword } from "@/lib/server/crypto";
import { byteLength, passwordIsStrong } from "@/lib/server/users";

export type SetupState = { error: string; name: string; username: string };

/* Creates the first IT System Manager account. Server actions reject cross-origin posts. */
export async function createInitialAccount(_previous: SetupState, form: FormData): Promise<SetupState> {
    const username = String(form.get("username") ?? "").trim();
    const name = String(form.get("name") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const confirm = String(form.get("confirm_password") ?? "");
    // Returned with every error so the form keeps what was typed (passwords are re-entered).
    const failed = (error: string): SetupState => ({ error, name, username });

    if (username === "" || byteLength(username) > 120 || name === "" || byteLength(name) > 160) {
        return failed("Enter a valid username and full name.");
    }
    if (password !== confirm) {
        return failed("The passwords do not match.");
    }
    if (!passwordIsStrong(password)) {
        return failed("Use at least 8 characters, including uppercase and lowercase letters, a number, and a symbol.");
    }

    try {
        const passwordHash = await hashPassword(password);
        await transaction(async client => {
            await client.query("SELECT pg_advisory_xact_lock(hashtext('prince_first_account_setup'))");
            const count = await client.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM users");
            if (count.rows[0].count > 0) return;
            await client.query(
                "INSERT INTO users (username, name, role, password_hash, profile_json) VALUES ($1, $2, 'IT', $3, '{}'::jsonb)",
                [username, name, passwordHash]
            );
        });
    } catch (error) {
        console.error(error);
        return failed("Cannot connect to the database. Check DATABASE_URL and the server logs.");
    }
    redirect("/");
}
