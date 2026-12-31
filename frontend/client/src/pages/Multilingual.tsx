import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Languages, Loader2, Volume2, VolumeX } from "lucide-react";
import { useDocument } from "../contexts/DocumentContext";
import { translateDocumentClause } from "../services/api";
import {
  AppLanguage,
  LANGUAGE_LABELS,
  UI_STRINGS,
  getSavedLanguage,
  saveLanguage,
  speakInLanguage,
} from "../utils/i18n";

export default function Multilingual({ onUpload }: { onUpload: () => void }) {
  const { documentData } = useDocument();
  const clauses = documentData.clauses || [];

  const [lang, setLang] = useState<AppLanguage>(() => getSavedLanguage());
  const [mode, setMode] = useState<"simple" | "professional">("simple");
  const [selectedClauseId, setSelectedClauseId] = useState(clauses[0]?.clauseId || clauses[0]?.id || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [result, setResult] = useState<any | null>(null);
  const translateReqIdRef = useRef(0);

  useEffect(() => {
    saveLanguage(lang);
  }, [lang]);

  // LL-041: Clear stale translation output & invalidate in-flight requests on document/clause/lang change
  useEffect(() => {
    translateReqIdRef.current += 1;
    setResult(null);
    setLoading(false);
    setError(null);
    setSelectedClauseId(documentData.clauses?.[0]?.clauseId || documentData.clauses?.[0]?.id || "");
  }, [documentData.sessionId]);

  useEffect(() => {
    translateReqIdRef.current += 1;
    setResult(null);
    setLoading(false);
  }, [selectedClauseId, lang, mode]);

  const strings = UI_STRINGS[lang];

  if (!documentData.sessionId) {
    return (
      <div className="page-content page-enter">
        <div className="panel" style={{ padding: "48px 32px", textAlign: "center", maxWidth: "620px", margin: "40px auto" }}>
          <Languages size={28} style={{ margin: "0 auto 12px", color: "var(--lime)" }} />
          <h2>No document loaded</h2>
          <p style={{ color: "#9ba296", margin: "8px 0 18px" }}>
            Upload a contract to translate and explain clauses in English, Hindi (हिन्दी), or Marathi (मराठी).
          </p>
          <button className="lime-button" onClick={onUpload}>Upload document</button>
        </div>
      </div>
    );
  }

  const runTranslate = async () => {
    const cid = selectedClauseId || clauses[0]?.clauseId || clauses[0]?.id;
    if (!cid) return;
    const reqId = ++translateReqIdRef.current;
    setLoading(true);
    setError(null);
    setVoiceNote(null);
    try {
      const res = await translateDocumentClause(documentData.sessionId, {
        clauseId: cid,
        targetLang: lang,
        mode,
      });
      if (reqId !== translateReqIdRef.current) return;
      if (res?.success) setResult(res.translation);
    } catch (err: any) {
      if (reqId !== translateReqIdRef.current) return;
      setError(err?.response?.data?.error || "Unable to translate clause.");
    } finally {
      if (reqId === translateReqIdRef.current) setLoading(false);
    }
  };

  const handleSpeak = () => {
    if (!result) return;
    const text = `${result.simpleExplanation} ${result.translatedText}`;
    const res = speakInLanguage(text, lang);
    setVoiceNote(res.ok ? "Playing audio explanation..." : res.reason || "Voice unavailable.");
  };

  const handleStop = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setVoiceNote(null);
  };

  const exportBilingual = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `LegalLens_${result.clauseId}_${lang}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="page-content page-enter">
      <div className="ai-page-header" style={{ marginBottom: "20px", display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "16px" }}>
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> ENGLISH · हिन्दी · मराठी</div>
          <h1>{strings.title}</h1>
          <p>{strings.subtitle}</p>
        </div>
        {result && (
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button className="ghost-button" onClick={handleSpeak} aria-label={strings.readAloud}>
              <Volume2 size={14} /> {strings.readAloud}
            </button>
            <button className="ghost-button" onClick={handleStop} aria-label="Stop audio">
              <VolumeX size={14} /> Stop
            </button>
            <button className="secondary-button" onClick={exportBilingual}>
              <Download size={14} /> {strings.exportBtn}
            </button>
          </div>
        )}
      </div>

      <section className="panel" style={{ marginBottom: "16px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px", alignItems: "end" }}>
          <label style={{ fontSize: "12px", color: "#9ba296" }}>
            Clause
            <select value={selectedClauseId} onChange={(e) => setSelectedClauseId(e.target.value)} style={{ width: "100%", marginTop: "6px", padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8" }}>
              {clauses.map((c) => (
                <option key={c.clauseId || c.id} value={c.clauseId || c.id}>
                  {(c.clauseId || c.id)} — {c.title}
                </option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: "12px", color: "#9ba296" }}>
            Language
            <select value={lang} onChange={(e) => setLang(e.target.value as AppLanguage)} style={{ width: "100%", marginTop: "6px", padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8" }}>
              {(["en", "hi", "mr"] as AppLanguage[]).map((l) => (
                <option key={l} value={l}>{LANGUAGE_LABELS[l]}</option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: "12px", color: "#9ba296" }}>
            Explanation mode
            <select value={mode} onChange={(e) => setMode(e.target.value as any)} style={{ width: "100%", marginTop: "6px", padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8" }}>
              <option value="simple">{strings.simpleMode}</option>
              <option value="professional">{strings.professionalMode}</option>
            </select>
          </label>
          <button className="lime-button" onClick={runTranslate} disabled={loading || clauses.length === 0}>
            {loading ? <><Loader2 size={14} className="animate-spin" /> Loading...</> : <><Languages size={14} /> {strings.translateBtn}</>}
          </button>
        </div>
        {error && <div style={{ marginTop: "10px", color: "#ff9c92", fontSize: "13px" }}>{error}</div>}
        {voiceNote && <div style={{ marginTop: "10px", color: "#f5d78a", fontSize: "12.5px" }}>{voiceNote}</div>}
      </section>

      {result && (
        <>
          <section className="panel" style={{ marginBottom: "16px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "14px" }}>
              <div style={{ padding: "14px", borderRadius: "10px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.02)" }}>
                <span style={{ display: "block", fontSize: "10.5px", color: "#9ba296", fontFamily: '"DM Mono", monospace', marginBottom: "6px" }}>
                  {strings.originalLabel} · {result.originalEvidenceStatus}
                </span>
                <p style={{ margin: 0, fontSize: "13.5px", lineHeight: 1.6, color: "#eef2e8" }}>{result.originalText}</p>
              </div>
              <div style={{ padding: "14px", borderRadius: "10px", border: "1px solid rgba(229,138,43,0.3)", background: "rgba(229,138,43,0.06)" }}>
                <span style={{ display: "block", fontSize: "10.5px", color: "#f5b95f", fontFamily: '"DM Mono", monospace', marginBottom: "6px" }}>
                  {strings.translatedLabel} · {result.provider}
                </span>
                <p style={{ margin: "0 0 8px", fontSize: "13.5px", lineHeight: 1.6, color: "#eef2e8" }}>{result.simpleExplanation}</p>
                <p style={{ margin: 0, fontSize: "12.5px", lineHeight: 1.55, color: "#dce2d5" }}>{result.translatedText}</p>
              </div>
            </div>

            <div style={{ marginTop: "12px", display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", color: result.numericPreservation?.preserved ? "#a9e088" : "#ff9c92" }}>
              {result.numericPreservation?.preserved ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
              <span>{result.uncertainty}</span>
            </div>
          </section>

          <section className="panel">
            <span className="section-kicker">{strings.glossaryTitle}</span>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px", marginTop: "10px" }}>
              {(result.relevantGlossary || []).map((g: any) => (
                <div key={g.term} style={{ padding: "10px 12px", borderRadius: "8px", border: "1px solid var(--line)", fontSize: "12.5px" }}>
                  <strong style={{ color: "var(--lime)", display: "block", marginBottom: "4px" }}>{g.term}</strong>
                  <span style={{ color: "#dce2d5", lineHeight: 1.45 }}>{g.definition}</span>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
