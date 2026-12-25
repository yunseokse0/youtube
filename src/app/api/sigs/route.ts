import { NextRequest, NextResponse } from "next/server";
import { fetchExternalSigs } from "@/lib/sigClient";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const refresh = req.nextUrl.searchParams.get("refresh") === "true";
  const result = await fetchExternalSigs({ refresh });
  return NextResponse.json(result);
}
