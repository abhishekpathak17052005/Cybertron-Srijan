/**
 * Centralized i18n & Voice Accessibility Helper (LegalLens 2.0 Phase 14)
 * Supports English (en), Hindi (hi), and Marathi (mr).
 */

export type AppLanguage = "en" | "hi" | "mr";

export const LANG_STORAGE_KEY = "legallens_ui_lang";

export const LANGUAGE_LABELS: Record<AppLanguage, string> = {
  en: "English",
  hi: "हिन्दी (Hindi)",
  mr: "मराठी (Marathi)",
};

const VOICE_PREFIX: Record<AppLanguage, string> = {
  en: "en",
  hi: "hi",
  mr: "mr",
};

export const UI_STRINGS: Record<AppLanguage, Record<string, string>> = {
  en: {
    title: "Multilingual legal literacy",
    subtitle: "Compare original authoritative clauses side by side with translated plain-language explanations.",
    originalLabel: "ORIGINAL (AUTHORITATIVE EVIDENCE)",
    translatedLabel: "TRANSLATED EXPLANATION (AI_TRANSLATION_UNVERIFIED)",
    simpleMode: "Simple (Citizen-friendly)",
    professionalMode: "Professional",
    translateBtn: "Translate & explain",
    readAloud: "Read aloud",
    exportBtn: "Export bilingual summary",
    glossaryTitle: "Contextual legal glossary",
    disclaimer: "Translated explanations are for comprehension only and do not replace the original contract.",
  },
  hi: {
    title: "बहुभाषी कानूनी समझ",
    subtitle: "मूल आधिकारिक खंडों की तुलना सरल हिंदी व्याख्या के साथ साथ-साथ करें।",
    originalLabel: "मूल पाठ (आधिकारिक साक्ष्य)",
    translatedLabel: "अनुवादित व्याख्या (AI_TRANSLATION_UNVERIFIED)",
    simpleMode: "सरल भाषा (नागरिक-अनुकूल)",
    professionalMode: "पेशेवर भाषा",
    translateBtn: "अनुवाद और व्याख्या करें",
    readAloud: "सुनें",
    exportBtn: "द्विभाषी सारांश निर्यात करें",
    glossaryTitle: "प्रासंगिक कानूनी शब्दावली",
    disclaimer: "अनुवादित व्याख्या केवल समझने के लिए है और मूल अनुबंध का कानूनी विकल्प नहीं है।",
  },
  mr: {
    title: "बहुभाषिक कायदेशीर समज",
    subtitle: "मूळ अधिकृत कलमांची तुलना सोप्या मराठी स्पष्टीकरणासह शेजारी-शेजारी करा.",
    originalLabel: "मूळ मजकूर (अधिकृत पुरावा)",
    translatedLabel: "भाषांतरित स्पष्टीकरण (AI_TRANSLATION_UNVERIFIED)",
    simpleMode: "सोपी भाषा (नागरिकांसाठी)",
    professionalMode: "व्यावसायिक भाषा",
    translateBtn: "भाषांतर आणि स्पष्टीकरण",
    readAloud: "ऐका",
    exportBtn: "द्विभाषिक सारांश निर्यात करा",
    glossaryTitle: "संदर्भानुसार कायदेशीर शब्दकोश",
    disclaimer: "भाषांतरित स्पष्टीकरण केवळ समजण्यासाठी आहे आणि मूळ कराराचा कायदेशीर पर्याय नाही.",
  },
};

export function getSavedLanguage(): AppLanguage {
  try {
    const v = localStorage.getItem(LANG_STORAGE_KEY);
    if (v === "hi" || v === "mr" || v === "en") return v;
  } catch {
    // ignore storage errors
  }
  return "en";
}

export function saveLanguage(lang: AppLanguage) {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // ignore storage errors
  }
}

/**
 * Speak text using browser speechSynthesis in the selected language.
 * Returns { ok: false, reason } honestly if the OS/browser lacks a voice for that language.
 */
export function speakInLanguage(text: string, lang: AppLanguage): { ok: boolean; reason?: string } {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return { ok: false, reason: "Speech synthesis is not supported by this browser." };
  }
  window.speechSynthesis.cancel();
  const voices = window.speechSynthesis.getVoices();
  const prefix = VOICE_PREFIX[lang];
  const matchedVoice = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));

  if (!matchedVoice && lang !== "en") {
    return {
      ok: false,
      reason: `No ${LANGUAGE_LABELS[lang]} voice is installed in this browser/OS. Text explanation remains fully readable.`,
    };
  }

  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = matchedVoice?.lang || "en-IN";
  if (matchedVoice) utter.voice = matchedVoice;
  window.speechSynthesis.speak(utter);
  return { ok: true };
}
