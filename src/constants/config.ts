export const BRAND_NAME = 'VeloPal';
export const AGENCY_LINE = 'Powered by Velo Agency';
export const TAGLINE = 'Good vibes. Good company.';
export const APP_VERSION = 'v1.0.0';
export const LOGO_URL = '/assets/aistudio/image_d412ec84.png';
export const COMMISSION_RATE = 0.15;
export const PARTNER_SHARE_RATE = 0.85;
export const ENABLE_PHONE_LOGIN = false;
export const TERMS_VERSION = '1.0.0';
export const DEFAULT_MIN_RATE = 200;
export const DEFAULT_MAX_RATE = 5000;
export const BOOKING_RATE_LIMIT_PER_HOUR = 10;
export const PAYMENT_SUBMISSIONS_LIMIT = 5;
export const MIN_ACCOUNT_AGE_MS = 10 * 60 * 1000; // 10 minutes
export const LIVENESS_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes

import { ENV_CONFIG, getEnvAuditList, isMissingOrPlaceholder } from './env';

export const ENV = ENV_CONFIG;

export function isPlaceholderValue(val: string): boolean {
  return isMissingOrPlaceholder(val);
}

export function getMissingEnvWarnings(): string[] {
  return getEnvAuditList()
    .filter((item) => item.status === 'missing')
    .map((item) => `${item.key} is missing or still a placeholder. ${item.fixHint}`);
}

export type ActivityId = 'coffee' | 'walks' | 'movies' | 'events' | 'language' | 'travel';

export interface ActivityMeta {
  id: ActivityId;
  label: string;
  shortLabel: string;
  tagline: string;
  accent: string;
}

export const ACTIVITIES: ActivityMeta[] = [
  { id: 'coffee', label: 'Coffee Chat', shortLabel: 'Coffee', tagline: 'Good brew, easy convo', accent: 'from-amber-400 to-orange-500' },
  { id: 'walks', label: 'City Walks', shortLabel: 'Walks', tagline: 'Explore streets & spots', accent: 'from-cyan-400 to-blue-500' },
  { id: 'movies', label: 'Movies', shortLabel: 'Movies', tagline: 'Popcorn buddy, zero awkwardness', accent: 'from-fuchsia-500 to-violet-600' },
  { id: 'events', label: 'Event Plus-One', shortLabel: 'Events', tagline: 'Weddings, gigs & fests', accent: 'from-pink-500 to-rose-500' },
  { id: 'language', label: 'Language Practice', shortLabel: 'Language', tagline: 'Tamil, English & chill', accent: 'from-emerald-400 to-teal-500' },
  { id: 'travel', label: 'Travel Buddy', shortLabel: 'Travel', tagline: 'Day trips across TN', accent: 'from-indigo-400 to-purple-500' },
];

export const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export const LANGUAGES = ['Tamil', 'English', 'Hindi', 'Malayalam', 'Telugu', 'Kannada'] as const;

export const TICKER_ITEMS = [
  'VERIFIED PALS',
  'PUBLIC PLACES ONLY',
  'GOOD VIBES',
  '18+ STRICTLY PLATONIC',
  'TAMIL NADU ONLY',
];

export const TERMS_SECTIONS = [
  {
    title: '1. Strictly Platonic & 18+ Only',
    body: `${BRAND_NAME} connects verified adults (18+) exclusively for platonic social companionship such as coffee chats, city walks, movies, event plus-ones, language practice, and daytime travel buddy outings. Dating, romantic, intimate, or sexual services are strictly prohibited.`,
  },
  {
    title: '2. Public Places Only',
    body: 'All meets must take place in safe, well-lit public venues (cafes, malls, beaches, parks, museums, theaters, or event halls). Inviting or pressuring anyone to meet at a private residence, hotel room, or secluded location results in immediate suspension.',
  },
  {
    title: '3. Platform Commission & Payments',
    body: 'All bookings are paid in advance through the platform UPI flow. VeloPal retains a 15% service fee and releases 85% to the verified partner wallet after completion and the dispute safety hold. Off-platform payments or soliciting direct transfers are strictly forbidden.',
  },
  {
    title: '4. Zero Tolerance for Harassment',
    body: 'Harassment, hate speech, intimidation, unwanted physical contact, filming without consent, or abusive chat messages lead to permanent account bans and payout freezes pending investigation.',
  },
  {
    title: '5. Verification, Live Tracking & SOS Consent',
    body: 'Partners consent to identity proof, address proof, and live 6-digit selfie video verification. During active meets, both parties may opt into live GPS trip tracking (data is overwritten and deleted within 24 hours). Pressing and holding SOS immediately shares live coordinates with the Admin and emergency contact.',
  },
  {
    title: '6. Cancellation & Refund Policy',
    body: 'Free full refund if cancelled more than 24 hours before the meet start time. 50% refund if cancelled within 24 hours of start. No refund after the meet has started unless Admin approves a documented safety case. If a partner cancels or is revoked, the customer receives a full refund request.',
  },
  {
    title: '7. Account Suspension & Enforcement',
    body: 'Violating any rule allows VeloPal to revoke partner approval, remove listings immediately, freeze pending payouts during disputes, and permanently block accounts.',
  },
];

export const PRIVACY_NOTICE_SECTIONS = [
  {
    title: 'Identity & Address Proofs',
    body: 'Collected solely to verify 18+ identity and prevent impersonation. Mask the first 8 digits of your Aadhaar before uploading. Stored privately so only you and the Admin can review them. Verification files are scheduled for deletion 30 days after review.',
  },
  {
    title: 'Live Selfie Verification Video',
    body: 'Your short liveness video reading a random 6-digit code confirms you are a real person. Never displayed to customers or other users.',
  },
  {
    title: 'Location & SOS Telemetry',
    body: 'Trip tracking is opt-in and runs only from 30 minutes before to 30 minutes after your meet. Coordinates are overwritten in real time (no history kept) and cleared within 24 hours. SOS location is captured only when you hold the SOS button for 2 seconds.',
  },
  {
    title: 'Payout UPI Details',
    body: 'Visible only to the partner and Admin for payouts and name-match checks. Every change is logged (last 5 changes).',
  },
];

export const VERIFIED_ACTIVITY_BADGES = [
  'Board Game Expert',
  'Coffee Connoisseur',
  'Museum Buddy',
  'Foodie Guide',
  'Movie Buff',
  'Heritage Explorer',
  'Language Mentor',
  'Event Wingmate',
] as const;

export type VerifiedActivityBadge = (typeof VERIFIED_ACTIVITY_BADGES)[number];

export const BOOKING_TRACKER_STEPS = [
  { id: 'requested', label: 'Booking Requested', shortLabel: 'Requested' },
  { id: 'partner_accepted', label: 'Partner Accepted', shortLabel: 'Accepted' },
  { id: 'confirmed', label: 'Booking Confirmed', shortLabel: 'Confirmed' },
  { id: 'on_the_way', label: 'Partner On the Way', shortLabel: 'On the Way' },
  { id: 'service_started', label: 'Service Started', shortLabel: 'Started' },
  { id: 'completed', label: 'Completed', shortLabel: 'Completed' },
] as const;

export const SUPPORT_CATEGORIES = [
  { id: 'payment', label: 'Payment & UTR Verification' },
  { id: 'booking', label: 'Booking & Schedule Issue' },
  { id: 'refund', label: 'Cancellation & Refund' },
  { id: 'safety', label: 'Safety & Conduct Report' },
  { id: 'verification', label: 'Partner Verification / Profile' },
  { id: 'technical', label: 'App Bug or Technical Help' },
] as const;

