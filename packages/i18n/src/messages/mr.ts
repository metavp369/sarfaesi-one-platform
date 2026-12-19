import type { Messages } from './en.js';

// Draft translations. Native-speaker and legal review required before launch.
export const mr: Messages = {
  common: {
    appName: 'SARFAESI ONE',
    tagline: 'व्यवहारापूर्वी पारदर्शकता',
    positioning: 'भारताचे संकटग्रस्त मालमत्ता इंटेलिजन्स नेटवर्क',
    signIn: 'साइन इन करा',
    signOut: 'साइन आउट करा',
    register: 'खाते तयार करा',
    continue: 'पुढे चला',
    loading: 'लोड होत आहे…',
    language: 'भाषा',
  },
  nav: {
    auctions: 'लिलाव शोध',
    borrowers: 'कर्जदारांसाठी',
    investors: 'गुंतवणूकदारांसाठी',
    professionals: 'व्यावसायिकांसाठी',
    institutions: 'बँका आणि ARC साठी',
    knowledge: 'ज्ञान केंद्र',
  },
  home: {
    heroTitle: 'प्रत्येक संकटग्रस्त मालमत्तेच्या माहितीचा पारदर्शक मागोवा असायला हवा',
    heroBody:
      'संपूर्ण भारतातील बँक लिलाव मालमत्ता शोधा, SARFAESI प्रक्रिया समजून घ्या आणि बोली लावण्यापूर्वी पुरावे तपासा.',
    searchPlaceholder: 'शहर, परिसर, बँक किंवा मालमत्ता ID ने शोधा',
    borrowerCta: 'बँकेची नोटीस मिळाली? ती समजून घ्या',
    investorCta: 'आगामी लिलाव पहा',
  },
  auth: {
    mobileLabel: 'मोबाइल नंबर',
    otpLabel: '{mobile} वर पाठवलेला 6 अंकी OTP टाका',
    otpSent: 'आम्ही {mobile} वर OTP पाठवला आहे. तो {minutes} मिनिटांत कालबाह्य होईल.',
    consentAccount: 'मी गोपनीयता सूचना वाचली आहे आणि खाते तयार करण्यास संमती देतो/देते.',
    consentAi: 'वैयक्तिक तपशील लपवल्यानंतर, मी अपलोड केलेल्या कागदपत्रांच्या AI विश्लेषणास परवानगी द्या.',
  },
  dashboard: {
    buyerTitle: 'गुंतवणूकदार डॅशबोर्ड',
    borrowerTitle: 'माझी कर्ज प्रकरणे',
    professionalTitle: 'असाइनमेंट्स',
    enterpriseTitle: 'संस्थेचा आढावा',
    comingSoon: 'हा भाग तयार होत आहे.',
  },
  verification: {
    verified: 'सत्यापित',
    pending_review: 'पुनरावलोकन प्रलंबित',
    unverified: 'असत्यापित',
    rejected: 'नाकारले',
    disputed: 'विवादित',
  },
  legal: {
    notLegalAdvice:
      'ही सामान्य माहिती आहे, कायदेशीर सल्ला नाही. आपल्या प्रकरणासाठी पात्र वकिलांचा सल्ला घ्या.',
  },
};
