import "server-only";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Short content hash used to bust browser caches when a public file changes. */
export function assetVersion(file: string): string {
    const contents = readFileSync(join(process.cwd(), "public", file));
    return createHash("sha256").update(contents).digest("hex").slice(0, 12);
}
