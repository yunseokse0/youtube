import { randomUUID } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { resolveWriteUserId, writeUserIdErrorResponse } from "@/app/api/_shared/user-id";
import { getSigUploadPublicRoots } from "@/lib/sig-upload-storage";

export const runtime = "nodejs";
export const revalidate = 0;

const MAX_BYTES = 3 * 1024 * 1024; // 3MB

function safeSegment(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "");
}

function extFromAudioFile(file: File): string | null {
  const t = String(file.type || "").toLowerCase();
  const n = String(file.name || "").toLowerCase();
  if (t.includes("mpeg") || t.includes("mp3") || n.endsWith(".mp3")) return ".mp3";
  if (t.includes("wav") || n.endsWith(".wav")) return ".wav";
  if (t.includes("ogg") || n.endsWith(".ogg")) return ".ogg";
  if (t.includes("mp4") || t.includes("m4a") || t.includes("aac") || n.endsWith(".m4a")) return ".m4a";
  return null;
}

export async function POST(req: Request): Promise<Response> {
  const resolved = resolveWriteUserId(req);
  if (!resolved.ok) {
    return writeUserIdErrorResponse(resolved);
  }
  const safeUid = safeSegment(resolved.userId);
  if (!safeUid) {
    return Response.json({ error: "invalid_user_id" }, { status: 400 });
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return Response.json({ error: "잘못된 업로드 요청입니다." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return Response.json({ error: "오디오 파일이 없습니다." }, { status: 400 });
  }
  if (file.size <= 0) {
    return Response.json({ error: "빈 파일입니다." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return Response.json({ error: "효과음 파일은 최대 3MB까지 업로드할 수 있습니다." }, { status: 400 });
  }

  const ext = extFromAudioFile(file);
  if (!ext) {
    return Response.json(
      { error: "지원하지 않는 형식입니다. (mp3, wav, ogg, m4a만 가능)" },
      { status: 400 }
    );
  }

  const arrayBuf = await file.arrayBuffer();
  const data = Buffer.from(arrayBuf);
  const fileName = `sfx-${Date.now()}-${randomUUID().slice(0, 8)}${ext}`;
  const roots = getSigUploadPublicRoots();

  let wrote = false;
  let lastErr: unknown;
  for (const root of roots) {
    const dir = path.join(root, "uploads", "nansa-sfx", safeUid);
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, fileName), data as unknown as Parameters<typeof writeFile>[1]);
      wrote = true;
    } catch (e) {
      lastErr = e;
    }
  }

  if (!wrote) {
    const msg = lastErr instanceof Error ? lastErr.message : "디스크 저장 실패";
    return Response.json({ error: `효과음 저장 실패: ${msg}` }, { status: 500 });
  }

  const url = `/api/uploads-nansa-sfx/${safeUid}/${fileName}`;
  const displayName = String(file.name || fileName).slice(0, 80);
  return Response.json({ ok: true, url, name: displayName });
}
