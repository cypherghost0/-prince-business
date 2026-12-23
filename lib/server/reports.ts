import "server-only";
import { query } from "./db";
import { appTimeZone, env } from "./env";
import { emailAvailable, isValidEmail, sendEmail } from "./notify";
import { isArr, type JsonMap } from "./values";

/*
 * Daily sales summary email. Sales live in app_state.bar_sales (one JSON array);
 * each sale's id is the Date.now() of the moment it was recorded.
 */

/** YYYY-MM-DD of a moment in the business time zone (Africa/Kigali by default). */
export function businessDate(moment: Date): string {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: appTimeZone(), year: "numeric", month: "2-digit", day: "2-digit",
    }).format(moment);
}

/** Business-time-zone day of a sale: from its timestamp id, else its stored dateKey. */
export function saleDate(sale: JsonMap): string {
    const id = Number(sale.id);
    // Millisecond timestamps after 2001-09-09; anything else is not a timestamp.
    if (Number.isFinite(id) && id > 1e12 && id < 1e13) return businessDate(new Date(id));
    return String(sale.dateKey ?? "");
}

export function isDateKey(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T00:00:00Z");
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** The day before the given YYYY-MM-DD. */
export function previousDate(dateKey: string): string {
    const date = new Date(dateKey + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() - 1);
    return date.toISOString().slice(0, 10);
}

type Summary = {
    date: string;
    transactions: number;
    total: number;
    byCashier: { name: string; transactions: number; total: number }[];
    byMethod: { method: string; transactions: number; total: number }[];
};

export async function summarizeSales(date: string): Promise<Summary> {
    const result = await query<{ state_value: unknown }>("SELECT state_value FROM app_state WHERE state_key = 'bar_sales'");
    const all = result.rows[0]?.state_value;
    const sales = (Array.isArray(all) ? all : []).filter(
        (sale): sale is JsonMap => isArr(sale) && !Array.isArray(sale) && saleDate(sale as JsonMap) === date
    );

    const group = (keyOf: (sale: JsonMap) => string) => {
        const groups = new Map<string, { transactions: number; total: number }>();
        for (const sale of sales) {
            const key = keyOf(sale);
            const entry = groups.get(key) ?? { transactions: 0, total: 0 };
            entry.transactions += 1;
            entry.total += Number(sale.total) || 0;
            groups.set(key, entry);
        }
        return [...groups.entries()].sort((a, b) => b[1].total - a[1].total);
    };

    return {
        date,
        transactions: sales.length,
        total: sales.reduce((sum, sale) => sum + (Number(sale.total) || 0), 0),
        byCashier: group(sale => String(sale.cashier || sale.cashierUsername || "Former user"))
            .map(([name, entry]) => ({ name, ...entry })),
        byMethod: group(sale => String(sale.paymentMethod || "CASH"))
            .map(([method, entry]) => ({ method, ...entry })),
    };
}

const money = (amount: number) => `${Math.round(amount).toLocaleString("en-US")} RWF`;
const METHOD_LABELS: Record<string, string> = { CASH: "Cash", MOBILE_MONEY: "Mobile money" };

export function summaryEmail(summary: Summary): { subject: string; text: string } {
    const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "UTC" })
        .format(new Date(summary.date + "T00:00:00Z"));
    const lines = [
        `Daily sales summary for ${day} (${appTimeZone()} time).`,
        "",
        `Total sales: ${money(summary.total)}`,
        `Transactions: ${summary.transactions}`,
    ];
    if (summary.transactions > 0) {
        lines.push("", "By seller:");
        for (const row of summary.byCashier) lines.push(`- ${row.name}: ${money(row.total)} (${row.transactions})`);
        lines.push("", "By payment method:");
        for (const row of summary.byMethod) lines.push(`- ${METHOD_LABELS[row.method] ?? row.method}: ${money(row.total)} (${row.transactions})`);
    } else {
        lines.push("", "No sales were recorded on this day.");
    }
    lines.push("", "Open Le Prince Business > Daily Activities for the full list.");
    return { subject: `Sales summary ${summary.date}: ${money(summary.total)}, ${summary.transactions} sale${summary.transactions === 1 ? "" : "s"}`, text: lines.join("\n") };
}

/** DAILY_SUMMARY_EMAILS (comma-separated), else every active Business Owner and IT account with an email. */
export async function summaryRecipients(): Promise<string[]> {
    const configured = env("DAILY_SUMMARY_EMAILS").split(",").map(item => item.trim().toLowerCase()).filter(isValidEmail);
    if (configured.length > 0) return [...new Set(configured)];
    const result = await query<{ email: string }>(
        "SELECT DISTINCT lower(email) AS email FROM users WHERE role IN ('OWNER', 'IT') AND is_active AND email IS NOT NULL AND email <> ''"
    );
    return result.rows.map(row => row.email).filter(isValidEmail);
}

export type SummaryResult = { date: string; sent: boolean; reason?: string; recipients?: number; transactions?: number; total?: number };

/**
 * Sends the summary for one day once. The daily_sales_summaries row is claimed
 * first so overlapping runs cannot both send; it is released if sending fails.
 */
export async function sendDailySalesSummary(date: string, force = false): Promise<SummaryResult> {
    if (!emailAvailable()) return { date, sent: false, reason: "Email is not configured (MAIL_DRIVER)." };
    const recipients = await summaryRecipients();
    if (recipients.length === 0) {
        return { date, sent: false, reason: "No recipients. Set DAILY_SUMMARY_EMAILS or add an email to an Owner or IT account." };
    }
    const summary = await summarizeSales(date);

    if (force) await query("DELETE FROM daily_sales_summaries WHERE summary_date = $1", [date]);
    const claimed = await query(
        `INSERT INTO daily_sales_summaries (summary_date, transactions, total_amount, recipients)
         VALUES ($1, $2, $3, $4) ON CONFLICT (summary_date) DO NOTHING`,
        [date, summary.transactions, summary.total, recipients.length]
    );
    if (!claimed.rowCount) return { date, sent: false, reason: "Already sent for this date." };

    const { subject, text } = summaryEmail(summary);
    let delivered = 0;
    for (const to of recipients) {
        try {
            await sendEmail(to, subject, text);
            delivered += 1;
        } catch (error) {
            console.error(`Daily summary email to ${to} failed:`, (error as Error).message);
        }
    }
    if (delivered === 0) {
        await query("DELETE FROM daily_sales_summaries WHERE summary_date = $1", [date]);
        return { date, sent: false, reason: "Email delivery failed. Check the server log." };
    }
    await query("UPDATE daily_sales_summaries SET recipients = $2 WHERE summary_date = $1", [date, delivered]);
    return { date, sent: true, recipients: delivered, transactions: summary.transactions, total: summary.total };
}
