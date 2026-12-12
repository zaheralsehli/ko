import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

export function uploadDir() {
  const dir = process.env.KO_UPLOAD_DIR;
  if (!dir) throw new Error("KO_UPLOAD_DIR is not configured");
  return dir;
}

/** Detects the real image type from the first bytes; the browser's claim is not trusted. */
export function sniffImage(bytes: Uint8Array): { mime: "image/jpeg" | "image/png" | "image/webp"; ext: string } | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return { mime: "image/webp", ext: "webp" };
  return null;
}

function safeName(name: string) {
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(name)) throw new Error("bad file name");
  return path.join(uploadDir(), name.slice(0, 2), name);
}

export async function saveImage(bytes: Uint8Array, ext: string) {
  const name = `${randomUUID()}.${ext}`;
  const file = safeName(name);
  await mkdir(path.dirname(file), { recursive: true, mode: 0o750 });
  await writeFile(file, bytes, { mode: 0o640, flag: "wx" });
  return name;
}

export async function readImage(name: string) {
  return readFile(safeName(name));
}

export async function removeImage(name: string) {
  await rm(safeName(name), { force: true });
}
