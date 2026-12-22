import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// Same policy the PHP app sent. 'unsafe-inline' is still required by the inline
// onclick handlers in the page markup (and by Next.js' inline bootstrap scripts).
const pageCsp = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "frame-src 'self' blob: data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
].join("; ");

const common = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "same-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]),
];

const nextConfig: NextConfig = {
    poweredByHeader: false,
    serverExternalPackages: ["pg"],
    async headers() {
        return [
            {
                source: "/:path((?!api$|api/).*)",
                headers: [...common, { key: "Content-Security-Policy", value: pageCsp }],
            },
            {
                source: "/api/:path*",
                headers: [...common, { key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'" }],
            },
            {
                source: "/api",
                headers: [...common, { key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'" }],
            },
        ];
    },
};

export default nextConfig;
