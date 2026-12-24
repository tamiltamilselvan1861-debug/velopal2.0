import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBookingBreakdown,
  matchNames,
  sanitizeChatMessage,
  calculateRefundTier,
  isValidUpiId,
  isValidUtr,
  isValidPincode,
  generateLivenessCode,
  checkTimeOverlap,
  haversineDistanceMeters,
  buildUpiDeepLink,
  isAccountOldEnough,
  normalizePlatformFeeConfig,
  formatPlatformFeeLabel,
  validateBookingRequest,
  computePlatformFeeLedger,
  HONEST_BROWSER_ALARM_NOTICE,
  IOS_PUSH_SOUND_NOTICE,
  SOS_ESCALATION_SECONDS,
  SOS_PUSH_MAX_REPEATS,
  SOS_PUSH_REPEAT_INTERVAL_MS,
  getSosEscalationState,
  buildSosPushPayloadSpec,
  shouldRepeatSosPush,
} from './logic';
import { buildProfileActivityTitle, resolveAdminActivitySubPage } from '../lib/profileActivity';
import { ALL_TN_DISTRICT_NAMES, getCitiesForDistrict } from '../constants/tamilNadu';

test('computeBookingBreakdown calculates 30-min steps and 15/85 split accurately', () => {
  const halfHr = computeBookingBreakdown(600, 0.5);
  assert.equal(halfHr.amount, 300);
  assert.equal(halfHr.platformFee, 45);
  assert.equal(halfHr.partnerEarning, 255);
  assert.equal(halfHr.summaryText, '₹600/hr × 0.5 hr = ₹300');

  const twoHr = computeBookingBreakdown(500, 2);
  assert.equal(twoHr.amount, 1000);
  assert.equal(twoHr.platformFee, 150);
  assert.equal(twoHr.partnerEarning, 850);
});

test('matchNames handles exact, partial, reordered, and mismatched names', () => {
  assert.equal(matchNames('Arun Kumar', 'Arun Kumar'), 'match');
  assert.equal(matchNames('Arun Kumar', 'Kumar Arun'), 'match');
  assert.equal(matchNames('Arun Kumar S', 'Arun'), 'partial');
  assert.equal(matchNames('Arun Kumar', 'Priya Devi'), 'mismatch');
  assert.equal(matchNames('', 'Priya Devi'), 'mismatch');
});

test('sanitizeChatMessage masks phone numbers and flags banned phrases', () => {
  const withPhone = sanitizeChatMessage('Call me at 98765 43210 please');
  assert.equal(withPhone.hadPhone, true);
  assert.ok(withPhone.text.includes('[number hidden]'));
  assert.equal(withPhone.hadBannedTerm, false);

  const banned = sanitizeChatMessage('Let us meet at my private flat');
  assert.equal(banned.hadBannedTerm, true);

  const clean = sanitizeChatMessage('See you at Starbucks Anna Nagar at 5pm!');
  assert.equal(clean.hadPhone, false);
  assert.equal(clean.hadBannedTerm, false);
});

test('calculateRefundTier enforces cancellation policy accurately', () => {
  const now = Date.now();
  const in48h = now + 48 * 60 * 60 * 1000;
  const in12h = now + 12 * 60 * 60 * 1000;
  const past = now - 60 * 60 * 1000;

  assert.equal(calculateRefundTier(1000, in48h, now, 'customer').refundPercent, 100);
  assert.equal(calculateRefundTier(1000, in12h, now, 'customer').refundPercent, 50);
  assert.equal(calculateRefundTier(1000, in12h, now, 'customer').refundAmount, 500);
  assert.equal(calculateRefundTier(1000, past, now, 'customer').refundPercent, 0);
  assert.equal(calculateRefundTier(1000, past, now, 'partner').refundPercent, 100);
});

test('validators check UPI, UTR, Tamil Nadu pincode, and liveness code', () => {
  assert.equal(isValidUpiId('arun.k@okaxis'), true);
  assert.equal(isValidUpiId('not-a-upi'), false);

  assert.equal(isValidUtr('412345678901'), true);
  assert.equal(isValidUtr('12345'), false);

  assert.equal(isValidPincode('600040'), true);
  assert.equal(isValidPincode('110001'), false);

  const code = generateLivenessCode();
  assert.match(code, /^\d{6}$/);
});

test('overlap detection, distance, UPI deep link, and account age', () => {
  assert.equal(checkTimeOverlap('14:00', 1.5, '15:00', 1), true);
  assert.equal(checkTimeOverlap('14:00', 1, '15:00', 1), false);

  const dist = haversineDistanceMeters(13.0827, 80.2707, 13.0827, 80.2707);
  assert.equal(dist, 0);

  const link = buildUpiDeepLink({ upiId: 'velopal@okaxis', payeeName: 'VeloPal Agency', amount: 300, note: 'Booking 123' });
  assert.ok(link.startsWith('upi://pay?'));
  assert.ok(link.includes('am=300.00'));
  assert.ok(link.includes('pn=VeloPal%20Agency'));
  assert.ok(link.includes('tn=Booking%20123'));

  const young = isAccountOldEnough(Date.now() - 2 * 60 * 1000);
  assert.equal(young.ok, false);
  assert.ok(young.waitMinutes >= 8);

  const old = isAccountOldEnough(Date.now() - 15 * 60 * 1000);
  assert.equal(old.ok, true);
});

test('Tamil Nadu dataset includes all 38 districts with dependent cities', () => {
  assert.equal(ALL_TN_DISTRICT_NAMES.length, 38);
  assert.ok(getCitiesForDistrict('Chennai').includes('Anna Nagar'));
  assert.ok(getCitiesForDistrict('Coimbatore').length > 0);
  assert.equal(getCitiesForDistrict('Unknown').length, 0);
});

test('buildValidatedUpiLink rejects demo/placeholder/invalid UPI and formats 2 decimals', async () => {
  const { buildValidatedUpiLink } = await import('../lib/upi');
  const { isMissingOrPlaceholder } = await import('../constants/env');

  assert.equal(isMissingOrPlaceholder(''), true);
  assert.equal(isMissingOrPlaceholder('yourupi@okaxis'), true);
  assert.equal(isMissingOrPlaceholder('demo@upi'), true);
  assert.equal(isMissingOrPlaceholder('MY_UPI_ID'), true);
  assert.equal(isMissingOrPlaceholder('velopal.live@okhdfcbank'), false);

  assert.equal(
    buildValidatedUpiLink({ upiId: 'demo@upi', payeeName: 'VeloPal', amount: 500, note: 'test' }).ok,
    false
  );
  assert.equal(
    buildValidatedUpiLink({ upiId: 'not-valid', payeeName: 'VeloPal', amount: 500, note: 'test' }).ok,
    false
  );
  assert.equal(
    buildValidatedUpiLink({ upiId: 'velopal.live@okaxis', payeeName: 'VeloPal', amount: 0, note: 'test' }).ok,
    false
  );
  const valid = buildValidatedUpiLink({
    upiId: 'velopal.live@okaxis',
    payeeName: 'VeloPal TN',
    amount: 750.5,
    note: 'Book #42',
  });
  assert.equal(valid.ok, true);
  assert.ok(valid.link?.includes('am=750.50'));
  assert.ok(valid.link?.includes('pn=VeloPal%20TN'));
  assert.ok(valid.link?.includes('tn=Book%2042'));
  assert.equal(valid.link?.includes('%23'), false);

  const { isValidRecaptchaSiteKey } = await import('../constants/env');
  assert.equal(isValidRecaptchaSiteKey('firebase.initializeApp({ /* snippet */ })'), false);
  assert.equal(isValidRecaptchaSiteKey('short'), false);
  assert.equal(isValidRecaptchaSiteKey('6LcExampleSiteKey1234567890_AbCdEfGh'), true);
});

test('isAtLeast18, phone validation/hash, completeness, and push text sanitization', async () => {
  const {
    isAtLeast18,
    isValidIndianPhone,
    normalizePhoneNumber,
    hashPhoneKey,
    computeProfileCompleteness,
    sanitizePushText,
  } = await import('./logic');
  const { isInQuietHours } = await import('../lib/sound');

  const refDate = new Date(2026, 11, 23); // Dec 23, 2026
  assert.equal(isAtLeast18('2000-01-15', refDate).ok, true);
  assert.equal(isAtLeast18('2010-05-01', refDate).ok, false);
  assert.equal(isAtLeast18('2008-12-23', refDate).ok, true);
  assert.equal(isAtLeast18('2008-12-24', refDate).ok, false);
  assert.equal(isAtLeast18('invalid', refDate).ok, false);

  assert.equal(normalizePhoneNumber('+91 98765-43210'), '9876543210');
  assert.equal(isValidIndianPhone('+91 9876543210'), true);
  assert.equal(isValidIndianPhone('12345'), false);
  assert.equal(hashPhoneKey('9876543210'), hashPhoneKey('+91 98765 43210'));
  assert.notEqual(hashPhoneKey('9876543210'), hashPhoneKey('9876543211'));

  const partial = computeProfileCompleteness({ displayName: 'Arun', district: 'Chennai', city: 'Anna Nagar' });
  assert.equal(partial.percent, 22);
  assert.ok(partial.missing.includes('Phone number'));
  assert.ok(partial.missing.includes('Interests'));

  const invalidEc = computeProfileCompleteness({
    displayName: 'Arun Kumar',
    photoThumb: 'data:image/jpeg;base64,abc',
    phone: '9876543210',
    dob: '1999-04-10',
    district: 'Chennai',
    city: 'Anna Nagar',
    bio: 'Love filter coffee and city walks!',
    languages: ['Tamil', 'English'],
    interests: ['Coffee Chat'],
    emergencyContact: { name: 'Karthik', phone: '12345' },
  });
  assert.equal(invalidEc.percent, 89);
  assert.ok(invalidEc.missing.includes('Emergency contact'));

  const full = computeProfileCompleteness({
    displayName: 'Arun Kumar',
    photoThumb: 'data:image/jpeg;base64,abc',
    phone: '9876543210',
    dob: '1999-04-10',
    district: 'Chennai',
    city: 'Anna Nagar',
    bio: 'Love filter coffee and city walks!',
    languages: ['Tamil', 'English'],
    interests: ['Coffee Chat', 'City Walks'],
    emergencyContact: { name: 'Karthik', phone: '9876500000' },
  });
  assert.equal(full.percent, 100);

  const scrubbed = sanitizePushText('Pay arun@okaxis or call 9876543210 at 13.0827, 80.2707');
  assert.equal(scrubbed.includes('arun@okaxis'), false);
  assert.equal(scrubbed.includes('9876543210'), false);
  assert.equal(scrubbed.includes('13.0827'), false);

  const night = new Date(2026, 11, 23, 23, 30);
  const noon = new Date(2026, 11, 23, 12, 0);
  assert.equal(isInQuietHours({ quietHoursEnabled: true, quietStart: '22:00', quietEnd: '07:00' }, night), true);
  assert.equal(isInQuietHours({ quietHoursEnabled: true, quietStart: '22:00', quietEnd: '07:00' }, noon), false);
  assert.equal(isInQuietHours({ quietHoursEnabled: false, quietStart: '22:00', quietEnd: '07:00' }, night), false);
});

test('smart notifications match Villupuram alias, distance radius, dedup, quiet hours, frequency caps, and copy', async () => {
  const {
    normalizeLocationName,
    buildSmartDedupKey,
    matchPartnerToUser,
    canSendSmartNotification,
    FUN_NOTIFICATION_MESSAGES,
    COMEBACK_REMINDER_MESSAGE,
    pickFunNotificationMessage,
  } = await import('../lib/smartNotifications');

  // Spelling & case normalization (Villupuram / Viluppuram / Villuppuram and common aliases)
  assert.equal(normalizeLocationName('  Villupuram  '), 'viluppuram');
  assert.equal(normalizeLocationName('Viluppuram'), 'viluppuram');
  assert.equal(normalizeLocationName('Villuppuram'), 'viluppuram');
  assert.equal(normalizeLocationName('Trichy'), 'tiruchirappalli');
  assert.equal(normalizeLocationName('Chennai'), 'chennai');

  // Exact city & district matching (including Villupuram spelling mismatch)
  const viluppuramPartner = {
    uid: 'p1',
    district: 'Viluppuram',
    city: 'Tindivanam',
    approved: true,
    available: true,
  };
  assert.deepEqual(
    matchPartnerToUser(
      { uid: 'u1', district: 'Villupuram', city: 'Tindivanam' },
      viluppuramPartner
    ),
    { matched: true, reason: 'city' }
  );
  assert.deepEqual(
    matchPartnerToUser(
      { uid: 'u1', district: 'Villuppuram', city: 'Gingee' },
      viluppuramPartner
    ),
    { matched: true, reason: 'district' }
  );

  // Selected location overrides profile location
  assert.deepEqual(
    matchPartnerToUser(
      { uid: 'u1', district: 'Chennai', city: 'Anna Nagar' },
      viluppuramPartner,
      'Villupuram',
      'Tindivanam'
    ),
    { matched: true, reason: 'city' }
  );

  // Ignore self, unapproved, and unavailable partners
  assert.equal(
    matchPartnerToUser({ uid: 'p1', district: 'Viluppuram', city: 'Tindivanam' }, viluppuramPartner).matched,
    false
  );
  assert.equal(
    matchPartnerToUser(
      { uid: 'u1', district: 'Villupuram', city: 'Tindivanam' },
      { ...viluppuramPartner, approved: false }
    ).matched,
    false
  );
  assert.equal(
    matchPartnerToUser(
      { uid: 'u1', district: 'Villupuram', city: 'Tindivanam' },
      { ...viluppuramPartner, available: false }
    ).matched,
    false
  );

  // Distance-based matching (inside vs outside configurable radius)
  const nearUser = {
    uid: 'u2',
    district: 'Chennai',
    city: 'Adyar',
    approxLat: 11.95,
    approxLng: 79.49,
    notificationPrefs: { nearbyPartners: true, locationBased: true, nearbyRadiusKm: 10 },
  };
  const nearByCoords = matchPartnerToUser(nearUser, {
    uid: 'p2',
    district: 'Viluppuram',
    city: 'Viluppuram Town',
    approved: true,
    available: true,
    lat: 11.94,
    lng: 79.49,
  });
  assert.equal(nearByCoords.matched, true);
  assert.equal(nearByCoords.reason, 'distance');
  assert.ok((nearByCoords.distanceKm ?? 99) <= 10);

  const farAway = matchPartnerToUser(nearUser, {
    uid: 'p3',
    district: 'Madurai',
    city: 'Madurai',
    approved: true,
    available: true,
    lat: 9.9252,
    lng: 78.1198,
  });
  assert.equal(farAway.matched, false);

  // Dedup keys, quiet hours, disabled preferences, and daily frequency caps
  const dedup = buildSmartDedupKey('nearby', 'u1_p1', '2026-12-23');
  assert.equal(dedup, 'vp_nearby_u1_p1_2026-12-23');
  const noon = new Date(2026, 11, 23, 12, 0);
  const night = new Date(2026, 11, 23, 23, 30);

  assert.equal(
    canSendSmartNotification('nearby', { maxDailySmart: 3 }, 0, new Set([dedup]), dedup, noon).reason,
    'duplicate'
  );
  assert.equal(
    canSendSmartNotification(
      'nearby',
      { quietHoursEnabled: true, quietStart: '22:00', quietEnd: '07:00', maxDailySmart: 3 },
      0,
      new Set(),
      dedup,
      night
    ).reason,
    'quiet_hours'
  );
  assert.equal(
    canSendSmartNotification('fun', { funUpdates: false, maxDailySmart: 3 }, 0, new Set(), dedup, noon).reason,
    'disabled'
  );
  assert.equal(
    canSendSmartNotification('nearby', { maxDailySmart: 2 }, 2, new Set(), dedup, noon).reason,
    'frequency_limit'
  );
  assert.equal(
    canSendSmartNotification('nearby', { maxDailySmart: 3 }, 1, new Set(), dedup, noon).allowed,
    true
  );

  // Exact requested copy lines present
  const allCopy = [
    ...FUN_NOTIFICATION_MESSAGES.flatMap((m) => [m.title, m.body]),
    COMEBACK_REMINDER_MESSAGE.title,
    COMEBACK_REMINDER_MESSAGE.body,
  ];
  assert.ok(allCopy.includes('Hey! New VeloPal partners just joined near you!'));
  assert.ok(allCopy.includes('Someone new is waiting to connect!'));
  assert.ok(allCopy.includes('Your next VeloPal partner might be nearby!'));
  assert.ok(allCopy.includes("Hey! VeloPal misses your visits. Come check what's new!"));
  assert.ok(allCopy.includes('New partners are joining around your location!'));
  assert.equal(pickFunNotificationMessage(0).title, FUN_NOTIFICATION_MESSAGES[0].title);
});

test('admin profile activity detects relevant changes, ignores noise, deduplicates, and uses exact copy', async () => {
  const { detectProfileActivity, buildProfileActivityDedupKey } = await import('../lib/profileActivity');

  const fixedNow = 1_766_500_000_000;
  const baseUser = {
    uid: 'user_abc123456789',
    displayName: 'Kavya Nair',
    photoURL: '',
    photoThumb: '',
    phone: '',
    dob: '',
    district: 'Viluppuram',
    city: 'Tindivanam',
    bio: '',
    languages: ['Tamil'],
    interests: ['coffee'],
    emergencyContact: null,
  };

  // 1. New user registered
  const created = detectProfileActivity(null, baseUser, fixedNow);
  assert.ok(created);
  assert.equal(created.eventType, 'profile_created');
  assert.equal(created.title, 'New user registered on VeloPal.');
  assert.ok(created.completionPercent < 100);

  // 2. Identical snapshot produces no notification
  assert.equal(detectProfileActivity(baseUser, { ...baseUser }, fixedNow), null);

  // 3. Photo change only
  const photo = detectProfileActivity(
    baseUser,
    { ...baseUser, photoThumb: 'data:image/jpeg;base64,newthumb' },
    fixedNow
  );
  assert.ok(photo);
  assert.equal(photo.eventType, 'photo_changed');
  assert.equal(photo.title, 'A user has changed their profile photo.');

  // 4. Interests update only (order-independent)
  assert.equal(
    detectProfileActivity(baseUser, { ...baseUser, interests: ['coffee'] }, fixedNow),
    null
  );
  const interests = detectProfileActivity(
    baseUser,
    { ...baseUser, interests: ['coffee', 'walks'] },
    fixedNow
  );
  assert.ok(interests);
  assert.equal(interests.eventType, 'interests_updated');
  assert.equal(interests.title, 'A user has updated their interests.');

  // 5. Languages update only
  const langs = detectProfileActivity(
    baseUser,
    { ...baseUser, languages: ['Tamil', 'English'] },
    fixedNow
  );
  assert.ok(langs);
  assert.equal(langs.eventType, 'languages_updated');
  assert.equal(langs.title, 'A user has updated their languages.');

  // 6. Emergency contact added/updated
  const ec = detectProfileActivity(
    baseUser,
    { ...baseUser, emergencyContact: { name: 'Priya', phone: '9876543210', relation: 'Sister' } },
    fixedNow
  );
  assert.ok(ec);
  assert.equal(ec.eventType, 'emergency_updated');
  assert.deepEqual(ec.changedFields, ['emergencyContact']);

  // 7. Generic profile update (bio + city)
  const generic = detectProfileActivity(
    baseUser,
    { ...baseUser, bio: 'Filter coffee & long walks', city: 'Gingee' },
    fixedNow
  );
  assert.ok(generic);
  assert.equal(generic.eventType, 'profile_updated');
  assert.equal(generic.title, 'User profile information has been updated.');

  // 8. Completing profile (crossing 100%)
  const almostComplete = {
    ...baseUser,
    photoThumb: 'data:image/jpeg;base64,ok',
    phone: '9876543210',
    dob: '1998-05-12',
    bio: 'Love coffee and exploring Tamil Nadu cities!',
    languages: ['Tamil', 'English'],
    interests: ['Coffee Chat'],
  };
  const completed = detectProfileActivity(
    almostComplete,
    {
      ...almostComplete,
      emergencyContact: { name: 'Karthik', phone: '9876500000', relation: 'Brother' },
    },
    fixedNow
  );
  assert.ok(completed);
  assert.equal(completed.eventType, 'profile_completed');
  assert.equal(completed.title, 'A user has completed their profile.');
  assert.equal(completed.completionPercent, 100);

  // 9. Deterministic dedup key collapses retries within same 2-min window
  const k1 = buildProfileActivityDedupKey('user_abc', 'photo_changed', ['photo'], fixedNow);
  const k2 = buildProfileActivityDedupKey('user_abc', 'photo_changed', ['photo'], fixedNow + 10_000);
  const k3 = buildProfileActivityDedupKey('user_abc', 'interests_updated', ['interests'], fixedNow);
  const k4 = buildProfileActivityDedupKey('user_xyz', 'photo_changed', ['photo'], fixedNow);
  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
  assert.notEqual(k1, k4);
});

test('sound preferences normalization and save error messages handle all edge cases', async () => {
  const { normalizeSoundPrefs, ALLOWED_SOUND_TUNES } = await import('../lib/sound');
  const { formatPrefsSaveError } = await import('../lib/soundPrefsStore');

  assert.deepEqual(ALLOWED_SOUND_TUNES, ['pop-pop-ding', 'sparkle', 'soft-bell']);

  const defaults = normalizeSoundPrefs(null);
  assert.deepEqual(defaults, {
    enabled: true,
    volume: 0.7,
    tune: 'pop-pop-ding',
    vibrate: true,
  });

  const sparkle = normalizeSoundPrefs({ enabled: false, vibrate: false, tune: 'sparkle', volume: 0.854 });
  assert.deepEqual(sparkle, {
    enabled: false,
    volume: 0.85,
    tune: 'sparkle',
    vibrate: false,
  });

  const softBell = normalizeSoundPrefs({ tune: 'soft-bell', volume: 5 });
  assert.equal(softBell.tune, 'soft-bell');
  assert.equal(softBell.volume, 1);

  const corrupt = normalizeSoundPrefs({
    tune: 'invalid-tune' as 'sparkle',
    volume: Number.NaN,
    enabled: 'yes' as unknown as boolean,
  });
  assert.equal(corrupt.tune, 'pop-pop-ding');
  assert.equal(corrupt.volume, 0.7);
  assert.equal(corrupt.enabled, true);

  assert.ok(formatPrefsSaveError({ code: 'permission-denied' }).toLowerCase().includes('permission'));
  assert.ok(formatPrefsSaveError({ code: 'unauthenticated' }).toLowerCase().includes('sign in'));
  assert.ok(formatPrefsSaveError({ code: 'unavailable' }).toLowerCase().includes('connection'));
  assert.ok(formatPrefsSaveError({ code: 'not-found' }).toLowerCase().includes('profile'));
});

test('proof file validation allows JPG/PNG/PDF, blocks unsafe types/URLs, and routes notifications cleanly', async () => {
  const {
    validateProofFile,
    isPdfProofUrl,
    isSafeProofUrl,
    MAX_PROOF_STORAGE_BYTES,
  } = await import('../lib/storageFallback');
  const {
    FUN_NOTIFICATION_MESSAGES,
    classifyNotificationCategory,
    resolveNotificationRoute,
  } = await import('../lib/smartNotifications');
  const { buildProfileActivityTitle } = await import('../lib/profileActivity');

  // Proof validation
  assert.equal(validateProofFile({ type: 'image/jpeg', name: 'id.jpg', size: 100_000 }).ok, true);
  assert.equal(validateProofFile({ type: 'image/png', name: 'pay.png', size: 200_000 }).ok, true);
  assert.equal(validateProofFile({ type: 'application/pdf', name: 'proof.pdf', size: 300_000 }).isPdf, true);
  assert.equal(validateProofFile({ type: 'application/x-msdownload', name: 'bad.exe', size: 1000 }).ok, false);
  assert.equal(validateProofFile({ type: 'application/pdf', name: 'empty.pdf', size: 0 }).ok, false);
  assert.equal(
    validateProofFile({ type: 'application/pdf', name: 'huge.pdf', size: MAX_PROOF_STORAGE_BYTES + 1 }).ok,
    false
  );

  // Safe proof URLs & PDF detection
  assert.equal(isPdfProofUrl('data:application/pdf;base64,JVBERi0='), true);
  assert.equal(isPdfProofUrl('https://firebasestorage.googleapis.com/a/proof.pdf?alt=media'), true);
  assert.equal(isPdfProofUrl('https://example.com/a.jpg', 'image/jpeg'), false);
  assert.equal(isSafeProofUrl('https://firebasestorage.googleapis.com/a.pdf'), true);
  assert.equal(isSafeProofUrl('data:application/pdf;base64,JVBERi0='), true);
  assert.equal(isSafeProofUrl('javascript:alert(1)'), false);

  // All 6 exact requested Gen Z fun notification titles
  const funTitles = FUN_NOTIFICATION_MESSAGES.map((m) => m.title);
  assert.ok(funTitles.includes('Yaaru unga inniki VeloPal? Come find out!'));
  assert.ok(funTitles.includes("Brooo! Who's your VeloPal today?"));
  assert.ok(funTitles.includes('Hey! New VeloPal partners just joined near you!'));
  assert.ok(funTitles.includes('Your next VeloPal partner might be nearby!'));
  assert.ok(funTitles.includes("Come on! Let's make today more fun!"));
  assert.ok(funTitles.includes('VeloPal has something new for you!'));

  // Category classification & click-to-navigate routes
  assert.equal(classifyNotificationCategory({ type: 'approval', targetScreen: 'partner_dashboard' }), 'approvals');
  assert.equal(classifyNotificationCategory({ type: 'payment', targetScreen: 'partner_wallet' }), 'payments');
  assert.equal(classifyNotificationCategory({ type: 'refund', targetScreen: 'bookings' }), 'payments');
  assert.equal(classifyNotificationCategory({ type: 'booking', targetScreen: 'bookings' }), 'bookings');
  assert.equal(classifyNotificationCategory({ type: 'partner', targetScreen: 'home' }), 'partner');
  assert.equal(classifyNotificationCategory({ type: 'fun', targetScreen: 'home' }), 'fun');

  assert.deepEqual(resolveNotificationRoute({ type: 'approval', targetScreen: 'partner_dashboard' }), {
    subPage: 'partner_dashboard',
  });
  assert.deepEqual(resolveNotificationRoute({ type: 'payment', targetScreen: 'partner_wallet' }), {
    subPage: 'partner_wallet',
  });
  assert.deepEqual(resolveNotificationRoute({ type: 'chat', targetScreen: 'chat', targetId: 'bk_42' }), {
    tab: 'chat',
    subPage: null,
    bookingId: 'bk_42',
  });

  // Admin event titles
  assert.equal(buildProfileActivityTitle('partner_application'), 'New partner verification proof submitted.');
  assert.equal(buildProfileActivityTitle('booking_created'), 'New booking request created.');
  assert.equal(buildProfileActivityTitle('booking_status'), 'Booking status updated.');
  assert.equal(buildProfileActivityTitle('payment_submitted'), 'New payment proof submitted.');
});

test('sanitizeProfileUpdatePayload clamps fields, drops unsafe photo URLs, and strips protected keys', async () => {
  const { sanitizeProfileUpdatePayload, sanitizeErrorMessage } = await import('./logic');

  const dirtyInput = {
    displayName: 'A'.repeat(120),
    photoURL: 'data:image/jpeg;base64,' + 'x'.repeat(600),
    photoThumb: 'x'.repeat(30000),
    phone: '+91 98765-43210',
    dob: '1999-05-10',
    bio: 'B'.repeat(400),
    languages: ['Tamil', 'Tamil', 'English'],
    interests: Array.from({ length: 25 }, (_, i) => `Interest ${i}`),
    preferredLanguage: 'ta',
    emergencyContact: { name: '  Amma  ', phone: '+91 98765 00000', relation: 'Mother' },
    // Extra protected fields that must NEVER pass through
    role: 'admin',
    isAdmin: true,
    partnerStatus: 'approved',
    verifiedName: 'Fake Name',
    blocked: false,
  } as unknown as Parameters<typeof sanitizeProfileUpdatePayload>[0];

  const clean = sanitizeProfileUpdatePayload(dirtyInput);
  assert.equal(clean.displayName.length, 80);
  assert.equal(clean.photoURL, '');
  assert.equal(clean.photoThumb, '');
  assert.equal(clean.phone, '9876543210');
  assert.equal(clean.bio.length, 260);
  assert.deepEqual(clean.languages, ['Tamil', 'English']);
  assert.equal(clean.interests.length, 20);
  assert.equal(clean.preferredLanguage, 'ta');
  assert.deepEqual(clean.emergencyContact, { name: 'Amma', phone: '9876500000', relation: 'Mother' });

  const keys = Object.keys(clean);
  assert.equal(keys.includes('role'), false);
  assert.equal(keys.includes('isAdmin'), false);
  assert.equal(keys.includes('partnerStatus'), false);
  assert.equal(keys.includes('verifiedName'), false);
  assert.equal(keys.includes('blocked'), false);

  const httpsSafe = sanitizeProfileUpdatePayload({ photoURL: 'https://lh3.googleusercontent.com/avatar.jpg' });
  assert.equal(httpsSafe.photoURL, 'https://lh3.googleusercontent.com/avatar.jpg');

  const permMsg = sanitizeErrorMessage(new Error('FirebaseError: [code=permission-denied]: Missing or insufficient permissions.'));
  assert.ok(permMsg.toLowerCase().includes('permission'));
  assert.equal(permMsg.includes('tamiltamilselvan301'), false);
});

test('validateBookingRequest enforces ownership, bounds, exact 15/85 math, and sanitized errors', async () => {
  const { validateBookingRequest, sanitizeErrorMessage } = await import('./logic');

  const valid = {
    customerId: 'cust_1',
    partnerId: 'part_1',
    meetingPlace: 'Starbucks Anna Nagar',
    durationHours: 1.5,
    hourlyRate: 600,
    amount: 900,
    platformFee: 135,
    partnerEarning: 765,
    date: '2026-12-25',
    startTime: '17:00',
  };
  assert.deepEqual(validateBookingRequest(valid), { ok: true });

  // Self-booking blocked
  assert.equal(validateBookingRequest({ ...valid, partnerId: 'cust_1' }).ok, false);
  // Short / overlong meeting place blocked
  assert.equal(validateBookingRequest({ ...valid, meetingPlace: 'hi' }).ok, false);
  assert.equal(validateBookingRequest({ ...valid, meetingPlace: 'A'.repeat(201) }).ok, false);
  // Duration bounds
  assert.equal(validateBookingRequest({ ...valid, durationHours: 0.25 }).ok, false);
  assert.equal(validateBookingRequest({ ...valid, durationHours: 13 }).ok, false);
  // Rate bounds
  assert.equal(validateBookingRequest({ ...valid, hourlyRate: 50 }).ok, false);
  // Tampered amount / fee / earning
  assert.equal(validateBookingRequest({ ...valid, amount: 500 }).ok, false);
  assert.equal(validateBookingRequest({ ...valid, platformFee: 0 }).ok, false);
  assert.equal(validateBookingRequest({ ...valid, partnerEarning: 900 }).ok, false);

  // Friendly error mapping by Firebase error code
  assert.ok(sanitizeErrorMessage({ code: 'unauthenticated', message: 'no auth' }).toLowerCase().includes('session expired'));
  assert.ok(sanitizeErrorMessage({ code: 'already-exists', message: 'dup' }).toLowerCase().includes('already exists'));
  assert.ok(sanitizeErrorMessage({ code: 'failed-precondition', message: 'idx' }).toLowerCase().includes('cannot be completed'));
  assert.ok(sanitizeErrorMessage({ code: 'unavailable', message: 'down' }).toLowerCase().includes('offline'));
});

test('validateMerchantUpiId accepts valid VPAs, rejects booking IDs/emails/links, and builds tr ref', async () => {
  const { validateMerchantUpiId } = await import('./logic');
  const { isMissingOrPlaceholder } = await import('../constants/env');
  const { buildValidatedUpiLink } = await import('../lib/upi');

  // Valid merchant VPAs including names containing "my_"
  assert.equal(validateMerchantUpiId('  amy_store@okaxis  ').ok, true);
  assert.equal(isMissingOrPlaceholder('amy_store@okaxis'), false);
  assert.equal(isMissingOrPlaceholder('tommy_pay@ybl'), false);
  assert.equal(isMissingOrPlaceholder('MY_UPI_ID'), true);
  assert.equal(isMissingOrPlaceholder('name@bank'), true);

  // Reject booking IDs, emails, upi links, spaces
  assert.equal(validateMerchantUpiId('vp_cust1_part1_20261225_1700').ok, false);
  assert.equal(validateMerchantUpiId('person@gmail.com').ok, false);
  assert.equal(validateMerchantUpiId('upi://pay?pa=a@okaxis').ok, false);
  assert.equal(validateMerchantUpiId('bad upi@okaxis').ok, false);
  assert.equal(validateMerchantUpiId('').ok, false);

  // Deep link includes exact amount, merchant VPA, and tr booking reference
  const built = buildValidatedUpiLink({
    upiId: 'amy_store@okaxis',
    payeeName: 'VeloPal',
    amount: 900,
    note: 'VeloPal vp_abc_123',
    reference: 'vp_abc_123',
  });
  assert.equal(built.ok, true);
  assert.ok(built.link?.includes('pa=amy_store%40okaxis'));
  assert.ok(built.link?.includes('am=900.00'));
  assert.ok(built.link?.includes('tr=VPABC123'));
  assert.equal(built.link?.includes('pa=vp_abc_123'), false);

  // Reject booking ID passed as merchant UPI ID
  const badRef = buildValidatedUpiLink({
    upiId: 'vp_abc_123',
    payeeName: 'VeloPal',
    amount: 900,
    note: 'VeloPal vp_abc_123',
    reference: 'vp_abc_123',
  });
  assert.equal(badRef.ok, false);
});

test('booking slot buckets, lock IDs, overlap detection, and available time slots handle all conflict cases', async () => {
  const {
    expandSlotBuckets,
    buildPartnerSlotLockId,
    hasSlotOverlap,
    computeAvailableTimeSlots,
    isActiveBookingStatus,
    isTerminalBookingStatus,
    formatSlotLabel,
  } = await import('./logic');

  // 30-min bucket expansion
  assert.deepEqual(expandSlotBuckets('17:00', 1), ['17:00', '17:30']);
  assert.deepEqual(expandSlotBuckets('17:00', 1.5), ['17:00', '17:30', '18:00']);
  assert.deepEqual(expandSlotBuckets('17:15', 1), ['17:00', '17:30', '18:00']);
  assert.equal(expandSlotBuckets('23:30', 1), null); // crosses midnight
  assert.equal(expandSlotBuckets('bad', 1), null);

  // Back-to-back bookings do not share buckets
  const first = expandSlotBuckets('17:00', 1) || [];
  const second = expandSlotBuckets('18:00', 1) || [];
  assert.equal(first.some((b) => second.includes(b)), false);

  // Different partners never collide on lock IDs even at identical date & time
  const lockA = buildPartnerSlotLockId('partner_alpha_123456', '2026-12-25', '17:00');
  const lockB = buildPartnerSlotLockId('partner_beta_987654', '2026-12-25', '17:00');
  assert.notEqual(lockA, lockB);
  assert.match(lockA, /^[a-zA-Z0-9_-]{1,128}$/);

  // Long partner UIDs differing only after char 12 still never collide
  const lockLong1 = buildPartnerSlotLockId('sameprefix12AAAA', '2026-12-25', '17:00');
  const lockLong2 = buildPartnerSlotLockId('sameprefix12BBBB', '2026-12-25', '17:00');
  assert.notEqual(lockLong1, lockLong2);

  // Cancelled / rejected / declined (active: false) slots never block availability
  const busySlots = [
    { bookingId: 'b1', startTime: '17:00', durationHours: 1.5, active: true },
    { bookingId: 'b2', startTime: '10:00', durationHours: 2, active: false },
  ];
  assert.equal(hasSlotOverlap(busySlots, '17:30', 1), true);
  assert.equal(hasSlotOverlap(busySlots, '16:30', 1), true);
  assert.equal(hasSlotOverlap(busySlots, '18:30', 1), false);
  assert.equal(hasSlotOverlap(busySlots, '10:30', 1), false); // released slot does not block
  assert.equal(hasSlotOverlap(busySlots, '17:30', 1, 'b1'), false); // ignoring own booking

  // Available time slots mark booked, past (today), and midnight-crossing slots properly
  const slotsToday = computeAvailableTimeSlots({
    busySlots,
    durationHours: 1,
    date: '2026-12-25',
    todayDate: '2026-12-25',
    nowMinutes: 12 * 60 + 15, // 12:15 PM
    candidateStarts: ['12:00', '12:30', '16:30', '17:00', '18:30', '23:30'],
  });
  const byTime = Object.fromEntries(slotsToday.map((s) => [s.time, s]));
  assert.equal(byTime['12:00'].available, false);
  assert.equal(byTime['12:00'].reason, 'past');
  assert.equal(byTime['12:30'].available, true);
  assert.equal(byTime['16:30'].available, false);
  assert.equal(byTime['16:30'].reason, 'booked');
  assert.equal(byTime['17:00'].available, false);
  assert.equal(byTime['17:00'].reason, 'booked');
  assert.equal(byTime['18:30'].available, true);
  assert.equal(byTime['23:30'].available, false);
  assert.equal(byTime['23:30'].reason, 'midnight');

  // Booking status classifiers
  assert.equal(isActiveBookingStatus('requested'), true);
  assert.equal(isActiveBookingStatus('payment_pending_verification'), true);
  assert.equal(isActiveBookingStatus('confirmed'), true);
  assert.equal(isActiveBookingStatus('cancelled'), false);
  assert.equal(isTerminalBookingStatus('cancelled'), true);
  assert.equal(isTerminalBookingStatus('partner_declined'), true);
  assert.equal(isTerminalBookingStatus('payment_failed'), true);
  assert.equal(isTerminalBookingStatus('confirmed'), false);

  assert.equal(formatSlotLabel('09:30'), '9:30 AM');
  assert.equal(formatSlotLabel('17:00'), '5:00 PM');
  assert.equal(formatSlotLabel('12:00'), '12:00 PM');
});

test('external UPI launcher builds Android intents, iOS schemes, chooser links, and detects platforms', async () => {
  const {
    buildValidatedUpiLink,
    buildUpiAppLaunchUrl,
    detectUpiEnvironment,
  } = await import('../lib/upi');

  // Note sanitization strips unsafe delimiters while keeping booking reference and exact amount
  const built = buildValidatedUpiLink({
    upiId: 'merchant@okhdfcbank',
    payeeName: 'VeloPal Agency',
    amount: 1250,
    note: 'VeloPal #vp_abc_123&x=1',
    reference: 'vp_abc_123',
  });
  assert.equal(built.ok, true);
  assert.ok(built.link?.includes('pa=merchant%40okhdfcbank'));
  assert.ok(built.link?.includes('am=1250.00'));
  assert.ok(built.link?.includes('tr=VPABC123'));
  assert.equal(built.link?.includes('%23'), false); // '#' stripped
  assert.equal(built.link?.includes('%26'), false); // '&' stripped

  const base = built.link!;
  // Android targeted intents
  assert.ok(
    buildUpiAppLaunchUrl(base, 'gpay', 'android').startsWith('intent://pay?') &&
      buildUpiAppLaunchUrl(base, 'gpay', 'android').includes('package=com.google.android.apps.nbu.paisa.user')
  );
  assert.ok(
    buildUpiAppLaunchUrl(base, 'phonepe', 'android').includes('package=com.phonepe.app')
  );
  assert.ok(
    buildUpiAppLaunchUrl(base, 'paytm', 'android').includes('package=net.one97.paytm')
  );
  assert.ok(
    buildUpiAppLaunchUrl(base, 'bhim', 'android').includes('package=in.org.npci.upiapp')
  );
  // Android system chooser omits package so OS shows all installed UPI apps
  const chooser = buildUpiAppLaunchUrl(base, 'chooser', 'android');
  assert.ok(chooser.startsWith('intent://pay?'));
  assert.ok(chooser.includes('#Intent;scheme=upi;action=android.intent.action.VIEW;end'));
  assert.equal(chooser.includes('package='), false);

  // iOS app URL schemes
  assert.ok(buildUpiAppLaunchUrl(base, 'gpay', 'ios').startsWith('tez://upi/pay?'));
  assert.ok(buildUpiAppLaunchUrl(base, 'phonepe', 'ios').startsWith('phonepe://pay?'));
  assert.ok(buildUpiAppLaunchUrl(base, 'paytm', 'ios').startsWith('paytmmp://pay?'));
  assert.ok(buildUpiAppLaunchUrl(base, 'bhim', 'ios').startsWith('bhim://pay?'));
  assert.ok(buildUpiAppLaunchUrl(base, 'chooser', 'ios').startsWith('upi://pay?'));

  // Desktop stays standard upi:// link
  assert.equal(buildUpiAppLaunchUrl(base, 'gpay', 'desktop'), base);

  // Refuses malformed links or missing pa=/am=
  assert.equal(buildUpiAppLaunchUrl('https://evil.com', 'gpay', 'android'), '');
  assert.equal(buildUpiAppLaunchUrl('upi://pay?pn=NoAmount', 'gpay', 'android'), '');

  // Platform detection
  assert.deepEqual(
    detectUpiEnvironment('Mozilla/5.0 (Linux; Android 14; Pixel 8)', false),
    { platform: 'android', inIframe: false, supportsAppLaunch: true }
  );
  assert.deepEqual(
    detectUpiEnvironment('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', true),
    { platform: 'ios', inIframe: true, supportsAppLaunch: true }
  );
  assert.deepEqual(
    detectUpiEnvironment('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', false),
    { platform: 'desktop', inIframe: false, supportsAppLaunch: false }
  );
});

test('receiver VPA validation, merchant code, payment status labels, and PDF receipts', async () => {
  const {
    validateReceiverVpaDetailed,
    validateMerchantCode,
    getPaymentStatusDisplay,
  } = await import('./logic');
  const { buildReceiptPdfBytes } = await import('../lib/receiptPdf');

  // Merchant Code validation
  assert.equal(validateMerchantCode('').ok, true);
  assert.equal(validateMerchantCode('7299').ok, true);
  assert.equal(validateMerchantCode('12ab').ok, false);
  assert.equal(validateMerchantCode('0000').ok, false);

  // Under manual_upi (default), consumer VPA is allowed with manual workflow advisory;
  // under merchant_upi_gateway, consumer VPA and missing MCC are strictly blocked.
  const consumerManual = validateReceiverVpaDetailed('person@okicici');
  assert.equal(consumerManual.ok, true);
  assert.equal(consumerManual.likelyConsumerP2p, true);
  assert.equal(consumerManual.paymentProvider, 'manual_upi');
  assert.ok(consumerManual.advisory);

  const consumerStrict = validateReceiverVpaDetailed('person@okicici', {
    paymentProvider: 'merchant_upi_gateway',
    merchantCode: '7299',
  });
  assert.equal(consumerStrict.ok, false);

  const missingMccStrict = validateReceiverVpaDetailed('merchant@okicici', {
    receiverVpaStatus: 'verified_merchant',
    paymentProvider: 'merchant_upi_gateway',
  });
  assert.equal(missingMccStrict.ok, false);

  const verifiedMerchantStrict = validateReceiverVpaDetailed('merchant@okicici', {
    receiverVpaStatus: 'verified_merchant',
    merchantCode: '7299',
    paymentProvider: 'merchant_upi_gateway',
  });
  assert.equal(verifiedMerchantStrict.ok, true);
  assert.equal(verifiedMerchantStrict.advisory, undefined);

  const unsupportedStrict = validateReceiverVpaDetailed('bad@okaxis', {
    receiverVpaStatus: 'unsupported',
    vpaLastError: 'Payment not supported from this receiver VPA.',
    paymentProvider: 'merchant_upi_gateway',
  });
  assert.equal(unsupportedStrict.ok, false);

  // Payment status display works for both object and positional forms
  assert.equal(getPaymentStatusDisplay({ status: 'requested' }).code, 'PENDING_PAYMENT');
  assert.equal(getPaymentStatusDisplay({ status: 'requested' }).shortBadge, 'PENDING PAYMENT');
  assert.equal(getPaymentStatusDisplay({ status: 'payment_pending_verification' }).shortBadge, 'PENDING');
  assert.equal(getPaymentStatusDisplay({ status: 'payment_pending_verification' }).label, 'Pending Admin Verification');
  assert.equal(getPaymentStatusDisplay('approved', 'confirmed').code, 'PAYMENT_SUCCESSFUL');
  assert.equal(getPaymentStatusDisplay('approved', 'confirmed').shortBadge, 'PAID');
  assert.equal(getPaymentStatusDisplay('rejected', 'payment_failed').code, 'PAYMENT_FAILED');
  assert.equal(getPaymentStatusDisplay('rejected', 'payment_failed').shortBadge, 'REJECTED');
  assert.equal(getPaymentStatusDisplay('refund_processing', 'cancelled').code, 'PAYMENT_REFUND_PROCESSING');
  assert.equal(getPaymentStatusDisplay({ paymentStatus: 'refunded', status: 'cancelled', refunded: true }).code, 'PAYMENT_REFUNDED');

  // PDF generation emits valid %PDF-1.4 bytes with status text
  const paidPdf = new TextDecoder().decode(
    buildReceiptPdfBytes({
      receiptId: 'rec_test123',
      bookingId: 'bk_test123',
      customerName: 'Arjun',
      partnerName: 'Karthik',
      activity: 'coffee',
      outingDate: '2026-12-28',
      outingStartTime: '17:00',
      durationHours: 2,
      meetingPlace: 'Anna Nagar Tower Park',
      city: 'Anna Nagar',
      district: 'Chennai',
      amount: 1000,
      platformFee: 150,
      partnerEarning: 850,
      paymentStatus: 'PAID',
      transactionRef: '123456789012',
      verificationMethod: 'admin_manual_utr',
      issuedAtIso: '2026-12-28 11:30:00 UTC',
    })
  );
  assert.ok(paidPdf.startsWith('%PDF-1.4'));
  assert.ok(paidPdf.includes('%%EOF'));
  assert.ok(paidPdf.includes('PAID'));

  const refundedPdf = new TextDecoder().decode(
    buildReceiptPdfBytes({
      receiptId: 'rec_test123',
      bookingId: 'bk_test123',
      customerName: 'Arjun',
      partnerName: 'Karthik',
      activity: 'coffee',
      outingDate: '2026-12-28',
      outingStartTime: '17:00',
      durationHours: 2,
      meetingPlace: 'Anna Nagar Tower Park',
      city: 'Anna Nagar',
      district: 'Chennai',
      amount: 1000,
      platformFee: 150,
      partnerEarning: 850,
      paymentStatus: 'REFUNDED',
      transactionRef: 'rfnd_999',
      verificationMethod: 'admin_manual_utr',
      issuedAtIso: '2026-12-28 12:00:00 UTC',
    })
  );
  assert.ok(refundedPdf.includes('REFUNDED'));
});

test('calling eligibility respects confirmation and caller blocklists', async () => {
  const { canUsersInitiateCall, isCallerBlocked, formatCallDuration } = await import('./logic');

  const confirmed = { customerId: 'cust_1', partnerId: 'part_1', status: 'confirmed' as const };
  const requested = { customerId: 'cust_1', partnerId: 'part_1', status: 'requested' as const };

  assert.equal(canUsersInitiateCall(confirmed, 'cust_1'), true);
  assert.equal(canUsersInitiateCall(confirmed, 'stranger_9'), false);
  assert.equal(canUsersInitiateCall(requested, 'cust_1'), false);
  assert.equal(canUsersInitiateCall(confirmed, 'cust_1', { callerBlocked: ['part_1'] }), false);
  assert.equal(canUsersInitiateCall(confirmed, 'cust_1', { calleeBlocked: ['cust_1'] }), false);

  assert.equal(isCallerBlocked({ blockedCallers: ['part_1'] }, 'part_1'), true);
  assert.equal(isCallerBlocked({ blockedCallers: ['part_1'] }, 'cust_2'), false);
  assert.equal(formatCallDuration(125), '02:05');
});

test('partner check-in, no-show exemptions, 100% refund & wallet penalty calculations', async () => {
  const {
    evaluatePartnerCheckIn,
    detectPartnerNoShowEligibility,
    calculatePartnerPenaltyAmount,
    buildNoShowRefundSummary,
  } = await import('./logic');

  const schedMs = Date.parse('2026-12-28T17:00:00+05:30');

  // Inside 500m radius verifies location
  const inside = evaluatePartnerCheckIn({
    scheduledDate: '2026-12-28',
    scheduledTime: '17:00',
    durationHours: 2,
    nowMs: schedMs + 5 * 60_000,
    partnerLat: 13.085,
    partnerLng: 80.21,
    meetingLat: 13.0855,
    meetingLng: 80.2105,
  });
  assert.equal(inside.ok, true);
  assert.equal(inside.locationVerified, true);
  assert.equal(inside.locationStatus, 'verified');

  // Denied GPS NEVER fails check-in or marks a no-show alone
  const denied = evaluatePartnerCheckIn({
    scheduledDate: '2026-12-28',
    scheduledTime: '17:00',
    durationHours: 2,
    nowMs: schedMs + 5 * 60_000,
    gpsDenied: true,
  });
  assert.equal(denied.ok, true);
  assert.equal(denied.locationVerified, false);
  assert.equal(denied.locationStatus, 'location_denied');

  // Outside radius still records check-in cleanly with outside_radius flag
  const outside = evaluatePartnerCheckIn({
    scheduledDate: '2026-12-28',
    scheduledTime: '17:00',
    durationHours: 2,
    nowMs: schedMs,
    partnerLat: 13.0,
    partnerLng: 80.2,
    meetingLat: 13.085,
    meetingLng: 80.21,
  });
  assert.equal(outside.ok, true);
  assert.equal(outside.locationVerified, false);
  assert.equal(outside.locationStatus, 'outside_radius');

  // No-show detection honors grace window and all exemptions
  const baseBooking = {
    status: 'confirmed',
    date: '2026-12-28',
    startTime: '17:00',
    partnerCheckedInAt: null,
    arrivedPartner: false,
  };
  assert.equal(
    detectPartnerNoShowEligibility(baseBooking, { graceMinutes: 15, nowMs: schedMs + 10 * 60_000 }).eligible,
    false
  );
  assert.equal(
    detectPartnerNoShowEligibility(baseBooking, { graceMinutes: 15, nowMs: schedMs + 20 * 60_000 }).eligible,
    true
  );
  // Customer cancellation exempt
  assert.equal(
    detectPartnerNoShowEligibility({ ...baseBooking, cancelledBy: 'customer' }, { nowMs: schedMs + 30 * 60_000 }).eligible,
    false
  );
  // Active SOS emergency exempt
  assert.equal(
    detectPartnerNoShowEligibility(baseBooking, { hasActiveSos: true, nowMs: schedMs + 30 * 60_000 }).eligible,
    false
  );
  // Dispute frozen exempt
  assert.equal(
    detectPartnerNoShowEligibility({ ...baseBooking, disputeFrozen: true }, { nowMs: schedMs + 30 * 60_000 }).eligible,
    false
  );
  // Partner checked in (even with denied GPS) exempt
  assert.equal(
    detectPartnerNoShowEligibility({ ...baseBooking, partnerCheckedInAt: schedMs + 2000 }, { nowMs: schedMs + 30 * 60_000 }).eligible,
    false
  );

  // Penalty & 100% refund calculations prevent duplicates
  assert.equal(calculatePartnerPenaltyAmount({ amount: 1200 }, { noShowPenaltyAmount: 250 }), 250);
  assert.deepEqual(
    buildNoShowRefundSummary({ amount: 1200, refundProcessed: false, noShowPenaltyApplied: false }),
    { refundPercent: 100, refundAmount: 1200, canIssueRefund: true, canApplyPenalty: true }
  );
  assert.deepEqual(
    buildNoShowRefundSummary({ amount: 1200, refundProcessed: true, noShowPenaltyApplied: true }),
    { refundPercent: 100, refundAmount: 1200, canIssueRefund: false, canApplyPenalty: false }
  );
});

test('star rating stats, review eligibility guards, and 12-digit UTR SMS matching', async () => {
  const {
    computeReviewStats,
    buildReviewDocId,
    canLeaveBookingReview,
    matchUtrInSmsText,
    verifyUtrAcrossPaymentDocs,
  } = await import('./logic');

  // Review aggregation & breakdown counts
  const emptyStats = computeReviewStats([]);
  assert.deepEqual(emptyStats, {
    avg: 0,
    count: 0,
    breakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
  });

  const stats = computeReviewStats([
    { rating: 5 },
    { rating: 5 },
    { rating: 4 },
    { rating: 2 },
    { rating: 99 }, // invalid rating filtered out
  ]);
  assert.equal(stats.count, 4);
  assert.equal(stats.avg, 4.0);
  assert.deepEqual(stats.breakdown, { 5: 2, 4: 1, 3: 0, 2: 1, 1: 0 });

  const roundedStats = computeReviewStats([{ rating: 5 }, { rating: 4 }, { rating: 4 }]);
  assert.equal(roundedStats.avg, 4.3);

  // Deterministic review doc ID & completed booking review eligibility
  assert.equal(buildReviewDocId('bk_123/abc', 'user:1'), 'rev_bk_123abc_user1');
  const completedBooking = {
    status: 'completed' as const,
    customerId: 'cust_1',
    partnerId: 'part_1',
    customerReviewed: false,
    partnerReviewed: false,
  };
  assert.equal(canLeaveBookingReview(completedBooking, 'cust_1', 'customer').ok, true);
  assert.equal(canLeaveBookingReview(completedBooking, 'part_1', 'partner').ok, true);
  assert.equal(canLeaveBookingReview(completedBooking, 'stranger', 'customer').ok, false);
  assert.equal(
    canLeaveBookingReview({ ...completedBooking, status: 'confirmed' }, 'cust_1', 'customer').ok,
    false
  );
  assert.equal(
    canLeaveBookingReview({ ...completedBooking, customerReviewed: true }, 'cust_1', 'customer').ok,
    false
  );

  // 12-digit UTR matching against sms_text without partial longer-number false positives
  assert.equal(
    matchUtrInSmsText('Rs.499.00 credited to a/c via UPI Ref 412345678901.', '412345678901'),
    true
  );
  assert.equal(
    matchUtrInSmsText('UTR412345678901 received from user@okicici', '412345678901'),
    true
  );
  assert.equal(
    matchUtrInSmsText('Account number 9941234567890188 updated', '412345678901'),
    false
  );
  assert.equal(matchUtrInSmsText('Ref 412345678901', '12345'), false);

  const sampleDocs = [
    { id: 'doc_1', sms_text: 123456 },
    { id: 'doc_2', sms_text: 'Alert: Account 9941234567890188 debited' },
    { id: 'doc_3', sms_text: 'INR 499.00 credited via UPI. UTR: 412345678901 -HDFC' },
  ];

  const matched = verifyUtrAcrossPaymentDocs(sampleDocs, '412345678901');
  assert.equal(matched.matched, true);
  assert.equal(matched.matchedDoc?.id, 'doc_3');
  assert.equal(matched.checkedCount, 3);

  const missing = verifyUtrAcrossPaymentDocs(sampleDocs, '999888777666');
  assert.equal(missing.matched, false);
  assert.equal(missing.matchedDoc, undefined);

  const invalidUtr = verifyUtrAcrossPaymentDocs(sampleDocs, 'abc');
  assert.equal(invalidUtr.matched, false);
});

test('configurable platform fees, validation, and fee ledger math', () => {
  // Disabled platform fee sets fee to zero & gives 100% to partner
  const disabled = computeBookingBreakdown(600, 2, {
    platformFeeEnabled: false,
    commissionPercent: 20,
    fixedPlatformFee: 99,
  });
  assert.equal(disabled.amount, 1200);
  assert.equal(disabled.platformFee, 0);
  assert.equal(disabled.partnerEarning, 1200);
  assert.equal(disabled.feeSummaryLabel, 'Platform fee (Disabled)');

  // Combined % + fixed fee with bounds clamping
  const combined = computeBookingBreakdown(500, 2, {
    platformFeeEnabled: true,
    commissionPercent: 10,
    fixedPlatformFee: 45,
  });
  assert.equal(combined.amount, 1000);
  assert.equal(combined.platformFee, 145);
  assert.equal(combined.partnerEarning, 855);
  assert.equal(combined.feeSummaryLabel, 'Platform fee (10% + ₹45)');

  // Fixed-only fee and cap <= amount
  const fixedCapped = computeBookingBreakdown(100, 0.5, {
    platformFeeEnabled: true,
    commissionPercent: 0,
    fixedPlatformFee: 120,
  });
  assert.equal(fixedCapped.amount, 50);
  assert.equal(fixedCapped.platformFee, 50);
  assert.equal(fixedCapped.partnerEarning, 0);
  assert.equal(formatPlatformFeeLabel({ platformFeeEnabled: true, commissionPercent: 0, fixedPlatformFee: 30 }), 'Platform fee (₹30 fixed)');

  // Config normalization clamps out-of-range inputs
  const clamped = normalizePlatformFeeConfig({ commissionPercent: 95, fixedPlatformFee: -10, platformFeeEnabled: true });
  assert.equal(clamped.commissionPercent, 50);
  assert.equal(clamped.fixedPlatformFee, 0);

  // Booking validation accepts matching custom fee and rejects tampered pricing
  const validReq = validateBookingRequest(
    {
      customerId: 'cust_a',
      partnerId: 'part_b',
      meetingPlace: 'Phoenix Marketcity Chennai',
      durationHours: 2,
      hourlyRate: 500,
      amount: 1000,
      platformFee: 145,
      partnerEarning: 855,
      date: '2026-12-30',
      startTime: '16:00',
    },
    { platformFeeEnabled: true, commissionPercent: 10, fixedPlatformFee: 45 }
  );
  assert.equal(validReq.ok, true);

  const tamperedReq = validateBookingRequest(
    {
      customerId: 'cust_a',
      partnerId: 'part_b',
      meetingPlace: 'Phoenix Marketcity Chennai',
      durationHours: 2,
      hourlyRate: 500,
      amount: 1000,
      platformFee: 0,
      partnerEarning: 1000,
      date: '2026-12-30',
      startTime: '16:00',
    },
    { platformFeeEnabled: true, commissionPercent: 10, fixedPlatformFee: 45 }
  );
  assert.equal(tamperedReq.ok, false);

  // Booking-wise & partner-wise commission ledger aggregates accurately & skips cancelled/refunded
  const ledger = computePlatformFeeLedger([
    {
      id: 'b1',
      date: '2026-12-22',
      startTime: '17:00',
      customerName: 'Aarav',
      partnerId: 'p1',
      partnerName: 'Meera',
      amount: 1000,
      platformFee: 145,
      partnerEarning: 855,
      commissionPercentApplied: 10,
      fixedFee: 45,
      platformFeeEnabledApplied: true,
      status: 'completed',
    },
    {
      id: 'b2',
      date: '2026-12-21',
      startTime: '15:00',
      customerName: 'Diya',
      partnerId: 'p1',
      partnerName: 'Meera',
      amount: 600,
      platformFee: 0,
      partnerEarning: 600,
      platformFeeEnabledApplied: false,
      status: 'confirmed',
    },
    {
      id: 'b3',
      date: '2026-12-20',
      startTime: '12:00',
      customerName: 'Vikram',
      partnerId: 'p2',
      partnerName: 'Karthik',
      amount: 800,
      platformFee: 120,
      partnerEarning: 680,
      status: 'confirmed',
      refunded: true, // excluded
    },
    {
      id: 'b4',
      date: '2026-12-19',
      startTime: '18:00',
      customerName: 'Nisha',
      partnerId: 'p2',
      partnerName: 'Karthik',
      amount: 1200,
      platformFee: 180,
      partnerEarning: 1020,
      status: 'confirmed',
    },
  ]);

  assert.equal(ledger.paidBookingsCount, 3);
  assert.equal(ledger.totalGrossVolume, 2800);
  assert.equal(ledger.totalPlatformEarnings, 325);
  assert.equal(ledger.totalPartnerPayouts, 2475);
  assert.equal(ledger.bookingLedger.length, 3);
  assert.equal(ledger.bookingLedger[1].feeLabel, 'No fee');
  assert.equal(ledger.partnerCommissions.length, 2);
  assert.equal(ledger.partnerCommissions[0].partnerId, 'p2');
  assert.equal(ledger.partnerCommissions[0].commissionTotal, 180);
  assert.equal(ledger.partnerCommissions[1].partnerId, 'p1');
  assert.equal(ledger.partnerCommissions[1].bookingsCount, 2);
  assert.equal(ledger.partnerCommissions[1].netEarningsTotal, 1455);
});

test('admin activity titles and queue subpage resolution cover all operational events', () => {
  assert.equal(resolveAdminActivitySubPage('partner_application'), 'admin_verifications');
  assert.equal(resolveAdminActivitySubPage('partner_profile_edited'), 'admin_users');
  assert.equal(resolveAdminActivitySubPage('booking_cancelled'), 'admin_bookings');
  assert.equal(resolveAdminActivitySubPage('payment_verified'), 'admin_payments');
  assert.equal(resolveAdminActivitySubPage('payout_requested'), 'admin_payouts');
  assert.equal(resolveAdminActivitySubPage('refund_requested'), 'admin_refunds');
  assert.equal(resolveAdminActivitySubPage('support_created'), 'admin_support');
  assert.equal(resolveAdminActivitySubPage('sos_submitted'), 'admin_sos_reports');

  assert.equal(buildProfileActivityTitle('partner_profile_edited'), 'Partner edited profile or listing.');
  assert.equal(buildProfileActivityTitle('payment_verified'), 'Payment verified & booking confirmed.');
  assert.equal(buildProfileActivityTitle('sos_submitted'), 'Emergency Help alert submitted.');
});

test('admin booking management: search by booking ID/name, status filters, counts, real-time diff & timeline', async () => {
  const {
    computeAdminBookingCounts,
    filterAndSortAdminBookings,
    detectAdminBookingChanges,
    buildAdminBookingTimeline,
  } = await import('./logic');

  const sampleBookings = [
    {
      id: 'bk_alpha_101',
      customerId: 'c1',
      customerName: 'Aarav Kumar',
      partnerId: 'p1',
      partnerName: 'Meera Iyer',
      city: 'Chennai',
      district: 'Chennai',
      activity: 'coffee',
      meetingPlace: 'Writer Cafe',
      date: '2026-12-28',
      startTime: '17:00',
      amount: 1000,
      platformFee: 150,
      partnerEarning: 850,
      status: 'requested',
      createdAt: 1000,
      updatedAt: 1000,
    },
    {
      id: 'bk_beta_202',
      customerId: 'c2',
      customerName: 'Diya Sharma',
      partnerId: 'p2',
      partnerName: 'Karthik Raj',
      city: 'Villupuram',
      district: 'Villupuram',
      activity: 'walks',
      meetingPlace: 'Town Park',
      date: '2026-12-29',
      startTime: '18:00',
      amount: 1200,
      platformFee: 180,
      partnerEarning: 1020,
      status: 'payment_pending_verification',
      createdAt: 3000,
      updatedAt: 3500,
    },
    {
      id: 'bk_gamma_303',
      customerId: 'c3',
      customerName: 'Vikram Menon',
      partnerId: 'p1',
      partnerName: 'Meera Iyer',
      city: 'Madurai',
      district: 'Madurai',
      activity: 'movies',
      meetingPlace: 'Milan Mall',
      date: '2026-12-25',
      startTime: '15:00',
      amount: 800,
      platformFee: 120,
      partnerEarning: 680,
      status: 'confirmed',
      createdAt: 2000,
      updatedAt: 2500,
    },
    {
      id: 'bk_delta_404',
      customerId: 'c4',
      customerName: 'Nisha',
      partnerId: 'p2',
      partnerName: 'Karthik Raj',
      city: 'Coimbatore',
      district: 'Coimbatore',
      activity: 'coffee',
      meetingPlace: 'RS Puram',
      date: '2026-12-20',
      startTime: '11:00',
      amount: 600,
      platformFee: 90,
      partnerEarning: 510,
      status: 'completed',
      createdAt: 500,
      updatedAt: 1500,
    },
    {
      id: 'bk_epsilon_505',
      customerId: 'c5',
      customerName: 'Rohan',
      partnerId: 'p3',
      partnerName: 'Ananya',
      city: 'Salem',
      district: 'Salem',
      activity: 'events',
      meetingPlace: 'Mall Square',
      date: '2026-12-21',
      startTime: '19:00',
      amount: 900,
      platformFee: 135,
      partnerEarning: 765,
      status: 'cancelled',
      createdAt: 4000,
      updatedAt: 4100,
    },
  ];

  const counts = computeAdminBookingCounts(sampleBookings);
  assert.equal(counts.all, 5);
  assert.equal(counts.pending, 2); // requested + payment_pending_verification
  assert.equal(counts.needsApproval, 1);
  assert.equal(counts.confirmed, 1);
  assert.equal(counts.completed, 1);
  assert.equal(counts.cancelled, 1);

  // Filter pending returns newest updated/created first
  const pending = filterAndSortAdminBookings(sampleBookings, 'pending', '');
  assert.deepEqual(
    pending.map((b) => b.id),
    ['bk_beta_202', 'bk_alpha_101']
  );

  // Search by Booking ID
  const byId = filterAndSortAdminBookings(sampleBookings, 'all', 'gamma_303');
  assert.equal(byId.length, 1);
  assert.equal(byId[0].customerName, 'Vikram Menon');

  // Search by customer name
  const byCustomer = filterAndSortAdminBookings(sampleBookings, 'all', 'diya');
  assert.equal(byCustomer.length, 1);
  assert.equal(byCustomer[0].id, 'bk_beta_202');

  // Real-time change detection detects new bookings and status/trackerStage changes
  const prevMap = new Map([
    ['bk_alpha_101', { status: 'requested', trackerStage: 'requested' }],
    ['bk_gamma_303', { status: 'payment_pending_verification', trackerStage: 'partner_accepted' }],
  ]);
  const diff = detectAdminBookingChanges(prevMap, [
    { ...sampleBookings[0], status: 'requested', trackerStage: 'requested' },
    { ...sampleBookings[2], status: 'confirmed', trackerStage: 'confirmed' },
    { ...sampleBookings[1] },
  ]);
  assert.equal(diff.added.length, 1);
  assert.equal(diff.added[0].id, 'bk_beta_202');
  assert.equal(diff.statusChanged.length, 1);
  assert.equal(diff.statusChanged[0].booking.id, 'bk_gamma_303');
  assert.equal(diff.statusChanged[0].previousStatus, 'payment_pending_verification');

  // Timeline merges milestones, messages, and admin activity sorted newest first
  const timeline = buildAdminBookingTimeline({
    booking: {
      ...sampleBookings[3],
      paidAt: 700,
      onTheWayAt: 900,
      serviceStartedAt: 1000,
      qrVerifiedAt: 1000,
      completedAt: 1500,
    },
    messages: [
      {
        id: 'm1',
        senderName: 'VeloPal',
        text: 'Payment confirmed! Thank you — your transaction is verified.',
        isSystem: true,
        systemKey: 'payment_confirmed',
        createdAt: 710,
      },
      {
        id: 'm2',
        senderName: 'Nisha',
        text: 'See you near the entrance',
        isSystem: false,
        createdAt: 800,
      },
    ],
    activityEvents: [
      {
        id: 'e1',
        displayName: 'Karthik Raj',
        eventType: 'booking_status',
        title: 'Booking status updated.',
        summary: 'Karthik Raj accepted outing with Nisha.',
        changedFields: ['bk_delta_404', 'accepted'],
        createdAt: 600,
      },
    ],
  });

  // Non-system chat message is excluded; milestones + system + activity merged newest first
  assert.equal(timeline[0].id, 'milestone_completed');
  assert.equal(timeline.some((t) => t.id === 'msg_m2'), false);
  assert.equal(timeline.some((t) => t.id === 'act_e1'), true);
});

test('community posts validation, filtering, city unread dot, and floating SOS safety bounds', async () => {
  const {
    validateCommunityPostInput,
    filterCommunityPosts,
    hasUnreadCityPosts,
    isLiveOrActiveBookingSosEnlarged,
    computeFloatingSosPlacement,
    sosRectsOverlap,
    auditFloatingSosCoverage,
  } = await import('./logic');

  // Post validation masks phone numbers and blocks non-platonic / short text
  const valid = validateCommunityPostInput({
    title: 'Coffee walk at Anna Nagar',
    body: 'Looking for a coffee buddy around Tower Park at 9876543210 this Saturday.',
    category: 'looking_for_pal',
    district: 'Chennai',
    city: 'Anna Nagar',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.ok(valid.data.body.includes('[number hidden]'));
    assert.equal(valid.data.city, 'Anna Nagar');
  }

  assert.equal(
    validateCommunityPostInput({ title: 'Hi', body: 'Valid body text here' }).ok,
    false
  );
  assert.equal(
    validateCommunityPostInput({
      title: 'Weekend plan',
      body: 'Come to my private flat tonight',
    }).ok,
    false
  );

  // Filtering across All, My city, Looking for a pal, Free this weekend, My posts, and blocked/removed exclusion
  const posts = [
    {
      id: 'p1',
      authorId: 'u2',
      authorName: 'Divya',
      district: 'Chennai',
      city: 'Anna Nagar',
      category: 'looking_for_pal' as const,
      title: 'Morning coffee',
      body: 'Filter coffee in Anna Nagar!',
      commentCount: 2,
      createdAtMs: 5000,
      updatedAtMs: 5000,
    },
    {
      id: 'p2',
      authorId: 'u3',
      authorName: 'Karthik',
      district: 'Madurai',
      city: 'Madurai',
      category: 'free_weekend' as const,
      title: 'Museum weekend',
      body: 'Free this weekend for museum walk.',
      commentCount: 0,
      createdAtMs: 7000,
      updatedAtMs: 7000,
    },
    {
      id: 'p3',
      authorId: 'u1',
      authorName: 'Arjun',
      district: 'Chennai',
      city: 'Adyar',
      category: 'free_weekend' as const,
      title: 'Bookstore hangout',
      body: 'My own post in Adyar.',
      commentCount: 1,
      createdAtMs: 9000,
      updatedAtMs: 9000,
    },
    {
      id: 'p4',
      authorId: 'u_blocked',
      authorName: 'Spammer',
      district: 'Chennai',
      city: 'Anna Nagar',
      category: 'looking_for_pal' as const,
      title: 'Blocked post',
      body: 'Should be hidden by blocklist.',
      commentCount: 0,
      createdAtMs: 11000,
      updatedAtMs: 11000,
    },
    {
      id: 'p5',
      authorId: 'u4',
      authorName: 'Removed Author',
      district: 'Chennai',
      city: 'Anna Nagar',
      category: 'general' as const,
      title: 'Removed by Admin',
      body: 'Should be hidden.',
      commentCount: 0,
      removedByAdmin: true,
      createdAtMs: 12000,
      updatedAtMs: 12000,
    },
  ];

  const visibleAll = filterCommunityPosts({
    posts,
    filter: 'all',
    currentUid: 'u1',
    userCity: 'Anna Nagar',
    userDistrict: 'Chennai',
    blockedAuthorIds: ['u_blocked'],
  });
  assert.deepEqual(
    visibleAll.map((p) => p.id),
    ['p3', 'p2', 'p1']
  );

  const myCity = filterCommunityPosts({
    posts,
    filter: 'my_city',
    currentUid: 'u1',
    userCity: 'Anna Nagar',
    userDistrict: 'Chennai',
    blockedAuthorIds: ['u_blocked'],
  });
  assert.deepEqual(
    myCity.map((p) => p.id),
    ['p1']
  );

  assert.deepEqual(
    filterCommunityPosts({ posts, filter: 'free_weekend', currentUid: 'u1' }).map((p) => p.id),
    ['p3', 'p2']
  );
  assert.deepEqual(
    filterCommunityPosts({ posts, filter: 'my_posts', currentUid: 'u1' }).map((p) => p.id),
    ['p3']
  );

  // Unread city post dot ignores own posts, blocked users, and older timestamps
  assert.equal(
    hasUnreadCityPosts({
      posts,
      currentUid: 'u1',
      userCity: 'Anna Nagar',
      userDistrict: 'Chennai',
      lastVisitedMs: 4000,
      blockedAuthorIds: ['u_blocked'],
    }),
    true
  );
  assert.equal(
    hasUnreadCityPosts({
      posts,
      currentUid: 'u1',
      userCity: 'Anna Nagar',
      userDistrict: 'Chennai',
      lastVisitedMs: 6000,
      blockedAuthorIds: ['u_blocked'],
    }),
    false
  );

  // Enlarged SOS when live tracking or active confirmed booking
  assert.equal(isLiveOrActiveBookingSosEnlarged({ subPage: 'live_tracking', activeBookings: [] }), true);
  assert.equal(
    isLiveOrActiveBookingSosEnlarged({ subPage: null, activeBookings: [{ status: 'confirmed' }] }),
    true
  );
  assert.equal(
    isLiveOrActiveBookingSosEnlarged({ subPage: 'posts', activeBookings: [{ status: 'requested' }] }),
    false
  );

  // Unified Floating SOS placement aligns horizontally with Profile tab, 12px above tab bar, and lifts for sticky bars & keyboard
  for (const vw of [320, 360, 412]) {
    const p = computeFloatingSosPlacement({
      viewportWidth: vw,
      viewportHeight: 800,
      enlarged: false,
      savedOffsetY: 0,
      safeAreaBottom: 16,
    });
    const navWidth = Math.min(vw - 24, 448);
    const expectedProfileCenter = vw - ((vw - navWidth) / 2 + 6 + (navWidth - 12) / 10);
    const sosCenterFromRight = p.rightPx + p.buttonSize / 2;
    const expectedFromRight = vw - expectedProfileCenter;
    assert.ok(Math.abs(sosCenterFromRight - expectedFromRight) <= 1.5, `SOS center aligned with Profile tab at ${vw}px`);
    assert.ok(p.rightPx >= 8 && p.rightPx + p.buttonSize <= vw - 8);
    // Tab bar top = 800 - 72 - 16 = 712; SOS bottom = resolvedTop + 56 = 712 - 12 = 700
    assert.equal(p.resolvedTop + p.buttonSize, 700);
  }

  // Lifts automatically 12px above sticky bottom bars and open keyboards
  const withStickyBar = computeFloatingSosPlacement({
    viewportWidth: 360,
    viewportHeight: 800,
    avoidBarTopPx: 620,
    savedOffsetY: 0,
  });
  assert.equal(withStickyBar.resolvedTop + withStickyBar.buttonSize, 608);

  const withKeyboard = computeFloatingSosPlacement({
    viewportWidth: 360,
    viewportHeight: 800,
    keyboardInset: 280,
    savedOffsetY: 0,
  });
  assert.equal(withKeyboard.resolvedTop + withKeyboard.buttonSize, 508);

  // Dragging upward remembers negative offset across all pages; downward cannot go past anchorTop
  const draggedUp = computeFloatingSosPlacement({
    viewportWidth: 412,
    viewportHeight: 800,
    savedOffsetY: -120,
  });
  assert.equal(draggedUp.offsetY, -120);
  assert.equal(draggedUp.resolvedTop, draggedUp.anchorTop - 120);

  const clampedDown = computeFloatingSosPlacement({
    viewportWidth: 412,
    viewportHeight: 800,
    savedOffsetY: 90,
  });
  assert.equal(clampedDown.offsetY, 0);

  // Overlap detector catches intersecting boxes and ignores touching edges
  assert.equal(
    sosRectsOverlap({ left: 100, top: 100, right: 156, bottom: 156 }, { left: 120, top: 120, right: 200, bottom: 200 }),
    true
  );
  assert.equal(
    sosRectsOverlap({ left: 100, top: 100, right: 156, bottom: 156 }, { left: 100, top: 168, right: 156, bottom: 228 }),
    false
  );

  // Self-check coverage audit checks required Home & ActiveBooking coverage and fails on violation
  assert.equal(
    auditFloatingSosCoverage(['Home', 'ActiveBooking'], false).ok,
    true
  );
  assert.equal(
    auditFloatingSosCoverage(['Home', 'ActiveBooking'], true).ok,
    false
  );
  assert.deepEqual(auditFloatingSosCoverage(['Home']).missing, [
    'ActiveBooking',
  ]);
});

test('SOS escalation accelerates siren at 60s, warns user, and stops when acknowledged/resolved', () => {
  const createdMs = 1_700_000_000_000;
  const early = getSosEscalationState(
    { status: 'active', createdAtMs: createdMs },
    createdMs + 30_000
  );
  assert.equal(early.elapsedSeconds, 30);
  assert.equal(early.isUnacknowledged, true);
  assert.equal(early.isEscalated60s, false);
  assert.equal(early.sirenCadence, 'normal');
  assert.equal(early.userBannerText, null);

  const late = getSosEscalationState(
    { status: 'active', createdAtMs: createdMs },
    createdMs + SOS_ESCALATION_SECONDS * 1000
  );
  assert.equal(late.elapsedSeconds, 60);
  assert.equal(late.isUnacknowledged, true);
  assert.equal(late.isEscalated60s, true);
  assert.equal(late.sirenCadence, 'escalated');
  assert.ok(late.userBannerText?.includes('No admin has responded'));

  const seen = getSosEscalationState(
    { status: 'seen', createdAtMs: createdMs },
    createdMs + 120_000
  );
  assert.equal(seen.isUnacknowledged, false);
  assert.equal(seen.sirenCadence, 'stopped');

  const resolved = getSosEscalationState(
    { status: 'resolved', createdAtMs: createdMs },
    createdMs + 120_000
  );
  assert.equal(resolved.sirenCadence, 'stopped');
});

test('SOS high-priority push spec and 20s x 30 repeat policy stop cleanly on acknowledge or cap', () => {
  const spec = buildSosPushPayloadSpec({
    alertId: 'sos_abc_123',
    userName: 'Priya',
    city: 'Chennai',
    role: 'customer',
    attempt: 3,
  });
  assert.equal(spec.title, 'SOS EMERGENCY');
  assert.equal(spec.tag, 'vp-sos-sos_abc_123');
  assert.equal(spec.renotify, true);
  assert.equal(spec.requireInteraction, true);
  assert.equal(spec.targetScreen, 'admin_sos_reports');
  assert.equal(spec.url, '/?notif=admin_sos_reports&alertId=sos_abc_123');
  assert.ok(spec.body.includes('Priya') && spec.body.includes('Chennai') && spec.body.includes('#3'));

  const now = 1_700_000_100_000;
  assert.equal(
    shouldRepeatSosPush({ status: 'active', attemptCount: 1, lastPushAtMs: now - 10_000, nowMs: now }),
    false
  );
  assert.equal(
    shouldRepeatSosPush({
      status: 'active',
      attemptCount: 1,
      lastPushAtMs: now - SOS_PUSH_REPEAT_INTERVAL_MS,
      nowMs: now,
    }),
    true
  );
  assert.equal(
    shouldRepeatSosPush({
      status: 'active',
      attemptCount: SOS_PUSH_MAX_REPEATS,
      lastPushAtMs: now - SOS_PUSH_REPEAT_INTERVAL_MS,
      nowMs: now,
    }),
    false
  );
  assert.equal(
    shouldRepeatSosPush({
      status: 'seen',
      attemptCount: 2,
      lastPushAtMs: now - 60_000,
      nowMs: now,
    }),
    false
  );

  assert.equal(
    HONEST_BROWSER_ALARM_NOTICE,
    'Browsers cannot play a looping alarm when the app is fully closed. For guaranteed alerts keep Alarm mode on, or use the future native app.'
  );
  assert.ok(IOS_PUSH_SOUND_NOTICE.includes('Add to Home Screen'));
});

test('strict floating SOS visibility shows only on Home & active/confirmed bookings and hides on partner/booking/payment/confirmation popups', async () => {
  const { shouldShowFloatingSos, hasRelevantActiveOrConfirmedBooking } = await import('./logic');

  assert.equal(hasRelevantActiveOrConfirmedBooking([]), false);
  assert.equal(hasRelevantActiveOrConfirmedBooking([{ status: 'requested' }]), false);
  assert.equal(hasRelevantActiveOrConfirmedBooking([{ status: 'confirmed' }]), true);
  assert.equal(hasRelevantActiveOrConfirmedBooking([{ status: 'pending', trackerStage: 'on_the_way' }]), true);

  // Visible on Home with no modals
  assert.equal(
    shouldShowFloatingSos({ activeTab: 'home', subPage: null, modalKind: 'none', activeBookings: [] }),
    true
  );

  // Hidden on Partner profile, partner details, booking form, payment screen, booking confirmation, other modals
  for (const modalKind of [
    'partner_profile',
    'partner_details',
    'booking_form',
    'payment',
    'confirmation',
    'other_modal',
  ] as const) {
    assert.equal(
      shouldShowFloatingSos({ activeTab: 'home', subPage: null, modalKind, activeBookings: [{ status: 'confirmed' }] }),
      false
    );
  }

  // Hidden on Search (partner selection), Profile, Admin, Posts, etc.
  assert.equal(shouldShowFloatingSos({ activeTab: 'search', subPage: null, modalKind: 'none' }), false);
  assert.equal(shouldShowFloatingSos({ activeTab: 'profile', subPage: null, modalKind: 'none' }), false);
  assert.equal(shouldShowFloatingSos({ activeTab: 'home', subPage: 'posts', modalKind: 'none' }), false);
  assert.equal(shouldShowFloatingSos({ activeTab: 'home', subPage: 'admin_bookings', modalKind: 'none' }), false);

  // Shown during active / confirmed bookings (live_tracking or Bookings/Chat with confirmed booking)
  assert.equal(shouldShowFloatingSos({ activeTab: 'bookings', subPage: 'live_tracking', modalKind: 'none' }), true);
  assert.equal(
    shouldShowFloatingSos({ activeTab: 'bookings', subPage: null, modalKind: 'none', activeBookings: [] }),
    false
  );
  assert.equal(
    shouldShowFloatingSos({
      activeTab: 'bookings',
      subPage: null,
      modalKind: 'none',
      activeBookings: [{ status: 'confirmed' }],
    }),
    true
  );
  assert.equal(
    shouldShowFloatingSos({
      activeTab: 'bookings',
      subPage: null,
      modalKind: 'payment',
      activeBookings: [{ status: 'confirmed' }],
    }),
    false
  );
  assert.equal(
    shouldShowFloatingSos({
      hasActiveSosOverlay: true,
      activeTab: 'home',
      subPage: null,
      modalKind: 'none',
    }),
    false
  );
});

test('manual UPI workflow removes mandatory merchant VPA requirement while preserving strict merchant provider enforcement', async () => {
  const { getPaymentProviderConfig, validateReceiverVpaDetailed } = await import('./logic');
  const { buildValidatedUpiLink } = await import('../lib/upi');

  const manualCfg = getPaymentProviderConfig('manual_upi');
  assert.equal(manualCfg.supportsManualUpi, true);
  assert.equal(manualCfg.requiresMerchantUpi, false);

  const strictCfg = getPaymentProviderConfig('merchant_upi_gateway');
  assert.equal(strictCfg.supportsManualUpi, false);
  assert.equal(strictCfg.requiresMerchantUpi, true);
  assert.equal(strictCfg.requiresMerchantCode, true);

  // Manual provider builds links with Admin-configured consumer VPA without requiring MCC
  const manualLink = buildValidatedUpiLink({
    upiId: 'admin.pay@okaxis',
    payeeName: 'VeloPal Support',
    amount: 600,
    note: 'Booking 99',
    reference: 'vp_99',
    paymentProvider: 'manual_upi',
  });
  assert.equal(manualLink.ok, true);
  assert.ok(manualLink.link?.includes('pa=admin.pay%40okaxis'));

  // Never invents a UPI ID when unconfigured
  const emptyLink = buildValidatedUpiLink({
    upiId: '',
    payeeName: 'VeloPal',
    amount: 600,
    note: 'Booking 99',
    paymentProvider: 'manual_upi',
  });
  assert.equal(emptyLink.ok, false);

  // Never bypasses strict provider restrictions when merchant_upi_gateway is chosen
  const bypassed = buildValidatedUpiLink({
    upiId: 'admin.pay@okaxis',
    payeeName: 'VeloPal Support',
    amount: 600,
    note: 'Booking 99',
    paymentProvider: 'merchant_upi_gateway',
  });
  assert.equal(bypassed.ok, false);
  assert.equal(
    validateReceiverVpaDetailed('admin.pay@okaxis', {
      paymentProvider: 'merchant_upi_gateway',
    }).ok,
    false
  );
});

test('partner profile and booking open full screen with 100dvh, keyboard safety, and hidden floating SOS', async () => {
  const {
    getPartnerBookingPresentation,
    computeVisualViewportFrame,
    shouldShowFloatingSos,
  } = await import('./logic');

  for (const step of ['profile', 'book', 'confirm', 'pay'] as const) {
    const pres = getPartnerBookingPresentation(step, 'Ananya S', 'Chennai · ₹700/hr');
    assert.equal(pres.mode, 'fullscreen');
    assert.equal(pres.showFloatingSos, false);
    assert.equal(pres.showBottomNav, false);
    assert.ok(pres.backLabel.length > 0);
    assert.ok(pres.closeLabel.length > 0);
    assert.equal(
      shouldShowFloatingSos({
        activeTab: 'home',
        subPage: null,
        modalKind: pres.overlayKind,
        activeBookings: [{ status: 'confirmed' }],
      }),
      false
    );
  }

  // Normal portrait & desktop viewports use CSS 100dvh
  const normalMobile = computeVisualViewportFrame({
    windowHeight: 844,
    visualHeight: 844,
    visualOffsetTop: 0,
  });
  assert.equal(normalMobile.useDynamicViewportHeight, true);
  assert.equal(normalMobile.keyboardOpen, false);
  assert.equal(normalMobile.heightPx, null);

  // Small URL-bar chrome shift (<= 90px) keeps 100dvh
  const urlBarShift = computeVisualViewportFrame({
    windowHeight: 800,
    visualHeight: 740,
    visualOffsetTop: 0,
  });
  assert.equal(urlBarShift.useDynamicViewportHeight, true);
  assert.equal(urlBarShift.keyboardOpen, false);

  // Mobile keyboard open shrinks frame cleanly to visualViewport height so sticky CTA & inputs remain visible
  const kbOpen = computeVisualViewportFrame({
    windowHeight: 844,
    visualHeight: 512,
    visualOffsetTop: 0,
  });
  assert.equal(kbOpen.keyboardOpen, true);
  assert.equal(kbOpen.heightPx, 512);
  assert.equal(kbOpen.topPx, 0);
});

test('customer long-press booking soft-delete blocks active bookings and preserves financial records', async () => {
  const { canCustomerArchiveBooking, isBookingVisibleInCustomerList } = await import('./logic');

  // Cancelled, completed, declined, and failed bookings owned by the customer can be removed from My Bookings
  for (const status of ['cancelled', 'completed', 'partner_declined', 'payment_failed'] as const) {
    const res = canCustomerArchiveBooking({ customerId: 'cust_1', status }, 'cust_1', 'approved');
    assert.equal(res.eligible, true, `status ${status} should be eligible`);
    assert.equal(res.needsCancellation, false);
  }

  // Active / pending / confirmed bookings must be blocked and prompt cancellation first
  for (const status of ['requested', 'payment_pending_verification', 'confirmed'] as const) {
    const res = canCustomerArchiveBooking({ customerId: 'cust_1', status }, 'cust_1');
    assert.equal(res.eligible, false, `active status ${status} must be blocked`);
    assert.equal(res.needsCancellation, true);
  }

  // Disputed bookings and pending payment verification are locked even if status changed unexpectedly
  assert.equal(
    canCustomerArchiveBooking({ customerId: 'cust_1', status: 'disputed' }, 'cust_1').eligible,
    false
  );
  assert.equal(
    canCustomerArchiveBooking({ customerId: 'cust_1', status: 'cancelled' }, 'cust_1', 'pending_verification').eligible,
    false
  );

  // Non-owners and already archived bookings are rejected
  assert.equal(
    canCustomerArchiveBooking({ customerId: 'cust_1', status: 'completed' }, 'other_uid').eligible,
    false
  );
  assert.equal(
    canCustomerArchiveBooking({ customerId: 'cust_1', status: 'completed', customerArchived: true }, 'cust_1').eligible,
    false
  );

  // Visibility filter hides soft-deleted bookings from customer list only
  assert.equal(isBookingVisibleInCustomerList({ customerArchived: undefined }), true);
  assert.equal(isBookingVisibleInCustomerList({ customerArchived: false }), true);
  assert.equal(isBookingVisibleInCustomerList({ customerArchived: true }), false);
});
