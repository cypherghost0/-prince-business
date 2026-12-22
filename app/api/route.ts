import type { NextRequest } from "next/server";
import { handleApiRequest } from "@/lib/server/api";

// JSON API used by public/backend.js: /api?action=<name>
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: NextRequest) => handleApiRequest(request);
export const POST = (request: NextRequest) => handleApiRequest(request);
export const PUT = (request: NextRequest) => handleApiRequest(request);
export const DELETE = (request: NextRequest) => handleApiRequest(request);
