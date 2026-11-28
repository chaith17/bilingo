import type { LanguageCode } from '../types';

export interface LanguageOption {
  code: LanguageCode;
  nativeLabel: string;
  englishName: string;
  voicePromptHint: string;
}

export const LANGUAGES: LanguageOption[] = [
  {
    code: 'en',
    nativeLabel: 'English',
    englishName: 'English',
    voicePromptHint: 'Clear, warm, helpful Indian English voice',
  },
  {
    code: 'hi',
    nativeLabel: 'हिंदी',
    englishName: 'Hindi',
    voicePromptHint: 'Warm, natural everyday Hindi voice',
  },
  {
    code: 'te',
    nativeLabel: 'తెలుగు',
    englishName: 'Telugu',
    voicePromptHint: 'Warm, clear everyday Telugu voice',
  },
  {
    code: 'ta',
    nativeLabel: 'தமிழ்',
    englishName: 'Tamil',
    voicePromptHint: 'Warm, clear everyday Tamil voice',
  },
];

export function getLanguageOption(code: LanguageCode): LanguageOption {
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];
}

export const SCAM_SAFETY_NOTICE =
  'Never share OTPs. Pay only through the official app or website.';

export const PRIVACY_FOOTER_NOTICE =
  'Bills are processed in memory and never stored. Not legal or financial advice.';

export interface ScamCardMessage {
  quote: string;
  tag: string;
}

export interface HomeTranslations {
  hero_title: string;
  hero_body: string;
  upload_prompt: string;
  steps: [string, string, string, string, string];
  privacy: string;
  scam_messages: [
    ScamCardMessage,
    ScamCardMessage,
    ScamCardMessage,
    ScamCardMessage,
  ];
  scam_title: string;
  scam_body: string;
  verdict_placeholder: string;
  safety_rule: string;
}

export const HOME_TRANSLATIONS: Record<LanguageCode, HomeTranslations> = {
  en: {
    hero_title: 'Understand every rupee on your bill.',
    hero_body:
      'Snap an electricity, mobile, broadband or DTH bill. Bilingo checks it for errors, explains it in your language and helps you fix it.',
    upload_prompt: 'Drop bill or tap to upload',
    steps: [
      'Photo or PDF of any bill.',
      'Gemini pulls out every charge.',
      'Code catches wrong totals and repeats.',
      'In your language, read aloud.',
      'A complaint drafted, ready to send.',
    ],
    privacy: 'Bills stored. Processed in memory, then gone.',
    scam_messages: [
      { quote: 'Your power will be cut tonight. Pay now.', tag: 'Real?' },
      { quote: 'Your SIM will be blocked in 2 hours. Update KYC.', tag: 'Real?' },
      { quote: 'Refund of ₹1,499 pending. Share OTP to claim.', tag: 'Real?' },
      { quote: 'Unpaid DTH bill. Click this link to avoid a fine.', tag: 'Real?' },
    ],
    scam_title: 'Check payment & disconnection messages',
    scam_body:
      'Paste a suspicious electricity, SIM, or KYC message or upload a screenshot. Bilingo checks for urgency traps, personal phone numbers, fake links, and remote-app scams.',
    verdict_placeholder:
      'Paste any suspicious payment or power-cut SMS on the left, or load the sample scam message to see how Bilingo breaks down red flags.',
    safety_rule: 'Never share OTPs. Pay only through the official app or website.',
  },
  hi: {
    hero_title: 'अपने बिल का हर रुपया समझें।',
    hero_body:
      'बिजली, मोबाइल, ब्रॉडबैंड या DTH बिल की फ़ोटो लें। Bilingo उसमें गलतियाँ जाँचता है, आपकी भाषा में समझाता है और उन्हें ठीक करवाने में मदद करता है।',
    upload_prompt: 'बिल यहाँ डालें या अपलोड करने के लिए टैप करें',
    steps: [
      'किसी भी बिल की फ़ोटो या PDF।',
      'Gemini हर शुल्क निकालता है।',
      'कोड गलत टोटल और दोहराए गए शुल्क पकड़ता है।',
      'आपकी भाषा में, बोलकर सुनाया जाता है।',
      'शिकायत तैयार, भेजने के लिए।',
    ],
    privacy: 'बिल सेव होते हैं। मेमोरी में प्रोसेस, फिर हटा दिए जाते हैं।',
    scam_messages: [
      {
        quote: 'आज रात आपकी बिजली काट दी जाएगी। अभी भुगतान करें।',
        tag: 'सच में?',
      },
      {
        quote: '2 घंटे में आपका SIM ब्लॉक हो जाएगा। KYC अपडेट करें।',
        tag: 'सच में?',
      },
      {
        quote: '₹1,499 का रिफ़ंड बाकी है। पाने के लिए OTP बताएँ।',
        tag: 'सच में?',
      },
      {
        quote: 'DTH बिल बकाया है। जुर्माने से बचने के लिए इस लिंक पर क्लिक करें।',
        tag: 'सच में?',
      },
    ],
    scam_title: 'भुगतान और कनेक्शन काटने वाले मैसेज जाँचें',
    scam_body:
      'बिजली, SIM या KYC से जुड़ा कोई संदिग्ध मैसेज पेस्ट करें या स्क्रीनशॉट अपलोड करें। Bilingo जल्दबाज़ी के जाल, निजी फ़ोन नंबर, नकली लिंक और रिमोट-ऐप धोखाधड़ी की जाँच करता है।',
    verdict_placeholder:
      'बाईं ओर कोई भी संदिग्ध भुगतान या बिजली-कटौती वाला SMS पेस्ट करें, या सैंपल स्कैम मैसेज लोड करके देखें कि Bilingo खतरे के संकेत कैसे समझाता है।',
    safety_rule:
      'कभी भी OTP साझा न करें। भुगतान केवल आधिकारिक ऐप या वेबसाइट से करें।',
  },
  te: {
    hero_title: 'మీ బిల్లులోని ప్రతి రూపాయిని అర్థం చేసుకోండి.',
    hero_body:
      'విద్యుత్, మొబైల్, బ్రాడ్బ్యాండ్ లేదా DTH బిల్లు ఫోటో తీయండి. Bilingo దానిలో తప్పులను తనిఖీ చేసి, మీ భాషలో వివరించి, వాటిని సరిదిద్దడంలో సహాయపడుతుంది.',
    upload_prompt: 'బిల్లును ఇక్కడ వదలండి లేదా అప్లోడ్ చేయడానికి నొక్కండి',
    steps: [
      'ఏ బిల్లుదైనా ఫోటో లేదా PDF.',
      'Gemini ప్రతి ఛార్జీని గుర్తిస్తుంది.',
      'తప్పు మొత్తాలు, పునరావృత ఛార్జీలను కోడ్ పట్టుకుంటుంది.',
      'మీ భాషలో, చదివి వినిపిస్తుంది.',
      'ఫిర్యాదు సిద్ధం, పంపడానికి రెడీ.',
    ],
    privacy: 'బిల్లులు సేవ్ అవుతాయి. మెమరీలో ప్రాసెస్ చేసి, ఆ తర్వాత తొలగిస్తాం.',
    scam_messages: [
      {
        quote: 'ఈ రాత్రి మీ కరెంట్ కట్ అవుతుంది. ఇప్పుడే చెల్లించండి.',
        tag: 'నిజమేనా?',
      },
      {
        quote: '2 గంటల్లో మీ SIM బ్లాక్ అవుతుంది. KYC అప్డేట్ చేయండి.',
        tag: 'నిజమేనా?',
      },
      {
        quote: '₹1,499 రీఫండ్ పెండింగ్లో ఉంది. పొందడానికి OTP చెప్పండి.',
        tag: 'నిజమేనా?',
      },
      {
        quote: 'DTH బిల్లు బాకీ ఉంది. జరిమానా తప్పించుకోవడానికి ఈ లింక్ క్లిక్ చేయండి.',
        tag: 'నిజమేనా?',
      },
    ],
    scam_title: 'చెల్లింపు & కనెక్షన్ కట్ మెసేజ్లను తనిఖీ చేయండి',
    scam_body:
      'విద్యుత్, SIM లేదా KYC కి సంబంధించిన అనుమానాస్పద మెసేజ్ను పేస్ట్ చేయండి లేదా స్క్రీన్షాట్ అప్లోడ్ చేయండి. తొందరపెట్టే ఉచ్చులు, వ్యక్తిగత ఫోన్ నంబర్లు, నకిలీ లింకులు, రిమోట్-యాప్ మోసాలను Bilingo తనిఖీ చేస్తుంది.',
    verdict_placeholder:
      'ఎడమవైపు ఏదైనా అనుమానాస్పద చెల్లింపు లేదా కరెంట్-కట్ SMS పేస్ట్ చేయండి, లేదా నమూనా స్కామ్ మెసేజ్ను లోడ్ చేసి Bilingo ప్రమాద సంకేతాలను ఎలా వివరిస్తుందో చూడండి.',
    safety_rule:
      'OTP ని ఎప్పుడూ ఎవరితోనూ పంచుకోవద్దు. అధికారిక యాప్ లేదా వెబ్సైట్ ద్వారా మాత్రమే చెల్లించండి.',
  },
  ta: {
    hero_title: 'உங்கள் பில்லில் உள்ள ஒவ்வொரு ரூபாயையும் புரிந்துகொள்ளுங்கள்.',
    hero_body:
      'மின்சாரம், மொபைல், பிராட்பேண்ட் அல்லது DTH பில்லை புகைப்படம் எடுங்கள். Bilingo அதில் உள்ள பிழைகளைச் சரிபார்த்து, உங்கள் மொழியில் விளக்கி, அவற்றைச் சரிசெய்ய உதவுகிறது.',
    upload_prompt: 'பில்லை இங்கே இடுங்கள் அல்லது பதிவேற்ற தட்டுங்கள்',
    steps: [
      'எந்த பில்லின் புகைப்படம் அல்லது PDF.',
      'Gemini ஒவ்வொரு கட்டணத்தையும் பிரித்தெடுக்கிறது.',
      'தவறான மொத்தம் மற்றும் இரட்டைக் கட்டணங்களை கோட் கண்டறிகிறது.',
      'உங்கள் மொழியில், வாசித்துக் காட்டப்படும்.',
      'புகார் தயார், அனுப்பத் தயார்.',
    ],
    privacy: 'பில்கள் சேமிக்கப்படும். நினைவகத்தில் செயலாக்கி, பின் நீக்கப்படும்.',
    scam_messages: [
      {
        quote: 'இன்று இரவு உங்கள் மின்சாரம் துண்டிக்கப்படும். உடனே பணம் செலுத்துங்கள்.',
        tag: 'உண்மையா?',
      },
      {
        quote: '2 மணி நேரத்தில் உங்கள் SIM முடக்கப்படும். KYC-ஐ புதுப்பிக்கவும்.',
        tag: 'உண்மையா?',
      },
      {
        quote: '₹1,499 பணத்திருப்பம் நிலுவையில் உள்ளது. பெற OTP-ஐப் பகிருங்கள்.',
        tag: 'உண்மையா?',
      },
      {
        quote:
          'DTH பில் நிலுவையில் உள்ளது. அபராதத்தைத் தவிர்க்க இந்த லிங்கைக் கிளிக் செய்யுங்கள்.',
        tag: 'உண்மையா?',
      },
    ],
    scam_title: 'பணம் செலுத்துதல் & இணைப்புத் துண்டிப்பு செய்திகளைச் சரிபாருங்கள்',
    scam_body:
      'மின்சாரம், SIM அல்லது KYC தொடர்பான சந்தேகத்திற்குரிய செய்தியை ஒட்டுங்கள் அல்லது ஸ்கிரீன்ஷாட்டைப் பதிவேற்றுங்கள். அவசரப்படுத்தும் வலைகள், தனிப்பட்ட தொலைபேசி எண்கள், போலி லிங்குகள் மற்றும் ரிமோட்-ஆப் மோசடிகளை Bilingo சரிபார்க்கிறது.',
    verdict_placeholder:
      'இடதுபுறம் சந்தேகத்திற்குரிய பணம் செலுத்துதல் அல்லது மின்வெட்டு SMS-ஐ ஒட்டுங்கள், அல்லது மாதிரி மோசடி செய்தியை ஏற்றி, Bilingo ஆபத்து அறிகுறிகளை எப்படி விளக்குகிறது என்று பாருங்கள்.',
    safety_rule:
      'OTP-ஐ ஒருபோதும் பகிர வேண்டாம். அதிகாரப்பூர்வ ஆப் அல்லது இணையதளம் மூலம் மட்டுமே பணம் செலுத்துங்கள்.',
  },
};
