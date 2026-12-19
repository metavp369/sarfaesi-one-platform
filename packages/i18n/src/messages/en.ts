/** English is the reference catalogue: every other locale must match its keys. */
export const en = {
  common: {
    appName: 'SARFAESI ONE',
    tagline: 'Transparency Before Transaction',
    positioning: "India's Distressed Asset Intelligence Network",
    signIn: 'Sign in',
    signOut: 'Sign out',
    register: 'Create account',
    continue: 'Continue',
    loading: 'Loading…',
    language: 'Language',
  },
  nav: {
    auctions: 'Auction search',
    borrowers: 'For borrowers',
    investors: 'For investors',
    professionals: 'For professionals',
    institutions: 'For banks and ARCs',
    knowledge: 'Knowledge centre',
  },
  home: {
    heroTitle: 'Every distressed asset deserves a transparent information trail',
    heroBody:
      'Search bank auction properties across India, understand the SARFAESI process, and check the evidence before you bid.',
    searchPlaceholder: 'Search by city, locality, bank or asset ID',
    borrowerCta: 'Received a bank notice? Understand it',
    investorCta: 'Explore upcoming auctions',
  },
  auth: {
    mobileLabel: 'Mobile number',
    otpLabel: 'Enter the 6-digit OTP sent to {mobile}',
    otpSent: 'We sent an OTP to {mobile}. It expires in {minutes} minutes.',
    consentAccount: 'I have read the privacy notice and agree to create an account.',
    consentAi: 'Allow AI analysis of documents I upload, after personal details are masked.',
  },
  dashboard: {
    buyerTitle: 'Investor dashboard',
    borrowerTitle: 'My loan cases',
    professionalTitle: 'Assignments',
    enterpriseTitle: 'Institution overview',
    comingSoon: 'This area is being built.',
  },
  verification: {
    verified: 'Verified',
    pending_review: 'Pending review',
    unverified: 'Unverified',
    rejected: 'Rejected',
    disputed: 'Disputed',
  },
  legal: {
    notLegalAdvice:
      'This is general information, not legal advice. Consult a qualified advocate about your case.',
  },
} as const;

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };
export type Messages = Widen<typeof en>;
