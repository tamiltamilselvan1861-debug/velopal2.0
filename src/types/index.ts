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

export type PaymentStatus = 'pending_verification' | 'approved' | 'rejected' | 'refund_processing' | 'refunded';
export type BookingTrackerStage =
  | 'requested'
  | 'partner_accepted'
  | 'confirmed'
  | 'on_the_way'
  | 'service_started'
  | 'completed';
export type SupportTicketCategory =
  | 'payment'
  | 'booking'
  | 'refund'
  | 'safety'
  | 'verification'
  | 'technical';
export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type PaymentDisplayCode =
  | 'PENDING_PAYMENT'
  | 'PAYMENT_VERIFICATION'
  | 'PAYMENT_SUCCESSFUL'
  | 'PAYMENT_FAILED'
  | 'PAYMENT_REFUND_PROCESSING'
  | 'PAYMENT_REFUNDED';
export type PaymentVerificationMethod = 'admin_manual_utr';
export type PaymentProviderId = 'manual_upi' | 'merchant_upi_gateway';
export type ReceiverVpaStatus =
  | 'unconfigured'
  | 'format_valid_unverified'
  | 'verified_merchant'
  | 'unsupported';
export type RefundStatus = 'requested' | 'approved' | 'refund_processing' | 'refunded' | 'rejected';
export type PayoutStatus = 'pending' | 'paid' | 'rejected';
export type SosStatus = 'active' | 'seen' | 'resolved';
export type NameMatchLevel = 'match' | 'partial' | 'mismatch';
export type NoShowStatus = 'none' | 'no_show_pending' | 'confirmed_no_show' | 'exception_approved';
export type PenaltyStatus = 'applied' | 'appealed' | 'waived';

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
  blockedCallers?: string[];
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
  activityBadges?: string[];
  verifiedBadges?: string[];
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
  idProofMimeType?: string;
  addressProofStorageType: 'storage' | 'firestore_inline';
  addressProofUrl?: string;
  addressProofMimeType?: string;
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
  platformFee: number;
  partnerEarning: number;
  fixedFee?: number;
  commissionPercentApplied?: number;
  platformFeeEnabledApplied?: boolean;
  status: BookingStatus;
  paymentStatus?: PaymentStatus;
  partnerDecision?: 'pending' | 'accepted' | 'declined';
  trackerStage?: BookingTrackerStage;
  onTheWayAt?: number;
  serviceStartedAt?: number;
  completedAt?: number;
  qrToken?: string;
  qrVerifiedAt?: number;
  qrVerifiedBy?: string;
  paymentAttempts: number;
  receiptId?: string;
  paidAt?: Timestamp | number | null;
  paymentMethod?: PaymentVerificationMethod;
  refunded?: boolean;
  refundTxnRef?: string;
  refundedAt?: Timestamp | number | null;
  cancellationReason?: string;
  cancelledBy?: 'customer' | 'partner' | 'admin';
  disputeFrozen?: boolean;
  disputeNote?: string;
  customerReviewed?: boolean;
  partnerReviewed?: boolean;
  arrivedCustomer?: boolean;
  arrivedPartner?: boolean;
  partnerCheckedInAt?: number;
  partnerCheckInLat?: number | null;
  partnerCheckInLng?: number | null;
  partnerCheckInVerified?: boolean;
  partnerCheckInDistanceMeters?: number | null;
  partnerCheckInLocationDenied?: boolean;
  noShowStatus?: NoShowStatus;
  noShowReason?: string;
  partnerExplanation?: string;
  noShowDetectedAt?: number;
  noShowResolvedAt?: number;
  exceptionApprovedReason?: string;
  reminder30Sent?: boolean;
  noShowPenaltyApplied?: boolean;
  refundProcessed?: boolean;
  customerArchived?: boolean;
  customerArchivedAt?: number;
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
  screenshotMimeType?: string;
  status: PaymentStatus;
  verificationMethod?: PaymentVerificationMethod;
  receiptId?: string;
  walletCredited?: boolean;
  refunded?: boolean;
  rejectionReason?: string;
  verificationNote?: string;
  verifiedByAdminAt?: number;
  submittedAt?: Timestamp | null;
  paidAt?: Timestamp | null;
  reviewedAt?: Timestamp | null;
}

export interface ReceiptRecord {
  id: string;
  bookingId: string;
  customerId: string;
  customerName: string;
  partnerId: string;
  partnerName: string;
  activity: ActivityId | string;
  outingDate: string;
  outingStartTime: string;
  durationHours: number;
  meetingPlace: string;
  city: string;
  district: string;
  amount: number;
  platformFee: number;
  partnerEarning: number;
  paymentStatus: 'PAID' | 'REFUNDED';
  transactionRef: string;
  verificationMethod: PaymentVerificationMethod;
  upiIdUsed?: string;
  issuedAtIso: string;
  createdAt?: Timestamp | null;
}

export interface WalletData {
  uid: string;
  availableBalance: number;
  pendingBalance: number;
  totalEarned: number;
  frozenBalance: number;
  penaltyDueBalance?: number;
  totalPenalties?: number;
  totalWithdrawn?: number;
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
  refundSource?: 'customer_cancel' | 'partner_noshow';
  refundTxnRef?: string;
  receiptId?: string;
  refundUtr?: string;
  adminNote?: string;
  confirmedTransfer?: boolean;
  refundConfirmedAt?: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PartnerPenalty {
  id: string;
  bookingId: string;
  partnerId: string;
  partnerName: string;
  customerId: string;
  customerName: string;
  amount: number;
  reason: string;
  status: PenaltyStatus;
  appealReason?: string;
  appealSubmittedAt?: Timestamp | null;
  resolvedNote?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PlatformAnnouncement {
  id: string;
  title: string;
  body: string;
  category: 'feature' | 'event' | 'announcement' | 'partner_update';
  targetDistrict?: string;
  sentCount?: number;
  createdBy?: string;
  createdAt?: Timestamp | null;
}

export type SystemMessageKey =
  | 'booking_requested'
  | 'payment_pending'
  | 'payment_confirmed'
  | 'booking_approved'
  | 'booking_cancelled'
  | 'booking_completed'
  | 'call_log';

export interface ChatMessage {
  id: string;
  bookingId: string;
  senderId: string;
  senderName: string;
  text: string;
  flagged?: boolean;
  isSystem?: boolean;
  systemKey?: SystemMessageKey;
  callMeta?: {
    callId: string;
    callType: 'audio' | 'video';
    outcome: 'completed' | 'missed' | 'declined' | 'cancelled';
    durationSeconds?: number;
  };
  createdAt?: Timestamp | null;
}

export type CallType = 'audio' | 'video';
export type CallStatus = 'ringing' | 'active' | 'ended' | 'declined' | 'missed' | 'cancelled';

export interface CallSession {
  id: string;
  bookingId: string;
  callerId: string;
  callerName: string;
  callerPhoto?: string;
  calleeId: string;
  calleeName: string;
  calleePhoto?: string;
  type: CallType;
  status: CallStatus;
  offer?: { type: 'offer'; sdp: string };
  answer?: { type: 'answer'; sdp: string };
  durationSeconds?: number;
  endedBy?: string;
  createdAt?: Timestamp | null;
  answeredAt?: Timestamp | null;
  endedAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Review {
  id: string;
  bookingId: string;
  fromUid: string;
  fromName: string;
  toUid: string;
  partnerName?: string;
  role: 'customer_to_partner' | 'partner_to_customer';
  rating: number;
  tags?: string[];
  comment: string;
  createdAt?: Timestamp | null;
}

export interface SupportTicket {
  id: string;
  userId: string;
  userName: string;
  userRole: UserMode;
  category: SupportTicketCategory;
  subject: string;
  bookingId?: string;
  status: SupportTicketStatus;
  screenshotUrl?: string;
  screenshotMimeType?: string;
  screenshotStorageType?: 'storage' | 'firestore_inline' | 'none';
  lastMessagePreview?: string;
  messageCount?: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SupportMessage {
  id: string;
  ticketId: string;
  senderId: string;
  senderName: string;
  senderRole: 'user' | 'admin';
  text: string;
  screenshotUrl?: string;
  screenshotMimeType?: string;
  createdAt?: Timestamp | null;
}

export interface QrVerificationRecord {
  bookingId: string;
  customerId: string;
  customerName: string;
  partnerId: string;
  partnerName: string;
  activity: string;
  date: string;
  startTime: string;
  durationHours: number;
  meetingPlace: string;
  qrToken: string;
  verifiedBy: string;
  verifiedAtMs: number;
  method: 'camera' | 'image' | 'manual';
  createdAt?: Timestamp | null;
}

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  body: string;
  type: 'booking' | 'payment' | 'partner' | 'approval' | 'fun' | 'sos' | 'refund' | 'chat' | 'call' | 'support' | 'system';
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
  | 'emergency_updated'
  | 'partner_application'
  | 'partner_profile_edited'
  | 'booking_created'
  | 'booking_status'
  | 'booking_cancelled'
  | 'payment_submitted'
  | 'payment_verified'
  | 'payout_requested'
  | 'refund_requested'
  | 'support_created'
  | 'sos_submitted';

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
  city?: string;
  district?: string;
  bookingId?: string;
  bookingSummary?: string;
  emergencyNote?: string;
  locationShared?: boolean;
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
  createdAtMs?: number;
  acknowledgedAt?: number;
  pushAttemptCount?: number;
  lastPushAtMs?: number;
  escalationEmailSentAt?: number;
  adminResponse?: string;
  adminRespondedAt?: number;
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
  payeeName?: string;
  merchantCode?: string;
  paymentProvider?: PaymentProviderId;
  receiverVpaStatus?: ReceiverVpaStatus;
  vpaVerifiedAt?: string;
  vpaLastError?: string;
  minRate: number;
  maxRate: number;
  commissionPercent: number;
  fixedPlatformFee?: number;
  platformFeeEnabled?: boolean;
  noShowGraceMinutes?: number;
  noShowPenaltyAmount?: number;
  upiChangeLog: Array<{ upiId: string; payeeName?: string; merchantCode?: string; changedAt: string }>;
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

export type PostCategory = 'looking_for_pal' | 'free_weekend' | 'general';
export type PostFilterId = 'all' | 'my_city' | 'looking_for_pal' | 'free_weekend' | 'my_posts';

export interface CommunityPost {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto?: string;
  authorVerified?: boolean;
  district: string;
  city: string;
  category: PostCategory;
  title: string;
  body: string;
  commentCount: number;
  reportCount?: number;
  removedByAdmin?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PostComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorPhoto?: string;
  authorVerified?: boolean;
  text: string;
  createdAtMs: number;
}

export interface PostReportItem {
  id: string;
  postId: string;
  postTitle: string;
  postAuthorId: string;
  postAuthorName: string;
  reporterId: string;
  reporterName: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAtMs: number;
}

export type AppTab = 'home' | 'search' | 'bookings' | 'chat' | 'profile';

export type SubPage =
  | null
  | 'posts'
  | 'notifications'
  | 'receipts'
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
  | 'support'
  | 'admin_dashboard'
  | 'admin_analytics'
  | 'admin_verifications'
  | 'admin_payments'
  | 'admin_receipts'
  | 'admin_payouts'
  | 'admin_refunds'
  | 'admin_reviews'
  | 'admin_posts'
  | 'admin_support'
  | 'admin_qr_history'
  | 'admin_no_shows'
  | 'admin_bookings'
  | 'admin_users'
  | 'admin_profile_activity'
  | 'admin_notifications'
  | 'admin_sos_reports'
  | 'admin_active_meets'
  | 'admin_health'
  | 'admin_errors'
  | 'admin_self_check'
  | 'admin_settings';
