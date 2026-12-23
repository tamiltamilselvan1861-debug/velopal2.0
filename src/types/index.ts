import type { Timestamp } from 'firebase/firestore';
import type { ActivityId } from '../constants/config';

export type UserMode = 'customer' | 'partner';
export type PartnerVerificationStatus = 'not_submitted' | 'pending' | 'rejected' | 'approved';

export type BookingStatus =
  | 'requested'
  | 'payment_pending_verification'
  | 'payment_failed'
  | 'confirmed'
  | 'partner_declined'
  | 'completed'
  | 'cancelled'
  | 'disputed';

export type PaymentStatus = 'pending_verification' | 'approved' | 'rejected';
export type RefundStatus = 'requested' | 'approved' | 'refunded' | 'rejected';
export type PayoutStatus = 'pending' | 'paid' | 'rejected';
export type SosStatus = 'active' | 'seen' | 'resolved';
export type NameMatchLevel = 'match' | 'partial' | 'mismatch';

export interface EmergencyContact {
  name: string;
  phone: string;
  relation: string;
}

export type SoundTuneId = 'pop-pop-ding' | 'sparkle' | 'soft-bell';
export type PreferredLanguage = 'en' | 'ta';

export interface NotificationPrefs {
  bookings: boolean;
  payments: boolean;
  partner: boolean;
  chat: boolean;
  reminders: boolean;
  nearbyPartners?: boolean;
  locationBased?: boolean;
  nearbyRadiusKm?: number;
  funUpdates?: boolean;
  maxDailySmart?: number;
  quietHoursEnabled: boolean;
  quietStart: string; // HH:mm e.g. "22:00"
  quietEnd: string;   // HH:mm e.g. "07:00"
}

export interface SoundPrefs {
  enabled: boolean;
  volume: number; // 0..1
  tune: SoundTuneId;
  vibrate: boolean;
}

export interface DeviceToken {
  token: string;
  platform: 'android' | 'ios' | 'desktop' | 'web';
  createdAt?: Timestamp | null;
  lastSeen?: Timestamp | null;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL: string;
  photoThumb?: string;
  phone?: string;
  phoneHash?: string;
  dob?: string; // YYYY-MM-DD
  gender?: string;
  bio?: string;
  languages?: string[];
  interests?: string[];
  preferredLanguage?: PreferredLanguage;
  district?: string;
  city?: string;
  approxLat?: number;
  approxLng?: number;
  locationUpdatedAt?: Timestamp | null;
  lastActiveAt?: Timestamp | null;
  is18Confirmed: boolean;
  termsAcceptedVersion?: string;
  termsAcceptedAt?: Timestamp | null;
  partnerStatus: PartnerVerificationStatus;
  verifiedName?: string;
  blocked?: boolean;
  blockedReason?: string;
  emergencyContact?: EmergencyContact;
  notificationPrefs?: NotificationPrefs;
  soundPrefs?: SoundPrefs;
  ratingAvg?: number;
  ratingCount?: number;
  flaggedLowRating?: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface UserPrivateInfo {
  uid: string;
  email: string;
  phone?: string;
  address?: string;
  pincode?: string;
  payoutUpiId?: string;
  payoutUpiHolderName?: string;
  payoutUpiUpdatedAt?: Timestamp | null;
  payoutUpiMatch?: NameMatchLevel;
  payoutUpiHistory?: Array<{
    upiId: string;
    holderName: string;
    changedAt: string;
  }>;
  updatedAt?: Timestamp | null;
}

export interface PartnerListing {
  uid: string;
  displayName: string;
  verifiedName?: string;
  district: string;
  city: string;
  area: string;
  headline: string;
  bio: string;
  languages: string[];
  interests: string[];
  activities: ActivityId[];
  availabilityDays: string[];
  available: boolean;
  approved: boolean;
  hourlyRate: number;
  photoUrl?: string;
  thumbDataUrl?: string; // 120x120 < 8KB thumbnail (full 600x600 kept in partner_photos/{uid})
  ratingAvg: number;
  ratingCount: number;
  completedMeets: number;
  updatedAt?: Timestamp | null;
}

export interface PartnerVerificationRecord {
  uid: string;
  applicantName: string;
  status: PartnerVerificationStatus;
  termsVersion: string;
  termsAcceptedAt?: Timestamp | null;
  livenessCode: string;
  livenessCreatedAt?: Timestamp | null;
  livenessExpiresAt?: Timestamp | null;
  livenessUsed: boolean;
  videoUploadedAt?: Timestamp | null;
  videoStorageType: 'storage' | 'firestore_chunks';
  videoUrl?: string;
  videoChunkCount?: number;
  videoMimeType?: string;
  idProofStorageType: 'storage' | 'firestore_inline';
  idProofUrl?: string;
  addressProofStorageType: 'storage' | 'firestore_inline';
  addressProofUrl?: string;
  fullAddress: string;
  district: string;
  city: string;
  pincode: string;
  rejectionReason?: string;
  verifiedName?: string;
  reviewedAt?: Timestamp | null;
  checklist?: {
    faceMatchesId: boolean;
    saidCorrectNumber: boolean;
    nameMatchesId: boolean;
    addressClear: boolean;
  };
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Booking {
  id: string;
  customerId: string;
  customerName: string;
  customerPhoto?: string;
  partnerId: string;
  partnerName: string;
  partnerPhoto?: string;
  partnerVerified?: boolean;
  district: string;
  city: string;
  activity: ActivityId;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  durationHours: number; // 0.5 steps
  meetingPlace: string;
  meetingLat?: number;
  meetingLng?: number;
  notes?: string;
  // Snapshot pricing (immutable after creation)
  hourlyRate: number;
  amount: number;
  platformFee: number; // 15%
  partnerEarning: number; // 85%
  status: BookingStatus;
  partnerDecision?: 'pending' | 'accepted' | 'declined';
  paymentAttempts: number;
  cancellationReason?: string;
  cancelledBy?: 'customer' | 'partner' | 'admin';
  disputeFrozen?: boolean;
  disputeNote?: string;
  customerReviewed?: boolean;
  partnerReviewed?: boolean;
  arrivedCustomer?: boolean;
  arrivedPartner?: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PaymentRecord {
  bookingId: string;
  customerId: string;
  customerName: string;
  partnerId: string;
  partnerName: string;
  amount: number;
  platformFee: number;
  partnerEarning: number;
  upiIdUsed: string;
  utrNumber: string;
  screenshotStorageType?: 'storage' | 'firestore_inline' | 'none';
  screenshotUrl?: string;
  status: PaymentStatus;
  rejectionReason?: string;
  submittedAt?: Timestamp | null;
  reviewedAt?: Timestamp | null;
}

export interface WalletData {
  uid: string;
  availableBalance: number;
  pendingBalance: number;
  totalEarned: number;
  frozenBalance: number;
  updatedAt?: Timestamp | null;
}

export interface PayoutRequest {
  id: string;
  partnerId: string;
  partnerName: string;
  verifiedName?: string;
  amount: number;
  upiId: string;
  upiHolderName: string;
  nameMatch?: NameMatchLevel;
  status: PayoutStatus;
  utrNumber?: string;
  adminNote?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface RefundRecord {
  id: string;
  bookingId: string;
  customerId: string;
  customerName: string;
  partnerId: string;
  amountPaid: number;
  refundAmount: number;
  refundPercent: number;
  reason: string;
  status: RefundStatus;
  refundUtr?: string;
  adminNote?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ChatMessage {
  id: string;
  bookingId: string;
  senderId: string;
  senderName: string;
  text: string;
  flagged?: boolean;
  createdAt?: Timestamp | null;
}

export interface Review {
  id: string;
  bookingId: string;
  fromUid: string;
  fromName: string;
  toUid: string;
  role: 'customer_to_partner' | 'partner_to_customer';
  rating: number;
  comment: string;
  createdAt?: Timestamp | null;
}

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  body: string;
  type: 'booking' | 'payment' | 'partner' | 'sos' | 'refund' | 'chat' | 'system';
  targetScreen?: string;
  targetId?: string;
  read: boolean;
  createdAt?: Timestamp | null;
}

export type ProfileActivityEventType =
  | 'profile_created'
  | 'profile_completed'
  | 'profile_updated'
  | 'photo_changed'
  | 'languages_updated'
  | 'interests_updated'
  | 'emergency_updated';

export interface AdminProfileActivityEvent {
  id: string;
  userId: string;
  displayName: string;
  photoURL?: string;
  photoThumb?: string;
  eventType: ProfileActivityEventType;
  title: string;
  summary: string;
  changedFields: string[];
  completionPercent: number;
  completionMissing: string[];
  district?: string;
  city?: string;
  locationPermitted: boolean;
  approxLat?: number | null;
  approxLng?: number | null;
  languages?: string[];
  interests?: string[];
  emergencyContact?: EmergencyContact | null;
  accountCreatedAt?: Timestamp | null;
  profileUpdatedAt?: Timestamp | null;
  dedupKey: string;
  read: boolean;
  source: 'backend' | 'client';
  createdAt?: Timestamp | null;
}

export interface SosAlert {
  id: string;
  userId: string;
  name: string;
  verifiedName?: string;
  role: UserMode;
  phone?: string;
  photoURL?: string;
  verified?: boolean;
  bookingId?: string;
  bookingSummary?: string;
  emergencyContact?: EmergencyContact;
  payoutUpiId?: string;
  payoutUpiHolderName?: string;
  payoutUpiMatch?: NameMatchLevel;
  lat: number | null;
  lng: number | null;
  trail: Array<{ lat: number; lng: number; ts: number }>;
  locationDenied?: boolean;
  lastLocationAt?: number;
  status: SosStatus;
  resolvedNote?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface LiveTrip {
  bookingId: string;
  customerId: string;
  partnerId: string;
  meetingPlace: string;
  meetingLat: number;
  meetingLng: number;
  customerPos?: { lat: number; lng: number; ts: number } | null;
  partnerPos?: { lat: number; lng: number; ts: number } | null;
  active: boolean;
  expiresAt: number;
  updatedAt?: Timestamp | null;
}

export interface SafetyReport {
  id: string;
  bookingId?: string;
  reporterId: string;
  reporterName: string;
  targetUid: string;
  reason: string;
  status: 'open' | 'investigating' | 'resolved';
  adminNote?: string;
  createdAt?: Timestamp | null;
}

export interface AppSettings {
  upiId: string;
  minRate: number;
  maxRate: number;
  commissionPercent: number;
  upiChangeLog: Array<{ upiId: string; changedAt: string }>;
  adminOnlineAt?: number;
  updatedAt?: Timestamp | null;
}

export interface ErrorLog {
  id?: string;
  message: string;
  source: string;
  screen?: string;
  createdAt?: Timestamp | null;
}

export type AppTab = 'home' | 'search' | 'bookings' | 'chat' | 'profile';

export type SubPage =
  | null
  | 'notifications'
  | 'terms'
  | 'emergency'
  | 'settings'
  | 'privacy'
  | 'permissions'
  | 'profile_edit'
  | 'partner_verification'
  | 'partner_dashboard'
  | 'partner_listing'
  | 'partner_wallet'
  | 'live_tracking'
  | 'admin_dashboard'
  | 'admin_verifications'
  | 'admin_payments'
  | 'admin_payouts'
  | 'admin_refunds'
  | 'admin_bookings'
  | 'admin_users'
  | 'admin_profile_activity'
  | 'admin_sos_reports'
  | 'admin_active_meets'
  | 'admin_health'
  | 'admin_errors'
  | 'admin_self_check'
  | 'admin_settings';
