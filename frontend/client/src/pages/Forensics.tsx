import { AlertTriangle, FileSearch, Fingerprint, QrCode, ShieldCheck } from "lucide-react";
import { useDocument } from "../contexts/DocumentContext";
import { toForensicIndicatorState } from "../utils/sessionHelpers";

export default function Forensics({ onUpload }: { onUpload: () => void }) {
  const { documentData } = useDocument();

  if (!documentData.sessionId) {
    return (
      <div className="page-content page-enter">
        <div className="panel" style={{ padding: "48px 32px", textAlign: "center", maxWidth: "620px", margin: "40px auto" }}>
          <Fingerprint size={28} style={{ margin: "0 auto 12px", color: "var(--lime)" }} />
          <h2>No document loaded</h2>
          <p style={{ color: "#9ba296", margin: "8px 0 18px" }}>Upload a document to inspect integrity receipts, ELA visuals, statutory evidence, and PDF metadata.</p>
          <button className="lime-button" onClick={onUpload}>Upload document</button>
        </div>
      </div>
    );
  }

  const audit: any = documentData.authenticityAudit || {};
  const report = audit.auditReport || {};
  const security: any = documentData.securityReport || {};
  const forensics = report.forensics || {};
  const statutory = report.statutory || {};
  const metadata = report.metadata || {};
  const semantics = report.semantics || {};

  return (
    <div className="page-content page-enter">
      <div className="ai-page-header" style={{ marginBottom: "20px" }}>
        <div className="eyebrow"><span className="eyebrow-line" /> DOCUMENT INTEGRITY & INDICATORS</div>
        <h1>Forensic intelligence</h1>
        <p>Multi-layer indicators for <strong>{documentData.documentName}</strong>. Forensic signals alone do not prove forgery or authenticity.</p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "16px" }}>
        {/* 1. Document Integrity */}
        <section className="panel">
          <span className="section-kicker" style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}><ShieldCheck size={13} /> 01 · Document integrity</span>
          <div style={{ marginTop: "12px", fontSize: "13px", display: "grid", gap: "8px" }}>
            <div><strong>SHA-256:</strong> <code style={{ fontSize: "11px", wordBreak: "break-all" }}>{security.sha256 || "Unavailable"}</code></div>
            <div><strong>Receipt signature:</strong> <code style={{ fontSize: "11px" }}>{security.integrityReceipt?.signature ? `${security.integrityReceipt.signature.slice(0, 24)}…` : "Not issued"}</code></div>
            <div><strong>Duplicate in account:</strong> <code>{typeof metadata.duplicateInAccount === "boolean" ? (metadata.duplicateInAccount ? "DETECTED" : "NOT_DETECTED") : "NOT_CHECKED"}</code>{metadata.duplicateInAccount && metadata.previousSessionId ? ` (${metadata.previousSessionId})` : ""}</div>
            <div><strong>Composite verdict:</strong> <span style={{ color: "var(--lime)", fontFamily: '"DM Mono", monospace' }}>{audit.verdict || "INSUFFICIENT_EVIDENCE"}</span></div>
          </div>
        </section>

        {/* 2. Statutory Evidence */}
        <section className="panel">
          <span className="section-kicker" style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}><QrCode size={13} /> 02 · Statutory evidence</span>
          <div style={{ marginTop: "12px", fontSize: "13px", display: "grid", gap: "8px" }}>
            <div><strong>QR code:</strong> <code>{toForensicIndicatorState(statutory.qrDetected)}</code></div>
            <div><strong>Certificate ref:</strong> {statutory.certificateNumber || <code>NOT_DETECTED</code>}</div>
            <div><strong>Registry domain:</strong> {statutory.registryDomain || <code>NOT_DETECTED</code>}</div>
            <div><strong>Stamp duty:</strong> {statutory.stampAmountPaid || <code>UNAVAILABLE</code>}</div>
            <div><strong>Registry verification:</strong> <code>{statutory.verified === true ? "DETECTED" : "UNAVAILABLE"}</code></div>
            <p style={{ margin: "4px 0 0", fontSize: "12px", color: "#9ba296" }}>{statutory.details || "No statutory evidence details available."}</p>
          </div>
        </section>

        {/* 3. Structural Integrity */}
        <section className="panel">
          <span className="section-kicker" style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}><FileSearch size={13} /> 03 · Structural integrity</span>
          <div style={{ marginTop: "12px", fontSize: "13px", display: "grid", gap: "8px" }}>
            <div><strong>Creator / Producer:</strong> {[metadata.creator, metadata.producer].filter(Boolean).join(" / ") || <code>UNAVAILABLE</code>}</div>
            <div><strong>Incremental saves:</strong> {typeof metadata.incrementalUpdates === "number" ? metadata.incrementalUpdates : <code>NOT_CHECKED</code>}</div>
            <div><strong>Digital signature marker:</strong> <code>{toForensicIndicatorState(metadata.hasDigitalSignature)}</code> {metadata.hasDigitalSignature ? "(CA chain not verified offline)" : ""}</div>
            {Array.isArray(metadata.findings) && metadata.findings.map((f: string, idx: number) => (
              <div key={idx} style={{ fontSize: "12px", color: "#b7bcb2" }}>• {f}</div>
            ))}
          </div>
        </section>

        {/* 4. Semantic Consistency */}
        <section className="panel">
          <span className="section-kicker" style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}><AlertTriangle size={13} /> 04 · Semantic consistency</span>
          <div style={{ marginTop: "12px", fontSize: "13px", display: "grid", gap: "8px" }}>
            <div><strong>Chronology anomaly:</strong> <code>{semantics.chronologySound === false ? "DETECTED" : semantics.chronologySound === true ? "NOT_DETECTED" : "NOT_CHECKED"}</code></div>
            <div><strong>Party mismatch:</strong> <code>{semantics.partiesMatched === false ? "DETECTED" : semantics.partiesMatched === true ? "NOT_DETECTED" : "NOT_CHECKED"}</code></div>
            <div><strong>Witness attestations:</strong> {typeof semantics.witnessesFound === "number" ? semantics.witnessesFound : <code>UNAVAILABLE</code>}</div>
            <p style={{ margin: "4px 0 0", fontSize: "12px", color: "#9ba296" }}>{semantics.details || "No semantic consistency notes available."}</p>
          </div>
        </section>
      </div>

      {/* 5. Visual Forensics */}
      <section className="panel" style={{ marginTop: "16px" }}>
        <span className="section-kicker" style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}><Fingerprint size={13} /> 05 · Visual forensics (ELA indicator)</span>
        <div style={{ marginTop: "12px", display: "flex", gap: "20px", flexWrap: "wrap", alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 280px", fontSize: "13px", display: "grid", gap: "8px" }}>
            <div><strong>ELA anomaly:</strong> <code>{toForensicIndicatorState(forensics.tamperAlert, { unavailable: forensics.elaPassed === null || forensics.elaPassed === undefined })}</code></div>
            <div><strong>Avg / Max delta:</strong> {forensics.avgCompressionDelta ?? <code>UNAVAILABLE</code>} / {forensics.maxCompressionDiscrepancy ?? <code>UNAVAILABLE</code>}</div>
            <p style={{ margin: 0, fontSize: "12.5px", color: "#9ba296" }}>{forensics.details || "Error Level Analysis is an indicator only and cannot prove forgery on its own."}</p>
          </div>
          {forensics.elaHeatmapDataUrl && (
            <img
              src={forensics.elaHeatmapDataUrl}
              alt="Error Level Analysis indicator heatmap"
              style={{ maxWidth: "360px", width: "100%", borderRadius: "10px", border: "1px solid var(--line)" }}
            />
          )}
        </div>
      </section>
    </div>
  );
}
