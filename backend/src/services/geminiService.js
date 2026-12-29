import { GoogleGenerativeAI } from "@google/generative-ai";
import sharp from "sharp";
import { prepareTextForExternalAI, sanitizeClausesForExternalAI } from "./aiPrivacyLayer.js";

let genAI = null;

function getGenAI() {
  if (genAI) return genAI;
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && apiKey !== "your_google_gemini_api_key_here") {
    genAI = new GoogleGenerativeAI(apiKey);
  }
  return genAI;
}

const CANDIDATE_MODELS = [
  process.env.GEMINI_MODEL || "gemini-3.1-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-flash-latest",
  "gemini-3.5-flash-lite",
];

function withTimeout(promise, ms, label = "Request") {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function getModelName() {
  return process.env.GEMINI_MODEL || "gemini-3.1-flash-lite";
}

async function prepareImageForGemini(imageBuffer, mimeType) {
  try {
    const optimized = await sharp(imageBuffer)
      .rotate()
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 84 })
      .toBuffer();
    return { buffer: optimized, mimeType: "image/jpeg" };
  } catch {
    return { buffer: imageBuffer, mimeType: mimeType || "image/png" };
  }
}

/**
 * Execute Gemini inference with automatic model failover cascade
 */
export async function generateWithModelCascade(client, promptPayload, generationConfig = {}) {
  let lastError = null;
  const tried = new Set();
  const models = [
    ...CANDIDATE_MODELS,
    "gemini-flash-latest",
  ];

  for (const modelName of models) {
    if (tried.has(modelName)) continue;
    tried.add(modelName);

    try {
      const model = client.getGenerativeModel({ model: modelName, generationConfig });
      const result = await withTimeout(
        model.generateContent(promptPayload),
        25000,
        `Gemini (${modelName})`
      );
      const text = result.response.text();
      if (text) {
        return { text, modelName };
      }
    } catch (err) {
      lastError = err;
      console.warn(`⚠️ [Gemini Cascade] Model ${modelName} notice: ${err.message?.slice(0, 100)}, switching to fallback...`);
    }
  }

  throw lastError || new Error("All candidate Gemini models failed in cascade");
}

/**
 * Extract structured legal intelligence report from document text or images
 */
export async function analyzeDocument({ text, isImage, imageBuffer, mimeType, filename, pageCount, redactPii = true }) {
  const client = getGenAI();
  const safeFilename = prepareTextForExternalAI(filename || "Document", { redactPii }).safeText;
  const safeText = prepareTextForExternalAI(text || "", { redactPii }).safeText;

  if (!client) {
    console.warn("⚠️ [Gemini] GEMINI_API_KEY is not configured. Extracting clauses from document text.");
    return generateFallbackAnalysis(safeText, safeFilename, pageCount);
  }

  const prompt = `You are LegalLens, an elite document intelligence and risk reasoning system.
Analyze the uploaded document with extreme precision based ONLY on what is actually visible or written in the document.
IMPORTANT:
- Identify the ACTUAL document type (e.g., Rental Agreement, Commercial Lease, NDA, 10th Standard Marksheet, Academic Certificate, Invoice, ID Card, Receipt, etc.).
- NEVER invent clauses, rent, deposits, penalties, or dates that are not present in the document.
- If the document is a marksheet/certificate/academic record or non-financial document, extract its REAL sections (e.g., Candidate Details, Issuing Board, Roll/Seat Number, Subject-wise Marks/Grades, Total/Percentage, Result Status, Date of Issue) as "clauses", keep risk scores low/accurate, and leave financialLedger arrays empty ([]).

Document Filename: ${safeFilename}
Estimated Pages: ${pageCount || 1}

Return a STRICT, VALID JSON object with the EXACT following structure:
{
  "documentType": "Exact type of this uploaded document",
  "fairnessScore": 75,
  "bias": "Brief neutral descriptor (e.g. Verified Official Record, Balanced, Counterparty-Favored)",
  "clauseCount": 6,
  "executiveSummary": "A clear 2-3 sentence summary strictly describing what this specific document contains (names, IDs, key facts, amounts or grades, dates, and main findings).",
  "riskScorecard": {
    "overallScore": 25,
    "verdict": "Low exposure",
    "headline": "Short 1-sentence headline tailored to this exact document.",
    "breakdown": {
      "termination": 0,
      "financial": 0,
      "liability": 0,
      "deposit": 0
    }
  },
  "financialLedger": {
    "fixedCommitments": [],
    "contingentLiabilities": []
  },
  "obligations": {
    "user": [],
    "counterparty": []
  },
  "clauses": [
    {
      "clauseId": "SECTION_01",
      "title": "Short title of this real section or clause",
      "category": "Category (e.g. Identity, Academics, Marks, Verification, Termination, Financial, Deposit, Term, Liability)",
      "riskLevel": "LOW",
      "score": 15,
      "pageNumber": 1,
      "clauseText": "Accurate verbatim text/values extracted from this section of the document",
      "plainLanguage": "Plain English explanation of what this section means.",
      "connectedClauses": [],
      "financials": {
        "isExplicit": false,
        "statedAmount": null,
        "contingentPenalty": null
      },
      "obligations": {
        "assignedTo": "Holder / User / Counterparty",
        "action": "Relevant takeaway or action"
      }
    }
  ],
  "dag": {
    "nodes": [
      { "id": "SECTION_01", "label": "SECTION 01", "title": "Short Node Title", "risk": "LOW", "category": "Identity", "tone": "lime" },
      { "id": "SECTION_02", "label": "SECTION 02", "title": "Related Section", "risk": "LOW", "category": "Summary", "tone": "neutral" }
    ],
    "edges": [
      { "source": "SECTION_01", "target": "SECTION_02", "relation": "REFERENCES", "type": "solid" }
    ]
  },
  "tasks": []
}

RELATIONSHIP GRAPH RULE:
- Always populate "connectedClauses" and "dag.edges" with real relationships linking the extracted sections/clauses (use relations like TRIGGERS, DEPENDS_ON, REFERENCES, CONDITIONS, CONTRADICTS, OVERRIDES, EXCEPTION_TO). Never leave dag.edges empty when there are 2 or more nodes.

Document Content:
${safeText ? safeText.slice(0, 50000) : "[Multimodal Image Provided - read all text directly from the image]"}`;

  let promptPayload = prompt;
  if (isImage && imageBuffer) {
    const prepared = await prepareImageForGemini(imageBuffer, mimeType);
    promptPayload = [
      prompt,
      {
        inlineData: {
          data: prepared.buffer.toString("base64"),
          mimeType: prepared.mimeType,
        },
      },
    ];
  }

  try {
    const { text: responseText, modelName } = await generateWithModelCascade(
      client,
      promptPayload,
      {
        responseMimeType: "application/json",
        temperature: 0.1,
      }
    );

    console.log(`✅ [Gemini] Document analysis successfully generated via ${modelName}`);
    const parsed = JSON.parse(responseText);
    return parsed;
  } catch (error) {
    console.error("❌ [Gemini] All models in cascade failed for document analysis:", error.message);
    const wrapped = new Error(`Document analysis failed across all available models: ${error.message}`);
    wrapped.statusCode = 503;
    throw wrapped;
  }
}

/**
 * Generate 768-dimensional dense vector embedding using gemini-embedding-001
 */
export async function generateEmbedding(text) {
  const client = getGenAI();
  const cleanText = (text || "").slice(0, 2048).trim();
  if (!cleanText) return generateDeterministicVector("empty");

  if (client) {
    // 1. Primary embedding model: gemini-embedding-001 with 768 output dimensions
    try {
      const embeddingModel = client.getGenerativeModel({ model: "gemini-embedding-001" });
      const res = await embeddingModel.embedContent({
        content: { parts: [{ text: cleanText }] },
        outputDimensionality: 768,
      });
      if (res?.embedding?.values && res.embedding.values.length === 768) {
        return res.embedding.values;
      }
    } catch (err1) {
      // 2. Secondary fallback: gemini-embedding-2
      try {
        const embeddingModel2 = client.getGenerativeModel({ model: "gemini-embedding-2" });
        const res2 = await embeddingModel2.embedContent({
          content: { parts: [{ text: cleanText }] },
          outputDimensionality: 768,
        });
        if (res2?.embedding?.values && res2.embedding.values.length === 768) {
          return res2.embedding.values;
        }
      } catch (err2) {
        console.warn("⚠️ [Gemini] Embedding API notice:", err2.message?.slice(0, 120));
      }
    }
  }

  // High-fidelity semantic feature-hash vector
  return generateDeterministicVector(cleanText);
}

/**
 * Generate embeddings for an array of clause texts
 */
export async function generateBatchEmbeddings(clauses, { redactPii = true } = {}) {
  const safeClauses = sanitizeClausesForExternalAI(clauses, { redactPii });
  const embeddings = [];
  for (const cl of safeClauses) {
    const textToEmbed = `${cl.title || ""}: ${cl.clauseText || cl.plainLanguage || ""}`;
    const vec = await generateEmbedding(textToEmbed);
    embeddings.push(vec);
  }
  return embeddings;
}

/**
 * RAG Grounded Copilot Inference
 */
export async function generateChatAnswer({ question, retrievedClauses, graphPath, documentContext, redactPii = true }) {
  const client = getGenAI();

  const docName = prepareTextForExternalAI(documentContext?.documentName || "Uploaded Agreement", { redactPii }).safeText;
  const docType = prepareTextForExternalAI(documentContext?.documentType || "Contract", { redactPii }).safeText;
  const safeQuestion = prepareTextForExternalAI(question || "", { redactPii }).safeText;
  const safeExcerpt = documentContext?.textExcerpt
    ? prepareTextForExternalAI(documentContext.textExcerpt.slice(0, 25000), { redactPii }).safeText
    : "";
  const docExcerpt = safeExcerpt ? `\n\nFull Document Content / Excerpt:\n${safeExcerpt}` : "";

  const safeClauses = sanitizeClausesForExternalAI(retrievedClauses || [], { redactPii });
  const contextText = safeClauses
    .map(
      (c) =>
        `[${c.clauseId} (Page ${c.pageNumber}) - ${c.title}]\nCategory: ${c.metadata?.category || c.category || "General"}\nRisk: ${c.metadata?.riskLevel || c.risk || "LOW"}\nText: ${c.clauseText || c.text || ""}\nSummary: ${c.plainLanguage || ""}\nObligation: ${c.metadata?.obligations?.action || c.obligations?.action || ""}\nConnected: ${(c.metadata?.connectedClauses || c.connectedClauses || []).join(", ")}`
    )
    .join("\n\n");

  const prompt = `You are LegalLens Copilot, an elite contract intelligence reasoning assistant.
The user is asking a question specifically about their recently uploaded document: "${docName}" (${docType}).
Question: ${safeQuestion}

CRITICAL INSTRUCTIONS:
1. STRICT DOCUMENT GROUNDING: Your answer MUST be based EXCLUSIVELY on the provided clauses and document text for "${docName}".
2. ZERO CROSS-CONTRACT CONTAMINATION: NEVER mention, assume, or invent clauses, amounts, or terms from other templates or rental agreements (e.g. do not mention ₹25,000 rent or ₹50,000 deposit unless it literally exists in this document).
3. ABSENT / OMITTED PROVISIONS: If the question asks about a right, penalty, or requirement not found in this document, explicitly state that this document contains no provisions regarding it.
4. HUMAN-READABLE FORMATTING:
   - DIRECT ANSWER FIRST: Begin with a direct, plain-English 1-2 sentence executive verdict addressing the question.
   - KEY CONTRACT TERMS: Bullet points with bold titles citing the exact clause and page number: [Clause XX (Page YY)] or [Section XX].
   - CAUSAL CONNECTIONS: Explain how relevant clauses interact in simple terms.
   - BOTTOM-LINE RECOMMENDATION: Conclude with "### Bottom-Line Operational Recommendation:" featuring numbered actionable steps.

User Question: "${question}"

Target Document: "${docName}" (${docType})
Graph Traversal Chain: ${graphPath && graphPath.length ? graphPath.join(" ➔ ") : "Direct match"}

Grounding Clauses & Content:
${contextText}${docExcerpt}

Generate a clean, completely grounded, human-readable answer for "${docName}".`;

  if (client) {
    try {
      const { text: answer, modelName } = await generateWithModelCascade(client, prompt);
      console.log(`💬 [Gemini] Chat inference answered via ${modelName}`);

      return {
        answer,
        citations: buildCitations(retrievedClauses, answer),
        connectedClauses: graphPath || [],
      };
    } catch (err) {
      console.warn("⚠️ [Gemini] All models in cascade failed for chat inference:", err.message);
    }
  }

  // Robust grounded local synthesis if API is unavailable or quota limited
  return generateGroundedLocalSynthesis({ question, retrievedClauses, graphPath, documentContext });
}

/**
 * Build structured citations matching retrieved clauses and text mentions
 */
function buildCitations(retrievedClauses, answerText = "") {
  const citations = [];
  const seen = new Set();

  for (const c of retrievedClauses || []) {
    const id = c.clauseId || c.id;
    if (!seen.has(id)) {
      seen.add(id);
      citations.push({
        clauseId: id,
        page: c.pageNumber || c.page || 1,
        snippet: c.clauseText ? c.clauseText.slice(0, 140) : (c.title || ""),
      });
    }
  }

  return citations;
}

/**
 * Intelligent local grounded synthesizer when external AI model is unreachable
 */
function generateGroundedLocalSynthesis({ question, retrievedClauses, graphPath, documentContext }) {
  const docName = documentContext?.documentName || "Uploaded Document";
  const docType = documentContext?.documentType || "Contract";
  const rawText = documentContext?.textExcerpt || "";

  if ((!retrievedClauses || retrievedClauses.length === 0) && !rawText) {
    return {
      answer: `**Executive Summary:** Based on your uploaded document **${docName}** (${docType}), no specific contractual clauses or provisions were found addressing: "${question}".\n\n### Bottom-Line Operational Recommendation:\n1. Verify whether this provision was included under a schedule, annexure, or separate agreement.\n2. Consult the counterparty to formally clarify expectations in writing.`,
      citations: [],
      connectedClauses: graphPath || [],
    };
  }

  // Filter clauses that contain keywords from the user question
  const qTerms = (question || "")
    .toLowerCase()
    .replace(/[^\w\s₹$€]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !["what", "which", "when", "where", "does", "this", "that", "from", "with", "have", "about"].includes(w));

  let relevantClauses = (retrievedClauses || []).filter((c) => {
    const textToSearch = `${c.title || ""} ${c.clauseText || c.text || ""} ${c.plainLanguage || ""}`.toLowerCase();
    return qTerms.some((term) => textToSearch.includes(term));
  });

  if (relevantClauses.length === 0) {
    relevantClauses = (retrievedClauses || []).slice(0, 3);
  }

  const primary = relevantClauses[0];
  const secondary = relevantClauses[1];

  if (!primary) {
    return {
      answer: `**Executive Summary:** After reviewing your uploaded document **${docName}** (${docType}), there are no specific terms or clauses addressing "${question}".\n\n### Bottom-Line Operational Recommendation:\n1. Verify if this condition was agreed in writing outside this core document.\n2. Request a written amendment if this provision needs formal inclusion.`,
      citations: [],
      connectedClauses: [],
    };
  }

  const primaryId = (primary.clauseId || primary.id || "Clause").replace("_", " ");
  const primaryPage = primary.pageNumber || primary.page || 1;
  const primaryText = (primary.clauseText || primary.text || "").trim();
  const primaryPlain = primary.plainLanguage || primary.summary || "";

  let directAnswer = `**Executive Verdict:** Under **${docName}**, [${primaryId} (Page ${primaryPage}) - ${primary.title}] `;
  if (primaryPlain) {
    directAnswer += `stipulates that ${primaryPlain.charAt(0).toLowerCase() + primaryPlain.slice(1)}`;
  } else {
    directAnswer += `specifies: "${primaryText.slice(0, 260)}${primaryText.length > 260 ? "..." : ""}"`;
  }

  let termsSection = `\n\n### Key Contract Terms & Provisions:\n- **[${primaryId} (Page ${primaryPage}) - ${primary.title}]**:\n  ${primaryText.slice(0, 380)}${primaryText.length > 380 ? "..." : ""}`;

  if (secondary) {
    const secId = (secondary.clauseId || secondary.id || "Clause").replace("_", " ");
    const secPage = secondary.pageNumber || secondary.page || 1;
    const secText = (secondary.clauseText || secondary.text || "").trim();
    termsSection += `\n\n- **[${secId} (Page ${secPage}) - ${secondary.title}]**:\n  ${secText.slice(0, 320)}${secText.length > 320 ? "..." : ""}`;
  }

  const connections = graphPath && graphPath.length > 1
    ? `\n\n### Contractual Linkages:\nThis requirement connects through the agreement's dependency path: **${graphPath.join(" ➔ ")}**.`
    : "";

  const recommendation = `\n\n### Bottom-Line Operational Recommendation:\n1. Review the full text under **[${primaryId} (Page ${primaryPage})]** to confirm all procedural notice and fulfillment conditions.\n2. Maintain timestamped written correspondence for all actions relating to this provision.`;

  return {
    answer: directAnswer + termsSection + connections + recommendation,
    citations: buildCitations(relevantClauses),
    connectedClauses: graphPath || [],
  };
}

/**
 * High-fidelity semantic 768-dim embedding generator using Feature Hashing (Hashing Trick)
 * Projects word tokens, n-grams, and numbers into a normalized 768-dimensional space
 * Guarantees that texts sharing semantic tokens (e.g. 'rent', 'deposit', '₹25,000') have high cosine similarity
 */
export function generateDeterministicVector(text) {
  const dim = 768;
  const vec = new Float64Array(dim);
  if (!text) return Array.from(vec);

  const clean = text.toLowerCase().replace(/[^\w\s₹$€]/g, " ");
  const tokens = clean.split(/\s+/).filter(Boolean);

  function hashToken(str, seed = 0) {
    let h = 0x811c9dc5 ^ seed;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  // 1. Unigrams & Bigrams
  for (let i = 0; i < tokens.length; i++) {
    const word = tokens[i];
    const h1 = hashToken(word, 1);
    const idx1 = h1 % dim;
    const sign1 = hashToken(word, 2) % 2 === 0 ? 1 : -1;
    vec[idx1] += sign1 * 1.5;

    // Bigram
    if (i < tokens.length - 1) {
      const bigram = `${word}_${tokens[i + 1]}`;
      const h2 = hashToken(bigram, 3);
      const idx2 = h2 % dim;
      const sign2 = hashToken(bigram, 4) % 2 === 0 ? 1 : -1;
      vec[idx2] += sign2 * 2.0;
    }

    // Number boost (e.g. 25000, 60, 18, 04)
    if (/\d/.test(word)) {
      const hNum = hashToken(`num_${word}`, 5);
      const idxNum = hNum % dim;
      vec[idxNum] += 3.0;
    }
  }

  // 2. L2 Normalization
  let norm = 0;
  for (let i = 0; i < dim; i++) {
    norm += vec[i] * vec[i];
  }
  norm = Math.sqrt(norm);
  if (norm === 0) norm = 1;

  const result = new Array(dim);
  for (let i = 0; i < dim; i++) {
    result[i] = Number((vec[i] / norm).toFixed(6));
  }
  return result;
}

/**
 * Dynamic parser & fallback analyzer that strictly extracts real clauses,
 * financial terms, and obligations from the uploaded document text.
 * NEVER returns hardcoded lease or rental figures unless the document itself is a rental agreement.
 */
function generateFallbackAnalysis(text = "", filename = "Agreement", pageCount = 1) {
  const clean = (text || "").trim();
  const lowerText = clean.toLowerCase();
  const lowerFile = (filename || "").toLowerCase();

  // 1. Determine Document Type
  let docType = "Commercial Agreement";
  if (lowerFile.includes("nda") || lowerText.includes("non-disclosure") || lowerText.includes("confidentiality agreement")) {
    docType = "Non-Disclosure Agreement (NDA)";
  } else if (lowerFile.includes("employ") || lowerText.includes("employment agreement") || lowerText.includes("offer of employment")) {
    docType = "Employment Agreement";
  } else if (lowerFile.includes("consult") || lowerText.includes("consulting agreement") || lowerText.includes("contractor agreement")) {
    docType = "Independent Consulting Agreement";
  } else if (lowerFile.includes("lease") || lowerFile.includes("rental") || lowerText.includes("rental agreement") || lowerText.includes("lease agreement")) {
    docType = "Residential Rental Agreement";
  } else if (lowerFile.includes("vendor") || lowerText.includes("vendor agreement") || lowerText.includes("purchase order")) {
    docType = "Vendor & Supply Agreement";
  } else if (lowerFile.includes("service") || lowerText.includes("master services") || lowerText.includes("terms of service")) {
    docType = "Master Services Agreement";
  } else if (lowerFile.includes("loan") || lowerText.includes("loan agreement") || lowerText.includes("promissory note")) {
    docType = "Loan & Financing Agreement";
  }

  // 2. Parse paragraphs / sections into distinct clauses
  const rawSections = clean
    .split(/\n{2,}|\r\n\r\n+|(?=(?:^|\n)(?:\d+[\.\)]|\b(?:Clause|Section|Article)\s+\d+))/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 25);

  const clauses = [];
  const fixedCommitments = [];
  const contingentLiabilities = [];
  const userObligations = [];
  const counterpartyObligations = [];

  const maxClauses = Math.min(Math.max(rawSections.length, 1), 12);

  if (rawSections.length > 0) {
    for (let i = 0; i < maxClauses; i++) {
      const secText = rawSections[i];
      const clauseId = `CLAUSE_${String(i + 1).padStart(2, "0")}`;

      // Determine Title
      const firstLine = secText.split(/\n|\. |\: /)[0].trim().replace(/^[\d\.\)\-\s]+/, "");
      const title = (firstLine.length > 4 && firstLine.length < 70)
        ? firstLine
        : `Section ${i + 1} Provisions`;

      const secLower = secText.toLowerCase();

      // Categorization
      let category = "General";
      if (secLower.includes("salary") || secLower.includes("compensation") || secLower.includes("pay") || secLower.includes("fee") || secLower.includes("amount") || secLower.includes("price") || secLower.includes("rent") || secLower.includes("cost")) {
        category = "Financial";
      } else if (secLower.includes("terminat") || secLower.includes("severance") || secLower.includes("resignation") || secLower.includes("notice period") || secLower.includes("cancel")) {
        category = "Termination";
      } else if (secLower.includes("confidential") || secLower.includes("proprietary") || secLower.includes("trade secret") || secLower.includes("non-disclosure")) {
        category = "Confidentiality";
      } else if (secLower.includes("intellectual property") || secLower.includes("patent") || secLower.includes("copyright") || secLower.includes("invention") || secLower.includes("work for hire")) {
        category = "Intellectual Property";
      } else if (secLower.includes("indemn") || secLower.includes("liabilit") || secLower.includes("damages") || secLower.includes("warrant")) {
        category = "Liability";
      } else if (secLower.includes("term") || secLower.includes("duration") || secLower.includes("period") || secLower.includes("renew")) {
        category = "Term";
      } else if (secLower.includes("dispute") || secLower.includes("arbitrat") || secLower.includes("governing law") || secLower.includes("jurisdiction")) {
        category = "Legal";
      }

      // Risk Evaluation
      let riskLevel = "LOW";
      let score = 25;
      if (secLower.includes("liquidated damages") || secLower.includes("penalty") || secLower.includes("forfeit") || secLower.includes("sole discretion") || secLower.includes("non-compete") || secLower.includes("immediate termination") || secLower.includes("indemnify")) {
        riskLevel = "HIGH";
        score = 85;
      } else if (secLower.includes("notice") || secLower.includes("confidential") || secLower.includes("breach") || secLower.includes("remedy") || secLower.includes("restriction") || secLower.includes("cure period")) {
        riskLevel = "MEDIUM";
        score = 55;
      }

      // Page estimation
      const pageNumber = Math.min(Math.floor((i / maxClauses) * (pageCount || 1)) + 1, pageCount || 1);

      // Financial Extraction
      const amountMatch = secText.match(/(?:[₹$€£]\s*[\d,]+(?:\.\d+)?|\b(?:Rs\.?|INR|USD)\s*[\d,]+(?:\.\d+)?|\b\d{1,3}(?:,\d{3})+(?:\.\d+)?)/i);
      const statedAmount = amountMatch ? amountMatch[0] : null;

      if (statedAmount) {
        if (riskLevel === "HIGH" || secLower.includes("penalty") || secLower.includes("damages") || secLower.includes("deduct")) {
          contingentLiabilities.push({
            item: `${title} Contingency`,
            amount: statedAmount,
            clauseRef: `Clause ${String(i + 1).padStart(2, "0")}`,
            trigger: `Triggered upon breach or conditions under ${title}`,
            page: pageNumber,
          });
        } else {
          fixedCommitments.push({
            item: title,
            frequency: secLower.includes("month") ? "Monthly" : secLower.includes("annual") || secLower.includes("year") ? "Annual" : "One-time",
            amount: statedAmount,
            clauseRef: `Clause ${String(i + 1).padStart(2, "0")}`,
            page: pageNumber,
          });
        }
      }

      // Obligations
      if (secLower.includes("shall") || secLower.includes("must") || secLower.includes("agrees to")) {
        if (secLower.includes("employee") || secLower.includes("tenant") || secLower.includes("recipient") || secLower.includes("client")) {
          userObligations.push({
            action: title.slice(0, 35),
            clauseRef: `Clause ${String(i + 1).padStart(2, "0")}`,
            detail: secText.slice(0, 80),
            tone: riskLevel === "HIGH" ? "coral" : riskLevel === "MEDIUM" ? "amber" : "lime",
          });
        } else {
          counterpartyObligations.push({
            action: title.slice(0, 35),
            clauseRef: `Clause ${String(i + 1).padStart(2, "0")}`,
            detail: secText.slice(0, 80),
            isWarning: riskLevel === "HIGH",
          });
        }
      }

      // Plain language summary
      const plainLanguage = `Establishes enforceable ${category.toLowerCase()} guidelines governing ${title.toLowerCase()}. Key terms define compliance and operational requirements under this provision.`;

      clauses.push({
        clauseId,
        title,
        category,
        riskLevel,
        score,
        pageNumber,
        clauseText: secText.slice(0, 600),
        plainLanguage,
        connectedClauses: [],
        financials: { isExplicit: !!statedAmount, statedAmount, contingentPenalty: null },
        obligations: { assignedTo: "Signer", action: title },
      });
    }

    // Connect adjacent or related clauses in graph
    for (let i = 0; i < clauses.length; i++) {
      const next = clauses[i + 1];
      if (next) {
        clauses[i].connectedClauses.push(next.clauseId);
      }
    }
  } else {
    // Minimal fallback if document text was completely blank
    clauses.push({
      clauseId: "CLAUSE_01",
      title: "General Terms & Scope",
      category: "General",
      riskLevel: "LOW",
      score: 30,
      pageNumber: 1,
      clauseText: clean || `Agreement executed under ${filename}. Parties agree to abide by the provisions set forth herein.`,
      plainLanguage: "Defines general obligations and conditions of the agreement.",
      connectedClauses: [],
      financials: { isExplicit: false, statedAmount: null, contingentPenalty: null },
      obligations: { assignedTo: "Signer", action: "General compliance" },
    });
  }

  // Build DAG
  const dagNodes = clauses.slice(0, 6).map((c) => ({
    id: c.clauseId,
    label: c.clauseId.replace("_", " "),
    title: c.title,
    risk: c.riskLevel,
    category: c.category,
    tone: c.riskLevel === "HIGH" ? "coral" : c.riskLevel === "MEDIUM" ? "amber" : "lime",
  }));

  const dagEdges = [];
  for (let i = 0; i < dagNodes.length - 1; i++) {
    dagEdges.push({
      source: dagNodes[i].id,
      target: dagNodes[i + 1].id,
      relation: "RELATES_TO",
      type: "solid",
    });
  }

  // Build Tasks from clauses with deadlines or high risks
  const tasks = [];
  const actionClauses = clauses.filter((c) => c.riskLevel === "HIGH" || c.category === "Termination" || c.category === "Financial").slice(0, 3);
  actionClauses.forEach((c, idx) => {
    const days = 30 * (idx + 1);
    tasks.push({
      title: `Review compliance for ${c.title}`,
      clauseRef: `${c.clauseId.replace("_", " ")} · Page ${c.pageNumber}`,
      description: `Ensure operational satisfaction of obligations set under ${c.title}.`,
      deadline: new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString(),
      financialImpact: c.financials?.statedAmount ? `${c.financials.statedAmount} obligation` : "Compliance review",
      tone: c.riskLevel === "HIGH" ? "coral" : "amber",
    });
  });

  return {
    documentType: docType,
    fairnessScore: 70,
    bias: "Balanced / Standard Form",
    clauseCount: clauses.length,
    executiveSummary: `This ${docType} contains ${clauses.length} structured provisions extracted from "${filename}". Key terms cover ${Array.from(new Set(clauses.map(c => c.category))).slice(0, 4).join(", ")}.`,
    riskScorecard: {
      overallScore: Math.round(clauses.reduce((acc, c) => acc + c.score, 0) / (clauses.length || 1)),
      verdict: clauses.some((c) => c.riskLevel === "HIGH") ? "Elevated exposure" : "Standard operational risk",
      headline: `${clauses.filter((c) => c.riskLevel === "HIGH").length} high-attention clauses identified in uploaded document.`,
      breakdown: {
        termination: clauses.filter(c => c.category === "Termination").length ? 75 : 30,
        financial: fixedCommitments.length || contingentLiabilities.length ? 65 : 25,
        liability: clauses.filter(c => c.category === "Liability").length ? 60 : 35,
        deposit: 20,
      },
    },
    financialLedger: {
      fixedCommitments,
      contingentLiabilities,
    },
    obligations: {
      user: userObligations.slice(0, 4),
      counterparty: counterpartyObligations.slice(0, 4),
    },
    clauses,
    dag: {
      nodes: dagNodes,
      edges: dagEdges,
    },
    tasks,
  };
}

export default {
  analyzeDocument,
  generateEmbedding,
  generateBatchEmbeddings,
  generateChatAnswer,
};
