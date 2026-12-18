/* =========================================================
   SUPABASE SYNC BRIDGE
   Keeps your existing script.js working unchanged.
   - Loads all saved data from Supabase BEFORE script.js starts
   - Every localStorage.setItem("bar_...") is also saved to Supabase
========================================================= */

const SUPABASE_URL = "YOUR_PROJECT_URL";      // Project Settings > API > Project URL
const SUPABASE_ANON_KEY = "YOUR_ANON_KEY";    // Project Settings > API > anon public key

// These stay on each device only (login session), never sent to the database.
const LOCAL_ONLY_KEYS = [
    "bar_current_user",
    "bar_session_last_activity",
    "bar_cashier_inventory_migrated"
];

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const realSetItem = Storage.prototype.setItem;
const pending = {};
let flushTimer = null;

function isSyncedKey(key) {
    return typeof key === "string" && key.startsWith("bar_") && !LOCAL_ONLY_KEYS.includes(key);
}

async function flushToSupabase() {
    const rows = Object.keys(pending).map(key => ({
        key: key,
        value: pending[key],
        updated_at: new Date().toISOString()
    }));
    if (!rows.length) return;
    rows.forEach(r => delete pending[r.key]);

    const { error } = await sb.from("app_data").upsert(rows, { onConflict: "key" });
    if (error) {
        console.error("Supabase save failed:", error.message);
        rows.forEach(r => { pending[r.key] = r.value; }); // retry on next save
    }
}

// Every save made by script.js is also sent to Supabase (after a short delay).
Storage.prototype.setItem = function (key, value) {
    realSetItem.call(this, key, value);
    if (this === window.localStorage && isSyncedKey(key)) {
        try { pending[key] = JSON.parse(value); } catch (e) { pending[key] = value; }
        clearTimeout(flushTimer);
        flushTimer = setTimeout(flushToSupabase, 400);
    }
};

window.addEventListener("pagehide", flushToSupabase);

function loadScript(src) {
    return new Promise((resolve, reject) => {
        const el = document.createElement("script");
        el.src = src;
        el.onload = resolve;
        el.onerror = reject;
        document.body.appendChild(el);
    });
}

async function startApp() {
    try {
        const { data, error } = await sb.from("app_data").select("key, value");
        if (error) throw error;

        if (data.length) {
            // Database already has data: copy it into the page.
            data.forEach(row => {
                if (isSyncedKey(row.key))
                    realSetItem.call(localStorage, row.key, JSON.stringify(row.value));
            });
        } else {
            // First run: upload what is already saved in this browser.
            Object.keys(localStorage).filter(isSyncedKey).forEach(key => {
                try { pending[key] = JSON.parse(localStorage.getItem(key)); } catch (e) { }
            });
            await flushToSupabase();
        }
    } catch (err) {
        console.error(err);
        alert("Could not connect to the database. Showing data saved on this device only.");
    }

    await loadScript("script.js");

    // script.js waits for DOMContentLoaded to restore the session; it has
    // already fired by now, so trigger it manually.
    if (document.readyState !== "loading")
        window.dispatchEvent(new Event("DOMContentLoaded"));
}

startApp();
