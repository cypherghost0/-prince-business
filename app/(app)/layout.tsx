import type { Metadata, Viewport } from "next";
import { assetVersion } from "./asset-version";

export const metadata: Metadata = {
    title: "LE PRINCE BUSINESS GROUP LTD",
};

export const viewport: Viewport = {
    width: "device-width",
    initialScale: 1,
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en">
            <head>
                {/* The original stylesheet, served unchanged so the design stays identical. */}
                <link rel="stylesheet" href={`/bar.css?v=${assetVersion("bar.css")}`} />
            </head>
            {/* script.js toggles classes on <body> (for example while printing). */}
            <body suppressHydrationWarning>{children}</body>
        </html>
    );
}
