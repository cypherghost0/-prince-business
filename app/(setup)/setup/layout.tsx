import type { Metadata } from "next";
import "./setup.css";

export const metadata: Metadata = {
    title: "Set up Le Prince Business Group",
};

export default function SetupLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en">
            <body className="setup-body">{children}</body>
        </html>
    );
}
