import { query } from "@/lib/server/db";
import { appKeyConfigured } from "@/lib/server/crypto";
import { SetupForm } from "./setup-form";

export const dynamic = "force-dynamic";

/* One-time setup: creates the tables and the first IT System Manager account. */
export default async function SetupPage() {
    let accounts: number | null = null;
    try {
        const result = await query<{ count: number }>("SELECT COUNT(*)::int AS count FROM users");
        accounts = result.rows[0].count;
    } catch (error) {
        console.error(error);
    }

    return (
        <main>
            <h1>Initial system setup</h1>
            {accounts === null ? (
                <p className="error">
                    Cannot connect to the database. Check <code>DATABASE_URL</code> and the server logs.
                </p>
            ) : accounts > 0 ? (
                <p className="note">
                    An account already exists, so initial setup is disabled. <a href="/">Open the application</a>.
                </p>
            ) : (
                <>
                    <p className="note">
                        Create the first IT System Manager account. This one-time setup is disabled as soon as the account is created.
                    </p>
                    {!appKeyConfigured() && (
                        <p className="warning">
                            <code>APP_KEY</code> is not set. Authenticator-app sign-in will not work until it is. See the README.
                        </p>
                    )}
                    <SetupForm />
                </>
            )}
        </main>
    );
}
