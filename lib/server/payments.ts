import "server-only";
import { env, isLocalEnvironment } from "./env";
import { httpRequest } from "./notify";

/*
 * Mobile-money collections through pawaPay (API v2).
 *   PAYMENT_DRIVER = pawapay | fake | none
 * "fake" simulates pawaPay for local testing only (APP_ENV=local): a deposit
 * completes ~8 seconds after it starts; phone numbers ending in 000 fail.
 */

export const PAYMENT_PROVIDERS: Record<string, string> = {
    MTN_MOMO_RWA: "MTN MoMo",
    AIRTEL_RWA: "Airtel Money",
};

export type PaymentRow = {
    id: number;
    deposit_id: string;
    provider: string;
    phone: string;
    amount: number;
    currency: string;
    status: string;
    failure_code: string | null;
    failure_message: string | null;
    provider_transaction_id: string | null;
    sale_id: string | null;
    created_by: number | null;
    age_seconds: number;
    idle_seconds: number;
    created_unix: number;
    cashier_name?: string | null;
};

type StatusResult = {
    status: string;
    failureCode?: string | null;
    failureMessage?: string | null;
    providerTransactionId?: string | null;
};

export function paymentDriver(): string {
    const driver = env("PAYMENT_DRIVER", "none").toLowerCase();
    if (driver === "fake") return isLocalEnvironment() ? "fake" : "none";
    if (driver === "pawapay" && env("PAWAPAY_API_TOKEN") !== "") return "pawapay";
    return "none";
}

export function paymentCurrency(): string {
    return env("PAWAPAY_CURRENCY", "RWF").toUpperCase();
}

function pawapayBaseUrl(): string {
    return env("PAWAPAY_ENV", "sandbox").toLowerCase() === "production"
        ? "https://api.pawapay.io"
        : "https://api.sandbox.pawapay.io";
}

export function isUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

/** Predicts the provider from a Rwandan number: 078/079 MTN, 072/073 Airtel. */
export function predictProvider(msisdn: string): string | null {
    if (/^2507[89]/.test(msisdn)) return "MTN_MOMO_RWA";
    if (/^2507[23]/.test(msisdn)) return "AIRTEL_RWA";
    return null;
}

function pawapayCall(method: string, path: string, body: unknown = null) {
    return httpRequest(
        method,
        pawapayBaseUrl() + path,
        {
            Authorization: "Bearer " + env("PAWAPAY_API_TOKEN"),
            "Content-Type": "application/json",
            Accept: "application/json",
        },
        body === null ? null : JSON.stringify(body),
        30
    );
}

function customerMessage(): string {
    const message = env("PAWAPAY_CUSTOMER_MESSAGE", "Le Prince Business").replace(/[^A-Za-z0-9 ]/g, "").trim().slice(0, 22);
    return message.length >= 4 ? message : "Le Prince Business";
}

type FailureReason = { failureReason?: { failureCode?: string; failureMessage?: string } };

/**
 * Starts a deposit. status is ACCEPTED, REJECTED or UNKNOWN.
 * UNKNOWN means the outcome is uncertain (network/5xx); the status check decides later.
 */
export async function initiateDeposit(
    depositId: string,
    amount: number,
    phone: string,
    provider: string,
    reference: string
): Promise<{ status: string; failureCode: string | null; failureMessage: string | null }> {
    const unknown = { status: "UNKNOWN", failureCode: null, failureMessage: null };
    if (paymentDriver() === "fake") {
        return { status: "ACCEPTED", failureCode: null, failureMessage: null };
    }

    let result;
    try {
        result = await pawapayCall("POST", "/v2/deposits", {
            depositId,
            amount: String(amount),
            currency: paymentCurrency(),
            payer: { type: "MMO", accountDetails: { phoneNumber: phone, provider } },
            customerMessage: customerMessage(),
            clientReferenceId: reference.slice(0, 60),
        });
    } catch (error) {
        console.error("pawaPay initiate failed:", (error as Error).message);
        return unknown;
    }

    const json = (result.json ?? {}) as { status?: string } & FailureReason;
    const state = String(json.status ?? "");
    if (state === "ACCEPTED" || state === "DUPLICATE_IGNORED") {
        return { status: "ACCEPTED", failureCode: null, failureMessage: null };
    }
    if (state === "REJECTED" || (result.status >= 400 && result.status < 500)) {
        return {
            status: "REJECTED",
            failureCode: String(json.failureReason?.failureCode ?? "REJECTED"),
            failureMessage: String(json.failureReason?.failureMessage ?? "The payment was rejected by the provider."),
        };
    }
    return unknown;
}

/** Asks the provider for the deposit's current state: PROCESSING, COMPLETED, FAILED, NOT_FOUND or UNKNOWN. */
export async function fetchDepositStatus(payment: PaymentRow): Promise<StatusResult> {
    if (paymentDriver() === "fake") {
        if (Number(payment.age_seconds ?? 0) < 8) return { status: "PROCESSING" };
        return payment.phone.endsWith("000")
            ? { status: "FAILED", failureCode: "PAYMENT_NOT_APPROVED", failureMessage: "The customer did not approve the payment (simulated)." }
            : { status: "COMPLETED", providerTransactionId: "FAKE-" + payment.deposit_id.slice(0, 8) };
    }
    if (paymentDriver() !== "pawapay") return { status: "UNKNOWN" };

    let result;
    try {
        result = await pawapayCall("GET", "/v2/deposits/" + encodeURIComponent(payment.deposit_id));
    } catch (error) {
        console.error("pawaPay status check failed:", (error as Error).message);
        return { status: "UNKNOWN" };
    }
    if (result.status >= 500 || !result.json) return { status: "UNKNOWN" };
    if (result.json.status === "NOT_FOUND") return { status: "NOT_FOUND" };

    const data = (result.json.data ?? {}) as {
        status?: string;
        amount?: string | number;
        currency?: string;
        providerTransactionId?: string;
    } & FailureReason;
    const state = String(data.status ?? "");
    if (state === "COMPLETED") {
        // Defensive: the provider must confirm the amount and currency we asked for.
        if (Math.round(Number(data.amount ?? 0)) !== Number(payment.amount) ||
            String(data.currency ?? "").toUpperCase() !== payment.currency) {
            console.error("pawaPay amount mismatch for deposit " + payment.deposit_id);
            return { status: "FAILED", failureCode: "AMOUNT_MISMATCH", failureMessage: "The confirmed amount does not match the sale." };
        }
        return { status: "COMPLETED", providerTransactionId: String(data.providerTransactionId ?? "") };
    }
    if (state === "FAILED") {
        return {
            status: "FAILED",
            failureCode: String(data.failureReason?.failureCode ?? "FAILED"),
            failureMessage: String(data.failureReason?.failureMessage ?? "The payment failed."),
        };
    }
    return { status: "PROCESSING" };
}

export function failureMessageFor(code: string | null, fallback: string | null): string {
    const messages: Record<string, string> = {
        PAYMENT_NOT_APPROVED: "The customer did not approve the payment on their phone.",
        INSUFFICIENT_BALANCE: "The customer does not have enough mobile-money balance.",
        PAYER_NOT_FOUND: "This phone number is not registered for mobile money with the selected provider.",
        PAYER_LIMIT_REACHED: "The customer has reached their mobile-money transaction limit.",
        PAYMENT_IN_PROGRESS: "The customer already has a payment in progress. Ask them to finish it, then try again.",
        INVALID_PHONE_NUMBER: "The phone number is not valid for the selected provider.",
        AMOUNT_OUT_OF_BOUNDS: "The amount is outside the provider’s allowed limits.",
        PROVIDER_TEMPORARILY_UNAVAILABLE: "The mobile-money provider is temporarily unavailable. Try again shortly or take cash.",
    };
    return messages[String(code)] ?? (fallback || "The payment could not be completed.");
}
