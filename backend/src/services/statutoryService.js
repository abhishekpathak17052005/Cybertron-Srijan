import { GoogleGenerativeAI } from "@google/generative-ai";
import { extractCertificateNumberFromText } from "./qrScannerService.js";
import { prepareTextForExternalAI, sanitizeMetadataForExternalAI } from "./aiPrivacyLayer.js";

let genAI = null;

function getGenAI() {
  if (genAI) return genAI;
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && apiKey !== "your_google_gemini_api_key_here") {
    genAI = new GoogleGenerativeAI(apiKey);
  }
  return genAI;
}

function getModelName() {
  return process.env.GEMINI_MODEL || "gemini-3.1-flash-lite";
}

/**
 * Audit semantic authenticity, chronological coherence, party matching, and witness compliance
 *
 * @param {string} extractedDocumentText - Clean extracted contract text
 * @param {object} qrMetadata - Metadata extracted from Layer 2 (QR / statutory certificate)
 * @returns {Promise<{
 *   extractedCertificateNumber: string | null,
 *   chronologyCheck: {
 *     stampPurchaseDate: string | null,
 *     executionDate: string | null,
 *     commencementDate: string | null,
 *     isChronologicallySound: boolean,
 *     issue: string | null
 *   },
 *   partiesMatch: {
 *     stampPurchaser: string | null,
 *     agreementParties: string[],
 *     isMatch: boolean
 *   },
 *   executionHealth: {
 *     bothPartiesSigned: boolean,
 *     witnessCount: number,
 *     witnessDetailsComplete: boolean
 *   },
 *   anomaliesDetected: string[],
 *   semanticAuthenticityScore: number,
 *   details: string
 * }>}
 */
export async function auditSemanticAuthenticity(
  extractedDocumentText = "",
  qrMetadata = {},
  { redactPii = true } = {}
) {
  const client = getGenAI();
  const prepared = prepareTextForExternalAI(extractedDocumentText || "", { redactPii });
  const safeText = prepared.safeText;
  const safeQrMetadata = sanitizeMetadataForExternalAI(qrMetadata || {}, {
    redactPii,
    allowKeys: ["qrDetected", "verificationStatus", "registryDomain", "certificateNumber", "stampAmountPaid", "details"],
  });

  if (client && safeText.length > 50) {
    try {
      const model = client.getGenerativeModel({
        model: getModelName(),
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.1,
        },
      });

      const prompt = `You are an elite legal forensic auditor verifying contract authenticity under Indian Tenancy and Stamp Acts.
Analyze the extracted document text and statutory/QR metadata with rigorous precision:

STATUTORY METADATA (Layer 2):
${JSON.stringify(safeQrMetadata, null, 2)}

DOCUMENT TEXT (Preamble, Clauses, and Execution Footer):
${safeText.slice(0, 12000)}

ENFORCE THESE 4 MANDATORY INTEGRITY RULES:
1. THE CHRONOLOGY TEST: Stamp Purchase Date <= Execution Date <= Commencement Date.
   If the Stamp Purchase Date is AFTER the Agreement Execution Date, flag a CRITICAL_CHRONOLOGY_ANOMALY!
2. PARTY RECONCILIATION: Check if the e-Stamp certificate purchaser matches Party 1 (Lessor/Landlord) or Party 2 (Lessee/Tenant) in the preamble.
3. WITNESS & EXECUTION COMPLETENESS: Confirm execution recitals ("IN WITNESS WHEREOF..."), signatures of primary parties, and at least 2 witness signatures.
4. CERTIFICATE / STAMP IDENTIFIER: Find and extract the exact certificate number, e-Stamp ID, GRN, registration reference, or challan number present in the document.

Return a STRICT, VALID JSON object with this EXACT structure:
{
  "extractedCertificateNumber": "string certificate number found in document text, or null if completely absent",
  "chronologyCheck": {
    "stampPurchaseDate": "YYYY-MM-DD or null",
    "executionDate": "YYYY-MM-DD or null",
    "commencementDate": "YYYY-MM-DD or null",
    "isChronologicallySound": boolean,
    "issue": "string description of date issue, or null if sound"
  },
  "partiesMatch": {
    "stampPurchaser": "name or null",
    "agreementParties": ["party 1 name", "party 2 name"],
    "isMatch": boolean
  },
  "executionHealth": {
    "bothPartiesSigned": boolean,
    "witnessCount": number, // integer >= 0
    "witnessDetailsComplete": boolean
  },
  "anomaliesDetected": ["string list of issues found"],
  "semanticAuthenticityScore": 90, // integer 0 to 100
  "details": "concise 1-2 sentence forensic summary"
}`;

      const response = await model.generateContent(prompt);
      const text = response.response.text();
      const parsed = JSON.parse(text);

      const certFound =
        parsed.extractedCertificateNumber ||
        extractCertificateNumberFromText(extractedDocumentText);

      return {
        extractedCertificateNumber: certFound || null,
        chronologyCheck: parsed.chronologyCheck || {
          stampPurchaseDate: null,
          executionDate: null,
          commencementDate: null,
          isChronologicallySound: null,
          issue: "Chronology could not be established from extracted text.",
        },
        partiesMatch: parsed.partiesMatch || {
          stampPurchaser: null,
          agreementParties: [],
          isMatch: null,
        },
        executionHealth: parsed.executionHealth || {
          bothPartiesSigned: null,
          witnessCount: null,
          witnessDetailsComplete: null,
        },
        anomaliesDetected: Array.isArray(parsed.anomaliesDetected) ? parsed.anomaliesDetected : [],
        semanticAuthenticityScore:
          typeof parsed.semanticAuthenticityScore === "number" && Number.isFinite(parsed.semanticAuthenticityScore)
            ? Math.max(0, Math.min(100, parsed.semanticAuthenticityScore))
            : null,
        details:
          parsed.details ||
          "Semantic chronology and party review completed via Gemini forensic auditor.",
      };
    } catch (err) {
      console.warn("⚠️ [Statutory] Gemini audit notice, applying rule engine:", err.message);
    }
  }

  // High-fidelity rule-based legal parsing fallback
  return runRuleBasedSemanticAudit(extractedDocumentText, qrMetadata);
}

/**
 * Safely parse Indian and international date formats:
 * e.g. "28/02/2026", "15-Feb-2026", "05th day of February 2026", "2026-02-15"
 */
function parseIndianDate(dateStr) {
  if (!dateStr) return null;

  // DD/MM/YYYY or DD-MM-YYYY
  const parts = dateStr.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (parts) {
    const day = parseInt(parts[1], 10);
    const month = parseInt(parts[2], 10) - 1;
    let year = parseInt(parts[3], 10);
    if (year < 100) year += 2000;
    return new Date(year, month, day);
  }

  // Word dates like "05th day of February 2026" or "15-Feb-2026"
  const wordParts = dateStr.match(/(\d{1,2})(?:st|nd|rd|th)?(?:\s+(?:day\s+of\s+)?|\s*[-/]\s*)([A-Za-z]+)(?:,?\s+|\s*[-/]\s*)(\d{2,4})/i);
  if (wordParts) {
    const day = parseInt(wordParts[1], 10);
    const monthStr = wordParts[2].slice(0, 3).toLowerCase();
    const months = {
      jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
      jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
    };
    const month = months[monthStr] !== undefined ? months[monthStr] : 0;
    let year = parseInt(wordParts[3], 10);
    if (year < 100) year += 2000;
    return new Date(year, month, day);
  }

  const clean = dateStr.replace(/(?:st|nd|rd|th|\bday\s+of\b)/gi, " ").replace(/\s+/g, " ").trim();
  const d = new Date(clean);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Deterministic rule-based fallback for date chronology, party matching, and witness counting
 */
function runRuleBasedSemanticAudit(text = "", qrMetadata = {}) {
  const anomalies = [];
  let score = 85;

  // 1. Extract execution date
  const execMatch = text.match(
    /(?:executed|made|entered\s*into|dated|date\s*of\s*execution)(?:[\s\w,]*?)\b([0-9]{1,2}(?:st|nd|rd|th)?\s+(?:day\s+of\s+)?[A-Za-z]+,?\s+[0-9]{4}|[0-9]{1,2}[/-][0-9]{1,2}[/-][0-9]{2,4})/i
  );
  const executionDateStr = execMatch ? execMatch[1] : null;

  // 2. Extract commencement date
  const commMatch = text.match(
    /(?:commenc(?:ing|ement)|effective\s*date|term\s*starts?)\s*(?:from|on)?\s*([0-9]{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+,?\s+[0-9]{4}|[0-9]{1,2}[/-][0-9]{1,2}[/-][0-9]{2,4})/i
  );
  const commencementDateStr = commMatch ? commMatch[1] : null;

  // 3. Extract stamp date from text or metadata
  const stampMatch = text.match(
    /(?:stamp\s*duty\s*paid\s*on|cert(?:ificate)?\s*date|issued\s*on)\s*[:]?\s*([0-9]{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+,?\s+[0-9]{4}|[0-9]{1,2}[/-][0-9]{1,2}[/-][0-9]{2,4})/i
  );
  const stampDateStr = stampMatch ? stampMatch[1] : null;

  let isChronologicallySound = null;
  let chronologyIssue = null;

  if (stampDateStr && executionDateStr) {
    const sDate = parseIndianDate(stampDateStr);
    const eDate = parseIndianDate(executionDateStr);
    if (sDate && eDate) {
      if (sDate.getTime() > eDate.getTime()) {
        isChronologicallySound = false;
        chronologyIssue = `CRITICAL_CHRONOLOGY_ANOMALY: Stamp purchase date (${stampDateStr}) post-dates execution date (${executionDateStr}).`;
        anomalies.push(chronologyIssue);
        score -= 35;
      } else {
        isChronologicallySound = true;
      }
    }
  } else {
    chronologyIssue = "Insufficient date evidence to verify stamp-to-execution chronology.";
  }

  // 4. Witness count check (never fabricate witness counts!)
  const witnessMatches = text.match(/\bwitness\s*(?:#|no\.?)?\s*[1-9]\b/gi) || [];
  let witnessCount = null;
  if (witnessMatches.length > 0) {
    witnessCount = new Set(witnessMatches.map((w) => w.toLowerCase().replace(/\s+/g, ""))).size;
  } else if (/in\s*witness\s*whereof|witness(?:es)?\s*[:\n]/i.test(text)) {
    witnessCount = 0; // Recital found but individual numbered witnesses not confirmed
  }

  const hasParty1 = /\b(LESSOR|LANDLORD|LICENSOR)\b/i.test(text);
  const hasParty2 = /\b(LESSEE|TENANT|LICENSEE)\b/i.test(text);
  const bothPartiesSigned = hasParty1 && hasParty2 ? true : hasParty1 || hasParty2 ? false : null;

  if (witnessCount !== null && witnessCount < 2) {
    anomalies.push("Fewer than 2 individually identifiable witness signatures detected.");
    score -= 15;
  }

  const extractedCert = extractCertificateNumberFromText(text);

  return {
    extractedCertificateNumber: extractedCert || qrMetadata.certificateNumber || null,
    chronologyCheck: {
      stampPurchaseDate: stampDateStr,
      executionDate: executionDateStr,
      commencementDate: commencementDateStr,
      isChronologicallySound,
      issue: chronologyIssue,
    },
    partiesMatch: {
      stampPurchaser: null,
      agreementParties: [],
      isMatch: null,
    },
    executionHealth: {
      bothPartiesSigned,
      witnessCount,
      witnessDetailsComplete: witnessCount !== null ? witnessCount >= 2 : null,
    },
    anomaliesDetected: anomalies,
    semanticAuthenticityScore: Math.max(0, Math.min(100, score)),
    details:
      isChronologicallySound === false
        ? "Chronological anomaly identified between stamp issuance and document execution."
        : isChronologicallySound === true
        ? "Stamp date precedes or matches execution date in extracted text."
        : "Insufficient date/execution evidence to independently verify chronology.",
  };
}

export default { auditSemanticAuthenticity };
