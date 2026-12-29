import pdfParse from "pdf-parse";
import mammoth from "mammoth";

/**
 * Extract page-level textual representation from in-memory file buffers without touching disk.
 * Explicitly records whether page boundaries are verified (PDF) or estimated (DOCX/plain text).
 *
 * @param {Buffer} buffer - RAM file buffer
 * @param {string} mimetype - MIME type of file
 * @param {string} originalname - Original file name
 * @returns {Promise<{
 *   text: string,
 *   pageCount: number,
 *   isImage: boolean,
 *   pageBoundariesVerified: boolean,
 *   extractionMethod: string,
 *   pages: Array<{ pageNumber: number, text: string, charCount: number, method: string }>,
 *   imageBuffer?: Buffer,
 *   mimeType?: string
 * }>}
 */
export async function extractDocumentContent(buffer, mimetype, originalname = "") {
  const ext = originalname.toLowerCase().split(".").pop();

  // 1. PDF Processing with real per-page extraction via pagerender hook
  if (mimetype === "application/pdf" || ext === "pdf") {
    try {
      const pages = [];
      let currentPage = 0;

      const options = {
        pagerender: async (pageData) => {
          currentPage += 1;
          const textContent = await pageData.getTextContent({
            normalizeWhitespace: false,
            disableCombineTextItems: false,
          });
          let lastY = null;
          let pageText = "";
          for (const item of textContent.items) {
            if (lastY === item.transform[5] || lastY === null) {
              pageText += item.str;
            } else {
              pageText += `\n${item.str}`;
            }
            lastY = item.transform[5];
          }
          const cleaned = pageText.trim();
          pages.push({
            pageNumber: currentPage,
            text: cleaned,
            charCount: cleaned.length,
            method: "pdf_text",
          });
          return cleaned;
        },
      };

      const data = await pdfParse(buffer, options);
      const text = (data.text || pages.map((p) => p.text).join("\n\n")).trim();
      const pageCount = data.numpages || pages.length || 1;

      if (pages.length === 0 && text.length > 0) {
        pages.push({
          pageNumber: 1,
          text,
          charCount: text.length,
          method: "pdf_text",
        });
      }

      return {
        text,
        pageCount,
        isImage: false,
        pageBoundariesVerified: pages.length > 0 && pages.some((p) => p.charCount > 0),
        extractionMethod: "pdf_page_level",
        pages,
      };
    } catch (err) {
      console.warn("⚠️ [OCR] pdf-parse error, falling back to plain scan:", err.message);
      const fallbackText = buffer.toString("utf-8").replace(/[^\x20-\x7E\n\r]/g, " ").trim();
      return {
        text: fallbackText,
        pageCount: 1,
        isImage: false,
        pageBoundariesVerified: false,
        extractionMethod: "pdf_fallback_raw",
        pages: fallbackText
          ? [{ pageNumber: 1, text: fallbackText, charCount: fallbackText.length, method: "pdf_fallback_raw" }]
          : [],
      };
    }
  }

  // 2. DOCX Processing (word-count page estimation — explicitly marked unverified)
  if (
    mimetype === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    ext === "docx"
  ) {
    try {
      const result = await mammoth.extractRawText({ buffer });
      const text = result.value ? result.value.trim() : "";
      const words = text ? text.split(/\s+/) : [];
      const wordsPerPage = 450;
      const pages = [];

      for (let i = 0; i < words.length; i += wordsPerPage) {
        const chunk = words.slice(i, i + wordsPerPage).join(" ");
        pages.push({
          pageNumber: Math.floor(i / wordsPerPage) + 1,
          text: chunk,
          charCount: chunk.length,
          method: "docx_estimate",
        });
      }

      return {
        text,
        pageCount: Math.max(1, pages.length),
        isImage: false,
        pageBoundariesVerified: false,
        extractionMethod: "docx_estimated_pages",
        pages,
      };
    } catch (err) {
      console.warn("⚠️ [OCR] mammoth docx extraction error:", err.message);
    }
  }

  // 3. Image Processing (PNG, JPEG, WebP)
  if (mimetype.startsWith("image/") || ["png", "jpg", "jpeg", "webp"].includes(ext)) {
    return {
      text: "",
      pageCount: 1,
      isImage: true,
      pageBoundariesVerified: true,
      extractionMethod: "image_multimodal",
      pages: [],
      imageBuffer: buffer,
      mimeType: mimetype || `image/${ext === "jpg" ? "jpeg" : ext}`,
    };
  }

  // 4. Plain text fallback (explicitly estimated pages)
  const text = buffer.toString("utf-8").trim();
  const charsPerPage = 2500;
  const pages = [];
  for (let i = 0; i < text.length; i += charsPerPage) {
    const chunk = text.slice(i, i + charsPerPage);
    pages.push({
      pageNumber: Math.floor(i / charsPerPage) + 1,
      text: chunk,
      charCount: chunk.length,
      method: "plain_text",
    });
  }

  return {
    text,
    pageCount: Math.max(1, pages.length),
    isImage: false,
    pageBoundariesVerified: false,
    extractionMethod: "plain_text_estimated_pages",
    pages,
  };
}

export default { extractDocumentContent };
