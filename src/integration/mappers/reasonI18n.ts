import i18next from 'i18next';

const REASON_TEMPLATES: Record<string, Record<string, string>> = {
  en: {
    HOLD_SLOT_CONFLICT: 'Soft-hold slot conflict at {{hospital}}: {{resource}} unavailable.',
    CASE_NOT_FOUND: 'Emergency case {{case_id}} was not found.',
    HOSPITAL_NOT_FOUND: 'Hospital {{hospital_id}} was not found.',
    HANDSHAKE_UNCONFIRMED_TIMEOUT: 'Hospital reply timed out; marked Unconfirmed.',
    ILLEGAL_STATE_TRANSITION: 'Action blocked from state {{state}}.',
    OFFLINE_QUEUED: 'Offline: command queued and will sync automatically.',
  },
  hi: {
    HOLD_SLOT_CONFLICT: '{{hospital}} में सॉफ्ट-होल्ड स्लॉट उपलब्ध नहीं ({{resource}})।',
    CASE_NOT_FOUND: 'आपातकालीन केस {{case_id}} नहीं मिला।',
    HOSPITAL_NOT_FOUND: 'अस्पताल {{hospital_id}} नहीं मिला।',
    HANDSHAKE_UNCONFIRMED_TIMEOUT: 'अस्पताल का उत्तर समय समाप्त; अपुष्ट (Unconfirmed) चिह्नित।',
    ILLEGAL_STATE_TRANSITION: 'स्थिति {{state}} से यह क्रिया मान्य नहीं है।',
    OFFLINE_QUEUED: 'ऑफ़लाइन: कमांड कतार में जोड़ा गया और कनेक्शन पर सिंक होगा।',
  },
  mr: {
    HOLD_SLOT_CONFLICT: '{{hospital}} येथे सॉफ्ट-होल्ड स्लॉट उपलब्ध नाही ({{resource}}).',
    CASE_NOT_FOUND: 'आणीबाणी केस {{case_id}} सापडली नाही.',
    HOSPITAL_NOT_FOUND: 'रुग्णालय {{hospital_id}} सापडले नाही.',
    HANDSHAKE_UNCONFIRMED_TIMEOUT: 'रुग्णालयाचा प्रतिसाद वेळ संपला; अप्रमाणित (Unconfirmed) नोंद.',
    ILLEGAL_STATE_TRANSITION: 'स्थिती {{state}} मधून ही कृती शक्य नाही.',
    OFFLINE_QUEUED: 'ऑफलाइन: आदेश रांगेत ठेवला आहे आणि नेटवर्कवर सिंक होईल.',
  },
};

export function translateBackendReason(
  reasonCode: string | null | undefined,
  params: Record<string, unknown> | undefined,
  englishFallback: string,
): string {
  if (!reasonCode) return englishFallback;
  const lang = (i18next.language || 'en').slice(0, 2).toLowerCase();
  const table = REASON_TEMPLATES[lang] ?? REASON_TEMPLATES.en;
  let template = table[reasonCode] ?? REASON_TEMPLATES.en[reasonCode];
  if (!template) return englishFallback;

  if (params) {
    for (const [k, v] of Object.entries(params)) {
      template = template.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), String(v));
    }
  }
  return template;
}
