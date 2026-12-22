import "server-only";

/*
 * Helpers that reproduce how the PHP backend treated decoded JSON values,
 * so the permission and validation rules behave exactly as before.
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonMap = Record<string, unknown>;

/** PHP is_array() on decoded JSON: arrays and objects. */
export function isArr(value: unknown): value is JsonMap | unknown[] {
    return value !== null && typeof value === "object";
}

export function isScalar(value: unknown): boolean {
    return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

/** The values of an array or object, in order (PHP foreach). */
export function vals(value: unknown): unknown[] {
    if (Array.isArray(value)) return value;
    return isArr(value) ? Object.values(value) : [];
}

/** An array or object as a key => value map (PHP arrays are maps). */
export function toMap(value: unknown): JsonMap {
    if (Array.isArray(value)) return Object.fromEntries(value.map((item, index) => [String(index), item]));
    return isArr(value) ? { ...(value as JsonMap) } : {};
}

export function hasKey(value: unknown, key: string): boolean {
    return isArr(value) && Object.prototype.hasOwnProperty.call(value, key);
}

/** PHP isset($value[$key]). */
export function isSet(value: unknown, key: string): boolean {
    return isArr(value) && (value as JsonMap)[key] !== undefined && (value as JsonMap)[key] !== null;
}

export function get(value: unknown, key: string): unknown {
    return isArr(value) ? (value as JsonMap)[key] : undefined;
}

/** PHP (float) cast. */
export function toFloat(value: unknown): number {
    if (typeof value === "number") return Number.isFinite(value) ? value : 0;
    if (typeof value === "boolean") return value ? 1 : 0;
    if (typeof value === "string") {
        const match = value.trim().match(/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/);
        return match ? parseFloat(match[0]) : 0;
    }
    if (isArr(value)) return vals(value).length > 0 ? 1 : 0;
    return 0;
}

/** PHP (int) cast. */
export function toInt(value: unknown): number {
    const number = Math.trunc(toFloat(value));
    return Number.isFinite(number) ? number : 0;
}

/** PHP (string) cast for scalars. */
export function toStr(value: unknown): string {
    if (value === null || value === undefined) return "";
    if (typeof value === "boolean") return value ? "1" : "";
    return String(value);
}

/** PHP empty(). */
export function isEmpty(value: unknown): boolean {
    if (value === undefined || value === null || value === false || value === 0 || value === "" || value === "0") {
        return true;
    }
    return isArr(value) && vals(value).length === 0;
}

/** PHP is_numeric() + (float), or null. */
export function numberValue(value: unknown): number | null {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value === "string" && /^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/.test(value)) {
        return parseFloat(value);
    }
    return null;
}

/**
 * Canonical JSON for equality checks: object keys sorted, and an empty object
 * equal to an empty list (PHP decoded both to the same empty array).
 */
export function normalizedJson(value: unknown): string {
    if (Array.isArray(value)) {
        return "[" + value.map(normalizedJson).join(",") + "]";
    }
    if (isArr(value)) {
        const map = value as JsonMap;
        const keys = Object.keys(map).filter(key => map[key] !== undefined);
        if (keys.length === 0) return "[]";
        if (keys.every((key, index) => key === String(index))) {
            return "[" + keys.map(key => normalizedJson(map[key])).join(",") + "]";
        }
        return "{" + keys.sort().map(key => JSON.stringify(key) + ":" + normalizedJson(map[key])).join(",") + "}";
    }
    return value === undefined ? "null" : JSON.stringify(value);
}

/** Rows keyed by their scalar "id" (later duplicates win, as in PHP). */
export function rowsById(rows: unknown[]): Map<string, JsonMap> {
    const result = new Map<string, JsonMap>();
    for (const row of rows) {
        if (isArr(row) && isSet(row, "id") && isScalar(get(row, "id"))) {
            result.set(toStr(get(row, "id")), row as JsonMap);
        }
    }
    return result;
}

export function pick(value: JsonMap, keys: string[]): JsonMap {
    const result: JsonMap = {};
    for (const key of keys) {
        if (Object.prototype.hasOwnProperty.call(value, key)) result[key] = value[key];
    }
    return result;
}

export function omit(value: JsonMap, key: string): JsonMap {
    const copy = { ...value };
    delete copy[key];
    return copy;
}
