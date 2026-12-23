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
} from './logic';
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
  assert.ok(valid.link?.includes('tn=Book%20%2342'));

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
  assert.equal(partial.percent, 25);
  assert.ok(partial.missing.includes('Phone number'));

  const full = computeProfileCompleteness({
    displayName: 'Arun Kumar',
    photoThumb: 'data:image/jpeg;base64,abc',
    phone: '9876543210',
    dob: '1999-04-10',
    district: 'Chennai',
    city: 'Anna Nagar',
    bio: 'Love filter coffee and city walks!',
    languages: ['Tamil', 'English'],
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
  assert.ok(allCopy.includes('Hey! A new partner just joined near you!'));
  assert.ok(allCopy.includes('Someone new is waiting to connect!'));
  assert.ok(allCopy.includes('Your next fun connection might be nearby!'));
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

