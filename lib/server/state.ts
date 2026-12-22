import "server-only";
import type { PoolClient } from "pg";
import { ApiError } from "./errors";
import { query } from "./db";
import {
    get, hasKey, isArr, isEmpty, isScalar, isSet, normalizedJson, numberValue, omit, pick, rowsById,
    toFloat, toInt, toMap, toStr, vals, type JsonMap,
} from "./values";

/*
 * Shared application data (the "bar_*" keys) and who may read or change it.
 * Ported unchanged from the PHP backend.
 */

export type StateUser = { id: number; username: string; name: string; role: string };

/** Per-request context for the ownership rules. */
export type Scope = {
    user: StateUser;
    /** Whether no other account shares the user's display name (legacy rows). */
    nameIsUnique: boolean;
};

const ALL = ["IT", "OWNER", "STOCK", "CASHIER", "JIBU", "WAITER", "AGENCY BANKING", "MTN EXPRESS SHOP", "AIRTEL MONEY SHOP"];
const SHOPS = ["IT", "OWNER", "STOCK", "CASHIER", "JIBU", "AGENCY BANKING", "MTN EXPRESS SHOP", "AIRTEL MONEY SHOP"];
export const SALES_ROLES = ["CASHIER", "JIBU", "MTN EXPRESS SHOP", "AIRTEL MONEY SHOP"];

const COLLECTION_KEYS = [
    "bar_cashier_inventories",
    "bar_jibu_startup_materials",
    "bar_business_capital_allocations",
    "bar_startup_capital_evaluations",
    "bar_agency_banks",
];

export function stateDefaults(): JsonMap {
    return {
        bar_products: [],
        bar_cashier_inventories: {},
        bar_jibu_startup_materials: {},
        bar_business_capital_allocations: {},
        bar_startup_capital_evaluations: {},
        bar_business_reports: [],
        bar_agency_banks: {},
        bar_sales: [],
        bar_purchase_orders: [],
        bar_business: { name: "MY BAR", location: "Kigali, Rwanda", phone: "", logo: "" },
        bar_stock_requests: [],
        bar_activity_log: [],
        bar_stock_profit_reports: [],
    };
}

const WRITE: Record<string, string[]> = {
    bar_products: ["IT", "OWNER", "STOCK"],
    bar_cashier_inventories: ["IT", "OWNER", "STOCK", "CASHIER", "JIBU", "AGENCY BANKING", "MTN EXPRESS SHOP", "AIRTEL MONEY SHOP"],
    bar_jibu_startup_materials: ["IT", "STOCK", "JIBU"],
    bar_business_capital_allocations: ["IT", "OWNER"],
    bar_startup_capital_evaluations: ["IT", "STOCK", "CASHIER", "JIBU", "AGENCY BANKING", "MTN EXPRESS SHOP", "AIRTEL MONEY SHOP"],
    bar_business_reports: SHOPS,
    bar_agency_banks: ["IT", "AGENCY BANKING"],
    bar_sales: ["IT", "OWNER", "CASHIER", "JIBU", "MTN EXPRESS SHOP", "AIRTEL MONEY SHOP"],
    bar_purchase_orders: ["IT", "OWNER", "CASHIER", "WAITER"],
    bar_business: ["IT", "OWNER"],
    bar_stock_requests: SHOPS,
    bar_activity_log: ALL,
    bar_stock_profit_reports: ["IT", "STOCK"],
};

const READ: Record<string, string[]> = {
    bar_products: ALL,
    bar_cashier_inventories: ALL,
    bar_jibu_startup_materials: ["IT", "STOCK", "JIBU"],
    bar_business_capital_allocations: SHOPS,
    bar_startup_capital_evaluations: SHOPS,
    bar_business_reports: SHOPS,
    bar_agency_banks: ["IT", "OWNER", "AGENCY BANKING"],
    bar_sales: ["IT", "OWNER", "CASHIER", "JIBU", "MTN EXPRESS SHOP", "AIRTEL MONEY SHOP"],
    bar_purchase_orders: ["IT", "OWNER", "CASHIER", "WAITER"],
    bar_business: ALL,
    bar_stock_requests: SHOPS,
    bar_activity_log: ALL,
    bar_stock_profit_reports: ["IT", "OWNER", "STOCK"],
};

const MANAGE_WHOLE: Record<string, string[]> = {
    bar_cashier_inventories: ["IT", "OWNER", "STOCK"],
    bar_jibu_startup_materials: ["IT", "STOCK"],
    bar_business_capital_allocations: ["IT", "OWNER"],
    bar_startup_capital_evaluations: ["IT", "OWNER", "STOCK"],
    bar_business_reports: ["IT", "OWNER"],
    bar_agency_banks: ["IT", "OWNER"],
    bar_sales: ["IT", "OWNER"],
    bar_purchase_orders: ["IT", "OWNER", "CASHIER"],
    bar_stock_requests: ["IT", "OWNER", "STOCK"],
    bar_stock_profit_reports: ["IT", "OWNER", "STOCK"],
};

export const canWriteStateKey = (key: string, role: string) => (WRITE[key] ?? []).includes(role);
const canReadStateKey = (key: string, role: string) => (READ[key] ?? []).includes(role);
const canManageWholeStateKey = (key: string, role: string) => (MANAGE_WHOLE[key] ?? []).includes(role);

export function isOwnerRole(user: { role: string }): boolean {
    return user.role === "IT" || user.role === "OWNER";
}

export function roleCode(role: string): string {
    const code = role.trim().toUpperCase();
    const aliases: Record<string, string> = {
        "BUSINESS OWNER": "OWNER",
        "STOCK MANAGER": "STOCK",
        "IT SYSTEM MANAGER": "IT",
    };
    return aliases[code] ?? code;
}

/** Old rows only carry a display name; they match by name only when that name is unique. */
export async function nameIsUnique(name: string): Promise<boolean> {
    const result = await query<{ count: number }>("SELECT COUNT(*)::int AS count FROM users WHERE lower(name) = lower($1)", [name]);
    return result.rows[0].count === 1;
}

const LEGACY_FIELDS: Record<string, string> = {
    cashierUsername: "cashier",
    submittedByUsername: "submittedBy",
    requestedByUsername: "requestedBy",
    waiterUsername: "waiter",
};

function rowBelongsToUser(row: unknown, scope: Scope, field: string | null): boolean {
    if (field !== null && isSet(row, field)) {
        return toStr(get(row, field)) === scope.user.username;
    }
    if (!scope.nameIsUnique) return false;
    const legacyField = (field && LEGACY_FIELDS[field]) || "by";
    return isSet(row, legacyField) && toStr(get(row, legacyField)) === scope.user.name;
}

function activityBelongsToUser(row: unknown, scope: Scope): boolean {
    if (isSet(row, "username")) {
        return toStr(get(row, "username")) === scope.user.username;
    }
    return scope.nameIsUnique &&
        toStr(get(row, "by") ?? "") === scope.user.name &&
        toStr(get(row, "role") ?? "") === scope.user.role;
}

const SCOPE_FIELDS: Record<string, string> = {
    bar_sales: "cashierUsername",
    bar_business_reports: "submittedByUsername",
    bar_stock_requests: "requestedByUsername",
    bar_purchase_orders: "waiterUsername",
};

export async function filterStateForUser(state: JsonMap, scope: Scope): Promise<JsonMap> {
    const { user } = scope;
    const role = user.role;
    for (const key of Object.keys(state)) {
        if (!canReadStateKey(key, role)) {
            delete state[key];
            continue;
        }
        if (COLLECTION_KEYS.includes(key)) {
            let collection = toMap(state[key]);
            if (key === "bar_cashier_inventories" && role === "WAITER") {
                const cashiers = await query<{ username: string; role: string }>(
                    "SELECT username, role FROM users WHERE is_active"
                );
                const cashierUsernames = new Set(
                    cashiers.rows.filter(row => roleCode(row.role) === "CASHIER").map(row => row.username)
                );
                const visible: JsonMap = {};
                for (const [cashier, inventory] of Object.entries(collection)) {
                    if (!cashierUsernames.has(cashier)) continue;
                    visible[cashier] = vals(inventory)
                        .filter(product => isArr(product) && toFloat(get(product, "quantity") ?? 0) > 0)
                        .map(product => pick(product as JsonMap, ["id", "name", "price", "quantity"]));
                }
                state[key] = visible;
                continue;
            }
            if (!isOwnerRole(user) && !canManageWholeStateKey(key, role)) {
                collection = isSet(collection, user.username) ? { [user.username]: collection[user.username] } : {};
            }
            state[key] = collection;
            continue;
        }
        if (isOwnerRole(user) || canManageWholeStateKey(key, role)) {
            continue;
        }

        if (SCOPE_FIELDS[key] && (key !== "bar_purchase_orders" || role === "WAITER")) {
            state[key] = vals(state[key]).filter(row => isArr(row) && rowBelongsToUser(row, scope, SCOPE_FIELDS[key]));
        } else if (key === "bar_activity_log" && role !== "STOCK") {
            state[key] = vals(state[key]).filter(row => isArr(row) && activityBelongsToUser(row, scope));
        }
    }
    return state;
}

export async function mergeScopedState(key: string, existing: unknown, submitted: unknown, scope: Scope, db: PoolClient): Promise<unknown> {
    const { user } = scope;
    if (key === "bar_business_capital_allocations" && isArr(submitted)) {
        let allocations = toMap(submitted);
        if (!isOwnerRole(user)) allocations = {};
        delete allocations[user.username];
        const eligibleRoles = ["CASHIER", "STOCK", "JIBU", "AGENCY BANKING", "MTN EXPRESS SHOP", "AIRTEL MONEY SHOP"];
        for (const username of Object.keys(allocations)) {
            const found = await db.query<{ role: string }>(
                "SELECT role FROM users WHERE lower(username) = lower($1) AND is_active",
                [username]
            );
            const role = found.rows[0]?.role;
            if (typeof role !== "string" || !eligibleRoles.includes(role)) {
                delete allocations[username];
            }
        }
        submitted = allocations;
    }
    if (isOwnerRole(user) || canManageWholeStateKey(key, user.role)) {
        return submitted;
    }
    // Everyone else may only change their own rows, so a value that is not a
    // list or map (null, a string...) must never replace everyone's data.
    if (!isArr(submitted)) throw new ApiError("Application data is not valid.", 422);
    if (!isArr(existing)) existing = structuredClone(stateDefaults()[key] ?? {});

    if (COLLECTION_KEYS.includes(key)) {
        const merged = toMap(existing);
        if (hasKey(submitted, user.username)) {
            merged[user.username] = get(submitted, user.username);
        } else {
            delete merged[user.username];
        }
        return merged;
    }

    const field = SCOPE_FIELDS[key] ?? null;
    if (field !== null || key === "bar_activity_log") {
        const mine = (row: unknown) => isArr(row) &&
            (field !== null ? rowBelongsToUser(row, scope, field) : activityBelongsToUser(row, scope));
        return [...vals(existing).filter(row => !mine(row)), ...vals(submitted).filter(mine)];
    }

    return submitted;
}

export function canWriteProducts(oldValue: unknown, newValue: unknown, user: StateUser): boolean {
    if (["IT", "OWNER", "STOCK"].includes(user.role)) return true;
    if (!["CASHIER", "JIBU"].includes(user.role) || !isArr(oldValue) || !isArr(newValue)) return false;

    const existing = new Map<string, unknown>();
    for (const product of vals(oldValue)) {
        if (!isArr(product) || !isSet(product, "id")) return false;
        existing.set(toStr(get(product, "id")), product);
    }

    const seen = new Set<string>();
    for (const product of vals(newValue)) {
        if (!isArr(product) || !isSet(product, "id")) return false;
        const id = toStr(get(product, "id"));
        if (seen.has(id)) return false;
        seen.add(id);

        if (existing.has(id)) {
            if (normalizedJson(existing.get(id)) !== normalizedJson(product)) return false;
            existing.delete(id);
            continue;
        }
        if ((get(product, "createdBy") ?? "") !== user.username ||
            toFloat(get(product, "price") ?? -1) !== 0 ||
            toInt(get(product, "quantity") ?? -1) !== 0 ||
            !isEmpty(get(product, "priceSet"))) {
            return false;
        }
    }
    return existing.size === 0;
}

export function canWriteInventories(oldValue: unknown, newValue: unknown, user: StateUser): boolean {
    if (["IT", "OWNER", "STOCK"].includes(user.role)) return true;
    if (!SALES_ROLES.includes(user.role) || !isArr(oldValue) || !isArr(newValue)) return false;

    const username = user.username;
    const keys = new Set([...Object.keys(oldValue), ...Object.keys(newValue)]);
    for (const key of keys) {
        if (key !== username && normalizedJson(get(oldValue, key) ?? null) !== normalizedJson(get(newValue, key) ?? null)) {
            return false;
        }
    }

    const oldItems = get(oldValue, username) ?? [];
    const newItems = get(newValue, username) ?? [];
    if (!isArr(oldItems) || !isArr(newItems)) return false;

    const isOwnShop = ["MTN EXPRESS SHOP", "AIRTEL MONEY SHOP"].includes(user.role);
    const source = user.role.replace(/ /g, "_") + "_OWN";
    const ownedBy = (item: unknown) => (get(item, "ownerUsername") ?? "") === username && (get(item, "source") ?? "") === source;

    const existing = new Map<string, JsonMap>();
    for (const item of vals(oldItems)) {
        if (!isArr(item) || !isSet(item, "id")) return false;
        existing.set(toStr(get(item, "id")), item as JsonMap);
    }

    const seen = new Set<string>();
    for (const value of vals(newItems)) {
        if (!isArr(value) || !isSet(value, "id")) return false;
        const item = value as JsonMap;
        const id = toStr(item.id);
        if (seen.has(id)) return false;
        seen.add(id);

        const previous = existing.get(id);
        if (!previous) {
            const isDraft = ["CASHIER", "JIBU"].includes(user.role) &&
                (item.createdBy ?? "") === username &&
                toFloat(item.price ?? -1) === 0 &&
                toInt(item.quantity ?? -1) === 0 &&
                isEmpty(item.priceSet);
            const isNewOwnProduct = isOwnShop && ownedBy(item) &&
                toFloat(item.price ?? 0) > 0 &&
                toInt(item.quantity ?? -1) >= 0 &&
                !isEmpty(item.priceSet);
            if (!isDraft && !isNewOwnProduct) return false;
            continue;
        }

        existing.delete(id);
        if (isOwnShop && ownedBy(previous)) {
            if (!ownedBy(item) || toFloat(item.price ?? 0) <= 0 || toInt(item.quantity ?? -1) < 0 || isEmpty(item.priceSet)) {
                return false;
            }
        } else if (toInt(item.quantity ?? -1) > toInt(previous.quantity ?? 0)) {
            return false;
        } else {
            if (normalizedJson(omit(previous, "quantity")) !== normalizedJson(omit(item, "quantity"))) return false;
            if ((previous.quantity ?? null) === null || (item.quantity ?? null) === null) return false;
        }
    }

    for (const item of existing.values()) {
        if (!isOwnShop || !ownedBy(item)) return false;
    }
    return true;
}

/**
 * Rules for users who may only touch their own rows: they cannot approve
 * their own stock requests, edit past sales, or record a sale without the
 * matching stock leaving their inventory and the payment being real.
 */
export async function validateScopedWrites(
    db: PoolClient,
    oldValues: JsonMap,
    newValues: JsonMap,
    scope: Scope
): Promise<void> {
    const { user } = scope;
    if (isOwnerRole(user)) return;
    const role = user.role;
    const username = user.username;

    if (hasKey(newValues, "bar_stock_requests") && !canManageWholeStateKey("bar_stock_requests", role)) {
        const mine = (rows: unknown) => rowsById(vals(rows).filter(row => isArr(row) && rowBelongsToUser(row, scope, "requestedByUsername")));
        const before = mine(oldValues.bar_stock_requests);
        const after = mine(newValues.bar_stock_requests);
        for (const [id, row] of after) {
            const previous = before.get(id);
            if (previous) {
                if (normalizedJson(previous) !== normalizedJson(row)) {
                    throw new ApiError("Submitted stock requests cannot be changed.", 403);
                }
                continue;
            }
            if ((row.status ?? "") !== "PENDING" || !isEmpty(row.approvedBy) || !isEmpty(row.approvedByUsername) ||
                (row.requestedByUsername ?? "") !== username) {
                throw new ApiError("New stock requests must be submitted as pending.", 403);
            }
        }
        for (const [id, row] of before) {
            if (!after.has(id) && (row.status ?? "") !== "PENDING") {
                throw new ApiError("Reviewed stock requests cannot be deleted.", 403);
            }
        }
    }

    if (!hasKey(newValues, "bar_sales") || !SALES_ROLES.includes(role)) return;

    const mineSales = (rows: unknown) => rowsById(vals(rows).filter(row => isArr(row) && rowBelongsToUser(row, scope, "cashierUsername")));
    const beforeSales = mineSales(oldValues.bar_sales);
    const afterSales = mineSales(newValues.bar_sales);
    for (const [id, row] of beforeSales) {
        const after = afterSales.get(id);
        if (!after || normalizedJson(after) !== normalizedJson(row)) {
            throw new ApiError("Recorded sales cannot be changed or deleted.", 403);
        }
    }

    const newSales = [...afterSales].filter(([id]) => !beforeSales.has(id));
    if (newSales.length === 0) return;

    const inventoryBefore = rowsById(vals(get(oldValues.bar_cashier_inventories, username) ?? []));
    const inventoryAfter = rowsById(vals(get(newValues.bar_cashier_inventories, username) ?? []));
    const sold = new Map<string, number>();

    for (const [saleId, sale] of newSales) {
        if (saleId.length > 64 || (sale.cashierUsername ?? "") !== username) {
            throw new ApiError("The sale record is not valid.", 422);
        }
        const items = sale.items ?? null;
        if (!isArr(items) || vals(items).length === 0 || vals(items).length > 200) {
            throw new ApiError("A sale must contain at least one product.", 422);
        }
        let computedTotal = 0;
        for (const item of vals(items)) {
            const productId = isArr(item) && isSet(item, "productId") && isScalar(get(item, "productId"))
                ? toStr(get(item, "productId")) : null;
            const quantity = isArr(item) ? numberValue(get(item, "quantity") ?? null) : null;
            const price = isArr(item) ? numberValue(get(item, "price") ?? null) : null;
            if (productId === null || quantity === null || price === null ||
                quantity < 1 || Math.floor(quantity) !== quantity || price < 0) {
                throw new ApiError("A sale item is not valid.", 422);
            }
            const stocked = inventoryBefore.get(productId);
            if (!stocked || Math.abs(toFloat(stocked.price ?? -1) - price) > 0.001) {
                throw new ApiError("A sale item does not match the price in your stock.", 422);
            }
            sold.set(productId, (sold.get(productId) ?? 0) + Math.trunc(quantity));
            computedTotal += price * quantity;
        }

        const total = numberValue(sale.total ?? null);
        const paid = numberValue(sale.paid ?? null);
        if (total === null || Math.abs(total - computedTotal) > 0.01 || paid === null) {
            throw new ApiError("The sale total does not match its items.", 422);
        }

        const method = toStr(sale.paymentMethod ?? "CASH");
        if (method === "CASH") {
            if (paid + 0.001 < total) throw new ApiError("Amount paid is not enough.", 422);
        } else if (method === "MOBILE_MONEY") {
            const reference = toStr(sale.paymentReference ?? "");
            const found = await db.query<{ id: number; status: string; created_by: number | null; amount: number; sale_id: string | null }>(
                "SELECT id, status, created_by, amount, sale_id FROM payments WHERE deposit_id = $1 FOR UPDATE",
                [reference]
            );
            const payment = found.rows[0];
            if (!payment || payment.status !== "COMPLETED" || Number(payment.created_by) !== user.id ||
                Number(payment.amount) !== Math.round(total) || Math.abs(paid - total) > 0.001 || payment.sale_id !== null) {
                throw new ApiError("The mobile-money payment for this sale is not confirmed.", 422);
            }
            await db.query("UPDATE payments SET sale_id = $1 WHERE id = $2", [saleId, payment.id]);
        } else {
            throw new ApiError("Unsupported payment method.", 422);
        }
    }

    for (const [productId, quantity] of sold) {
        const before = toInt(inventoryBefore.get(productId)?.quantity ?? 0);
        const after = toInt(inventoryAfter.get(productId)?.quantity ?? 0);
        if (after > before - quantity) {
            throw new ApiError("Sold products must be deducted from your stock.", 422);
        }
    }
}
