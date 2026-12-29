import path from "node:path";

/**
 * Validate uploaded file buffer using magic bytes (file signatures), not just extension/MIME.
 * Blocks spoofed executables, scripts, and disguised payloads.
 */
export function validateFileMagicBytes(buffer, mimetype = "", originalname = "") {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { valid: false, reason: "Empty or invalid file buffer." };
  }

  const ext = path.extname(originalname).toLowerCase();

  // Check executable / script signatures immediately
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) {
    return { valid: false, reason: "Executable binaries (PE/MZ) are not permitted." };
  }
  if (buffer.length >= 4 && buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) {
    return { valid: false, reason: "ELF executable binaries are not permitted." };
  }

  const head = buffer.subarray(0, 12);

  const isPdf = head.subarray(0, 4).toString("ascii") === "%PDF";
  const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const isPng =
    head[0] === 0x89 &&
    head[1] === 0x50 &&
    head[2] === 0x4e &&
    head[3] === 0x47 &&
    head[4] === 0x0d &&
    head[5] === 0x0a &&
    head[6] === 0x1a &&
    head[7] === 0x0a;
  const isWebp =
    head.subarray(0, 4).toString("ascii") === "RIFF" &&
    head.subarray(8, 12).toString("ascii") === "WEBP";
  const isZipDocx = head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05);
  const isOldDoc = head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0;

  if (ext === ".pdf" || mimetype === "application/pdf") {
    return isPdf
      ? { valid: true, detectedType: "PDF" }
      : { valid: false, reason: "File signature does not match a valid PDF (%PDF header missing)." };
  }
  if (ext === ".jpg" || ext === ".jpeg" || mimetype === "image/jpeg") {
    return isJpeg
      ? { valid: true, detectedType: "JPEG" }
      : { valid: false, reason: "File signature does not match a valid JPEG image." };
  }
  if (ext === ".png" || mimetype === "image/png") {
    return isPng
      ? { valid: true, detectedType: "PNG" }
      : { valid: false, reason: "File signature does not match a valid PNG image." };
  }
  if (ext === ".webp" || mimetype === "image/webp") {
    return isWebp
      ? { valid: true, detectedType: "WEBP" }
      : { valid: false, reason: "File signature does not match a valid WebP image." };
  }
  if (
    ext === ".docx" ||
    mimetype === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return isZipDocx
      ? { valid: true, detectedType: "DOCX" }
      : { valid: false, reason: "File signature does not match a valid DOCX archive." };
  }
  if (ext === ".doc" || mimetype === "application/msword") {
    return isOldDoc
      ? { valid: true, detectedType: "DOC" }
      : { valid: false, reason: "File signature does not match a valid DOC file." };
  }
  if (ext === ".txt" || mimetype === "text/plain") {
    // Reject obvious binary data containing null bytes
    const sample = buffer.subarray(0, Math.min(buffer.length, 512));
    if (sample.includes(0x00)) {
      return { valid: false, reason: "Binary content is not allowed inside a .txt file." };
    }
    return { valid: true, detectedType: "TEXT" };
  }

  return { valid: false, reason: `Unsupported file type "${ext || mimetype}". Allowed: PDF, DOCX, DOC, PNG, JPG, WebP, TXT.` };
}

/**
 * Sanitize uploaded filename against path traversal and control characters
 */
export function sanitizeFilename(name = "document") {
  const base = path.basename(String(name));
  return base.replace(/[\r\n\0<>:"/\\|?*]+/g, "_").slice(0, 140) || "document";
}

export default { validateFileMagicBytes, sanitizeFilename };
