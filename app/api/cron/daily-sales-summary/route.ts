import { NextRequest } from "next/server";
import { handleApiRequest } from "@/lib/server/api";

// Daily sales summary email, for schedulers (vercel.json crons) that call a plain path.
// Same as /api?action=cron/daily-sales-summary; needs "Authorization: Bearer <CRON_SECRET>".
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function forward(request: NextRequest) {
    const url = request.nextUrl.clone();
    url.searchParams.set("action", "cron/daily-sales-summary");
    return handleApiRequest(new NextRequest(url, request));
}

export const GET = forward;
export const POST = forward;
