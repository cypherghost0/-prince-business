"use client";

import { useActionState } from "react";
import { createInitialAccount } from "./actions";

export function SetupForm() {
    const [state, action, pending] = useActionState(createInitialAccount, { error: "", name: "", username: "" });
    return (
        <>
            {state.error !== "" && <p className="error" role="alert">{state.error}</p>}
            <form action={action} autoComplete="off">
                <label htmlFor="name">Full name</label>
                <input id="name" name="name" maxLength={160} defaultValue={state.name} required />
                <label htmlFor="username">Username</label>
                <input id="username" name="username" maxLength={120} autoComplete="username" defaultValue={state.username} required />
                <label htmlFor="password">Password</label>
                <input id="password" name="password" type="password" minLength={8} autoComplete="new-password" required />
                <label htmlFor="confirm_password">Confirm password</label>
                <input id="confirm_password" name="confirm_password" type="password" minLength={8} autoComplete="new-password" required />
                <button type="submit" disabled={pending}>{pending ? "Creating account…" : "Create initial IT account"}</button>
            </form>
        </>
    );
}
