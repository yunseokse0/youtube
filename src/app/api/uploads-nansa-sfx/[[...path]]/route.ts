import { readFile } from "fs/promises";
import path from "path";
import { getSigUploadPublicRoots } from "@/lib/sig-upload-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function audioMimeFromFileName(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".ogg")) return "audio/ogg";
  if (lower.endsWith(".m4a")) return "audio/mp4";
  return "application/octet-stream";
}

function isSafeSegment(seg: string): boolean {
  return /^[a-zA-Z0-9._-]+$/.test(seg) && !seg.includes("..");
}

export async function GET(
  _request: Request,
  context: { params: { path?: string[] } }
): Promise<Response> {
  const segments = context.params.path ?? [];
  if (segments.length !== 2) {
    return new Response("Bad path", { status: 400 });
  }
  const [rawUid, rawFile] = segments;
  if (!rawUid || !rawFile || !isSafeSegment(rawUid) || !isSafeSegment(rawFile)) {
    return new Response("Bad path", { status: 400 });
  }

  const roots = getSigUploadPublicRoots();
  for (const root of roots) {
    const fullPath = path.join(root, "uploads", "nansa-sfx", rawUid, rawFile);
    try {
      const buf = await readFile(fullPath);
      return new Response(buf as unknown as BodyInit, {
        status: 200,
        headers: {
          "Content-Type": audioMimeFromFileName(rawFile),
          "Accept-Ranges": "bytes",
          "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=120",
        },
      });
    } catch {
      /* try next root */
    }
  }

  return new Response("Not found", { status: 404 });
}
