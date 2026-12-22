import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assetVersion } from "./asset-version";

/*
 * The application screen. The markup is the original page body (body.html),
 * and public/script.js drives it exactly as before, so the design and
 * behaviour are unchanged. Screens can be moved into React components one at
 * a time from here.
 */
export const dynamic = "force-static";

function pageHtml(): string {
    const markup = readFileSync(join(process.cwd(), "app", "(app)", "body.html"), "utf8");
    // Plain script tags in the server-rendered HTML run once, in order, after the
    // markup is parsed — the same as at the end of the old index.php.
    const scripts = ["backend.js", "script.js"]
        .map(file => `<script src="/${file}?v=${assetVersion(file)}"></script>`)
        .join("\n");
    return markup + "\n" + scripts;
}

export default function HomePage() {
    return <div id="app-root" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: pageHtml() }} />;
}
