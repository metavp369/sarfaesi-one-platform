import type { Messages } from './en.js';

// Draft translations. Native-speaker and legal review required before launch.
export const hi: Messages = {
  common: {
    appName: 'SARFAESI ONE',
    tagline: 'लेन-देन से पहले पारदर्शिता',
    positioning: 'भारत का संकटग्रस्त संपत्ति इंटेलिजेंस नेटवर्क',
    signIn: 'साइन इन करें',
    signOut: 'साइन आउट करें',
    register: 'खाता बनाएं',
    continue: 'आगे बढ़ें',
    loading: 'लोड हो रहा है…',
    language: 'भाषा',
  },
  nav: {
    auctions: 'नीलामी खोज',
    borrowers: 'उधारकर्ताओं के लिए',
    investors: 'निवेशकों के लिए',
    professionals: 'पेशेवरों के लिए',
    institutions: 'बैंकों और ARC के लिए',
    knowledge: 'ज्ञान केंद्र',
  },
  home: {
    heroTitle: 'हर संकटग्रस्त संपत्ति की जानकारी का पारदर्शी रिकॉर्ड होना चाहिए',
    heroBody:
      'पूरे भारत में बैंक नीलामी संपत्तियाँ खोजें, SARFAESI प्रक्रिया को समझें, और बोली लगाने से पहले साक्ष्य जाँचें।',
    searchPlaceholder: 'शहर, इलाका, बैंक या एसेट ID से खोजें',
    borrowerCta: 'बैंक नोटिस मिला है? उसे समझें',
    investorCta: 'आगामी नीलामियाँ देखें',
  },
  auth: {
    mobileLabel: 'मोबाइल नंबर',
    otpLabel: '{mobile} पर भेजा गया 6 अंकों का OTP दर्ज करें',
    otpSent: 'हमने {mobile} पर OTP भेजा है। यह {minutes} मिनट में समाप्त हो जाएगा।',
    consentAccount: 'मैंने गोपनीयता सूचना पढ़ ली है और खाता बनाने के लिए सहमत हूँ।',
    consentAi: 'व्यक्तिगत विवरण छिपाने के बाद, मेरे अपलोड किए गए दस्तावेज़ों के AI विश्लेषण की अनुमति दें।',
  },
  dashboard: {
    buyerTitle: 'निवेशक डैशबोर्ड',
    borrowerTitle: 'मेरे ऋण मामले',
    professionalTitle: 'असाइनमेंट',
    enterpriseTitle: 'संस्थान का अवलोकन',
    comingSoon: 'यह भाग अभी बनाया जा रहा है।',
  },
  verification: {
    verified: 'सत्यापित',
    pending_review: 'समीक्षा लंबित',
    unverified: 'असत्यापित',
    rejected: 'अस्वीकृत',
    disputed: 'विवादित',
  },
  legal: {
    notLegalAdvice:
      'यह सामान्य जानकारी है, कानूनी सलाह नहीं। अपने मामले के लिए किसी योग्य अधिवक्ता से परामर्श करें।',
  },
};
