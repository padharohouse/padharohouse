/**
 * ============================================================================
 * Padharo House — Modern Role-Based Email Automation (Google Apps Script)
 * ============================================================================
 *
 * Deploy at https://script.google.com WHILE SIGNED IN AS padharohouse@gmail.com
 * (MailApp sends from whichever Google account owns this script.)
 *
 *   1. script.google.com -> Open project (or New project)
 *   2. Replace EVERYTHING with this file -> Save (Ctrl+S)
 *   3. Edit ROLE_RECIPIENTS below (private — never exposed to visitors)
 *   4. Deploy -> Manage deployments -> Edit (pencil) -> New version -> Deploy
 *      (or New deployment -> Web app -> Execute as: Me -> Who has access: Anyone)
 *   5. Copy the /exec Web app URL into Admin -> Site & Brand -> Email webhook
 *
 * Supported event types (POST text/plain JSON):
 *   - "BOOKING"   : New website booking request (pending payment verification)
 *   - "CONFIRMED" : Admin verified payment & confirmed the booking
 *   - "DECLINED"  : Admin declined request & released dates
 *   - "CHECKOUT"  : Guest checked out (thank you + review + Instagram tag)
 *   - "REVIEW"    : Guest submitted rating & feedback (verify & publish)
 *   - "ENQUIRY"       : Website enquiry / contact form submission
 *   - "ENQUIRY_REPLY" : Host replied to a guest enquiry from Admin
 *   - "TEST"          : One-click test email from Admin console
 *
 * Privacy guarantee:
 *   - Caretakers automatically receive an ARRIVAL-ONLY email (all ₹ money hidden!).
 *   - Accountants receive full payment, UTR & balance details.
 *   - Super Admins & Managers receive complete booking details.
 */

var ROLE_RECIPIENTS = {
  super_admin: ['padharohouse@gmail.com'],
  manager:     [], // add manager emails here, e.g. ['manager@example.com']
  caretaker:   [], // add caretaker emails (money is automatically hidden!)
  accountant:  []  // add accountant emails (receives payment/UTR breakdown)
};

// Which roles receive which automatic emails (used for anonymous website events)
var DEFAULT_EVENT_ROLES = {
  BOOKING:   ['super_admin', 'manager', 'accountant'],
  CONFIRMED: ['super_admin', 'manager', 'caretaker', 'accountant'],
  DECLINED:  ['super_admin', 'manager', 'accountant'],
  CHECKOUT:  ['super_admin', 'manager'],
  REVIEW:    ['super_admin', 'manager'],
  ENQUIRY:   ['super_admin', 'manager'],
  TEST:      ['super_admin']
};

var BRAND = {
  name:    'Padharo House',
  tagline: 'WHERE HERITAGE MEETS HOSPITALITY',
  address: 'Opposite Amer Fort, Amer, Jaipur, Rajasthan 302028',
  gstin:   '08BEPPG3869F1Z4',
  email:   'padharohouse@gmail.com',
  phone:   '+91 94618 84005',
  waNum:   '919461884005',
  siteUrl: 'https://padharohouse.in',
  logoUrl: 'https://padharohouse.in/assets/logo-mark-white.png',
  heroUrl: 'https://padharohouse.in/assets/img/padharo-house-amer-fort-view-swing.jpg',
  mapUrl:  'https://www.google.com/maps/search/?api=1&query=26.987683983961603,75.8550010443521'
};

/* ---------------- Helpers ---------------- */
function escHtml(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fmtInr(v) {
  var n = Number(v);
  if (!isFinite(n)) return '₹0';
  return '₹' + Math.round(n).toLocaleString('en-IN');
}

function uniqEmails(list) {
  var seen = {}, out = [];
  (list || []).forEach(function (e) {
    var clean = String(e || '').trim().toLowerCase();
    if (clean && clean.indexOf('@') > 0 && !seen[clean]) {
      seen[clean] = true;
      out.push(clean);
    }
  });
  return out;
}

function resolveRecipients(type, d) {
  // If admin explicitly sends role-grouped recipient arrays, honour them
  var moneyEmails = [];
  var caretakerEmails = [];

  if (d.notifyFull && d.notifyFull.length) {
    moneyEmails = moneyEmails.concat(d.notifyFull);
  }
  if (d.notifyCaretaker && d.notifyCaretaker.length) {
    caretakerEmails = caretakerEmails.concat(d.notifyCaretaker);
  }

  // Fallback / default role routing from ROLE_RECIPIENTS (used for anonymous website submissions)
  if (!moneyEmails.length && !caretakerEmails.length) {
    var roles = (d.roles && d.roles.length) ? d.roles : (DEFAULT_EVENT_ROLES[type] || ['super_admin']);
    roles.forEach(function (r) {
      var list = ROLE_RECIPIENTS[r] || [];
      if (r === 'caretaker') caretakerEmails = caretakerEmails.concat(list);
      else moneyEmails = moneyEmails.concat(list);
    });
    if (type !== 'TEST' && d.hostEmail) moneyEmails.push(d.hostEmail);
  }

  // Never send duplicate mail to someone who already gets full details
  moneyEmails = uniqEmails(moneyEmails);
  caretakerEmails = uniqEmails(caretakerEmails).filter(function (e) {
    return moneyEmails.indexOf(e) === -1;
  });

  return { moneyEmails: moneyEmails, caretakerEmails: caretakerEmails };
}

/* ---------------- Status Badges & Copy ---------------- */
function metaFor(type, audience, d) {
  d = d || {};
  var isTeam = audience !== 'guest';
  if (type === 'CONFIRMED') {
    return {
      pill: 'BOOKING CONFIRMED &#10003;',
      pillBg: '#1f7a43',
      title: isTeam ? (audience === 'caretaker' ? 'Upcoming Guest Arrival' : 'Booking Confirmed') : 'Your royal retreat awaits!',
      lead: isTeam
        ? (audience === 'caretaker'
            ? 'A booking is confirmed. Please prepare the suite ahead of guest arrival. (No payment details shown for privacy.)'
            : 'Payment has been verified and this booking is now confirmed.')
        : 'Thank you! Your payment is verified and the <b>entire Padharo House suite</b> opposite Amer Fort is reserved exclusively for you.'
    };
  }
  if (type === 'DECLINED') {
    return {
      pill: 'REQUEST UPDATE',
      pillBg: '#8c2d2d',
      title: isTeam ? 'Booking Declined &amp; Dates Released' : 'Update on your booking request',
      lead: isTeam
        ? 'This booking request has been declined and its calendar dates have been released for new guests.'
        : 'We are sorry — we could not confirm your requested dates this time. If any payment was initiated, please reply or message us on WhatsApp and we will assist you immediately.'
    };
  }
  if (type === 'CHECKOUT') {
    return {
      pill: 'THANK YOU FOR STAYING',
      pillBg: '#A0472A',
      title: isTeam ? 'Guest Checked Out — Review Request Sent' : 'Thank you for staying with us!',
      lead: isTeam
        ? 'The guest has been marked checked out and automatically received our thank-you email with the rating &amp; Instagram tag link.'
        : 'It was a true joy hosting you at <b>Padharo House</b> opposite Amer Fort. We hope you carried home peaceful mornings and unforgettable Jaipur memories!<br><br>If you loved your stay, we would be grateful for a quick <b>rating &amp; honest review</b> — and do <b>tag us @padharo_house on Instagram</b> with your favourite fort-view moments!'
    };
  }
  if (type === 'REVIEW') {
    return {
      pill: 'NEW GUEST REVIEW',
      pillBg: '#C0923B',
      title: 'New rating &amp; feedback awaiting review',
      lead: 'A guest just submitted a rating &amp; review on padharohouse.in. Open <b>Admin &rarr; Feedback &amp; Reviews</b> to verify and publish it live on the website!'
    };
  }
  if (type === 'ENQUIRY_REPLY') {
    return {
      pill: 'REPLY FROM YOUR HOSTS',
      pillBg: '#A0472A',
      title: 'A personal reply to your enquiry',
      lead: escHtml(d.replyText || '').replace(/\n/g, '<br>')
    };
  }
  if (type === 'ENQUIRY') {
    return {
      pill: 'NEW ENQUIRY',
      pillBg: '#28569e',
      title: isTeam ? 'New Website Enquiry' : 'Thank you for reaching out',
      lead: isTeam
        ? 'A prospective guest submitted an enquiry from padharohouse.in. Reply promptly to convert into a direct booking!'
        : 'We have received your message — one of our hosts will reply personally very soon on WhatsApp or email.'
    };
  }
  if (type === 'TEST') {
    return {
      pill: 'EMAIL SYSTEM TEST',
      pillBg: '#C0923B',
      title: 'Email automation is live &#10003;',
      lead: 'Your Padharo House Google Apps Script webhook is connected and sending modern HTML emails cleanly.'
    };
  }
  return {
    pill: 'BOOKING REQUEST RECEIVED',
    pillBg: '#C0923B',
    title: isTeam ? 'New Booking — Verify Payment' : 'Khamma Ghani! Your suite is held',
    lead: isTeam
      ? 'A guest just submitted a booking online. Please verify the payment reference/UTR in your bank/UPI app and confirm from Admin → Bookings.'
      : 'Your <b>exclusive single-suite homestay</b> opposite Amer Fort is temporarily held. We are verifying your payment reference and will confirm shortly on email &amp; WhatsApp.'
  };
}

/* ---------------- Modern Illustrative HTML Email Builder ---------------- */
function buildEmailHtml(type, d, audience) {
  var m = metaFor(type, audience, d);
  var hideMoney = (audience === 'caretaker');
  var isBooking = (type === 'BOOKING' || type === 'CONFIRMED' || type === 'DECLINED' || type === 'CHECKOUT');
  var mapLink = d.mapLink || BRAND.mapUrl;
  var hostPhone = d.hostPhone || BRAND.phone;
  var waDigits = String(hostPhone).replace(/\D/g, '') || BRAND.waNum;
  if (waDigits.length === 10) waDigits = '91' + waDigits;
  var waText = encodeURIComponent('Hi Padharo House, regarding booking ' + (d.bookingId || ''));
  var waLink = 'https://wa.me/' + waDigits + (d.bookingId ? '?text=' + waText : '');
  var guestName = escHtml(d.guestName || 'Guest');
  var refId = escHtml(d.bookingId || '—');

  // Visual Stay Timeline Card (for bookings)
  var timelineBlock = '';
  if (isBooking && (d.checkIn || d.checkOut)) {
    timelineBlock =
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF3E8;border:1px solid #E9D9C0;border-radius:14px;margin:0 0 20px">' +
        '<tr>' +
          '<td width="38%" style="padding:16px 14px;text-align:center;vertical-align:top">' +
            '<div style="font-size:10px;letter-spacing:.14em;color:#8C7E70;text-transform:uppercase;font-weight:700">Check-in</div>' +
            '<div style="font-family:Georgia,serif;font-size:17px;color:#2B211A;font-weight:bold;margin-top:4px">' + escHtml(d.checkIn || '—') + '</div>' +
            '<div style="font-size:11px;color:#6E645A;margin-top:2px">from ' + escHtml(d.checkInTime || '2:00 PM') + '</div>' +
          '</td>' +
          '<td width="24%" style="padding:16px 6px;text-align:center;vertical-align:middle;border-left:1px dashed #DFC9A8;border-right:1px dashed #DFC9A8">' +
            '<div style="font-size:18px;line-height:1;color:#A0472A">&#10230;</div>' +
            '<div style="font-size:11px;font-weight:700;color:#A0472A;margin-top:4px">' + escHtml(d.nights || 1) + ' night' + (Number(d.nights) === 1 ? '' : 's') + '</div>' +
            '<div style="font-size:10px;color:#8C7E70;margin-top:2px">' + escHtml(d.guests || 2) + ' guest' + (Number(d.guests) === 1 ? '' : 's') + '</div>' +
          '</td>' +
          '<td width="38%" style="padding:16px 14px;text-align:center;vertical-align:top">' +
            '<div style="font-size:10px;letter-spacing:.14em;color:#8C7E70;text-transform:uppercase;font-weight:700">Check-out</div>' +
            '<div style="font-family:Georgia,serif;font-size:17px;color:#2B211A;font-weight:bold;margin-top:4px">' + escHtml(d.checkOut || '—') + '</div>' +
            '<div style="font-size:11px;color:#6E645A;margin-top:2px">by ' + escHtml(d.checkOutTime || '11:00 AM') + '</div>' +
          '</td>' +
        '</tr>' +
      '</table>';
  }

  // Details Table Rows
  var rows = [];
  if (isBooking) {
    rows.push(['Booking reference', '<span style="font-family:monospace;font-size:14px;color:#A0472A;background:#FAF3E8;padding:2px 8px;border-radius:6px">' + refId + '</span>']);
    rows.push(['Guest name', guestName]);
    rows.push(['Phone / WhatsApp', escHtml(d.phone || '—')]);
    if (d.email) rows.push(['Guest email', escHtml(d.email)]);
    rows.push(['Suite &amp; guests', 'Entire private suite · ' + escHtml(d.guests || 2) + ' guest(s)']);
    if (d.packageTitle) rows.push(['Experiences / Add-ons', escHtml(d.packageTitle)]);
    if (d.notes) rows.push(['Special notes', escHtml(d.notes)]);
    if (!hideMoney) {
      var payLabel = String(d.paymentMethod || 'UPI').replace(/_/g, ' ') + (d.paymentOption === 'FULL' ? ' · 100% full' : (d.paymentOption ? ' · advance' : ''));
      rows.push(['Payment method', escHtml(payLabel)]);
      rows.push(['Payment ref / UTR', '<span style="font-family:monospace">' + escHtml(d.paymentRef || d.utr || '—') + '</span>']);
      rows.push(['Total tariff', fmtInr(d.totalAmount)]);
      rows.push(['Amount claimed / paid', '<span style="color:#1f7a43">' + fmtInr(d.advanceClaimed != null ? d.advanceClaimed : d.advancePaid) + '</span>']);
      rows.push(['Balance at check-in', fmtInr(d.balanceDue)]);
    }
  } else if (type === 'REVIEW') {
    var rNum = Math.max(1, Math.min(5, Number(d.rating) || 5));
    var stars = '';
    for (var si = 0; si < 5; si++) stars += si < rNum ? '&#9733;' : '&#9734;';
    rows.push(['Guest name', guestName]);
    if (d.city) rows.push(['City / Origin', escHtml(d.city)]);
    rows.push(['Rating', '<span style="color:#C0923B;font-size:16px;letter-spacing:2px">' + stars + '</span> <span style="color:#2B211A">(' + rNum + '/5)</span>']);
    rows.push(['Feedback', escHtml(d.message || '—')]);
  } else if (type === 'ENQUIRY_REPLY') {
    rows.push(['Your enquiry', escHtml(d.message || '—')]);
    if (d.dates) rows.push(['Preferred dates', escHtml(d.dates)]);
    rows.push(['Replied by', escHtml(d.repliedBy || 'Padharo House Team')]);
  } else if (type === 'ENQUIRY') {
    rows.push(['Name', guestName]);
    rows.push(['Phone', escHtml(d.phone || '—')]);
    rows.push(['Email', escHtml(d.email || '—')]);
    rows.push(['Preferred dates', escHtml(d.dates || 'Flexible')]);
    rows.push(['Message', escHtml(d.message || '—')]);
  } else {
    rows.push(['Test event', 'Apps Script webhook connected']);
    rows.push(['Triggered by', escHtml(d.triggeredBy || BRAND.email)]);
    rows.push(['Timestamp', new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST']);
  }

  var rowsHtml = rows.map(function (r, idx) {
    var border = idx === rows.length - 1 ? '' : 'border-bottom:1px solid #F2E8D8;';
    return '<tr>' +
      '<td style="padding:10px 14px;color:#7A6D60;font-size:13px;' + border + 'width:44%">' + r[0] + '</td>' +
      '<td style="padding:10px 14px;color:#2B211A;font-size:13px;font-weight:600;text-align:right;' + border + '">' + r[1] + '</td>' +
    '</tr>';
  }).join('');

  // Heritage Mini-Guide Strip (for guest booking emails)
  var heritageStrip = '';
  if (audience === 'guest' && type === 'CHECKOUT') {
    heritageStrip =
      '<div style="background:#FAF3E8;border-radius:14px;padding:16px 18px;margin:18px 0 6px;border:1px solid #EADBC6;text-align:center">' +
        '<div style="font-size:11px;letter-spacing:.16em;color:#A0472A;font-weight:700;text-transform:uppercase;margin-bottom:6px">Share Your Story</div>' +
        '<div style="font-size:13px;color:#3A3027;line-height:1.6">Tell future travellers about the Amer Fort views, peaceful suite, or your favourite moment at Padharo House — and tag <b>@padharo_house</b> so we can feature your photo!</div>' +
      '</div>';
  } else if (audience === 'guest' && type !== 'DECLINED') {
    heritageStrip =
      '<div style="background:#FAF3E8;border-radius:14px;padding:16px 18px;margin:22px 0 6px;border:1px solid #EADBC6">' +
        '<div style="font-size:11px;letter-spacing:.16em;color:#A0472A;font-weight:700;text-transform:uppercase;margin-bottom:8px">The Amer Heritage Circle · Within 4 km</div>' +
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' +
          '<tr>' +
            '<td width="25%" style="text-align:center;font-size:11px;color:#3A3027;padding:4px"><b style="color:#A0472A;display:block;font-size:12px">Amer Fort</b>50 m walk</td>' +
            '<td width="25%" style="text-align:center;font-size:11px;color:#3A3027;padding:4px;border-left:1px solid #E5D4BC"><b style="color:#A0472A;display:block;font-size:12px">Jaigarh Fort</b>Ridge view</td>' +
            '<td width="25%" style="text-align:center;font-size:11px;color:#3A3027;padding:4px;border-left:1px solid #E5D4BC"><b style="color:#A0472A;display:block;font-size:12px">Stepwell</b>Panna Meena</td>' +
            '<td width="25%" style="text-align:center;font-size:11px;color:#3A3027;padding:4px;border-left:1px solid #E5D4BC"><b style="color:#A0472A;display:block;font-size:12px">Maota Lake</b>5 min walk</td>' +
          '</tr>' +
        '</table>' +
      '</div>';
  }

  // Action buttons
  var primaryBtn = (audience !== 'guest')
    ? '<a href="' + BRAND.siteUrl + (type === 'REVIEW' ? '/admin#reviews' : '/admin#bookings') + '" style="display:inline-block;background:#A0472A;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:999px;font-size:13px;font-weight:600;margin:4px 6px">' + (type === 'REVIEW' ? 'Verify &amp; Publish Review' : 'Open Admin Console') + '</a>'
    : (type === 'CHECKOUT'
        ? '<a href="' + BRAND.siteUrl + '/#reviews" style="display:inline-block;background:#A0472A;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:999px;font-size:13px;font-weight:600;margin:4px 6px">Rate Your Stay &amp; Review</a>'
        : '<a href="' + mapLink + '" style="display:inline-block;background:#A0472A;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:999px;font-size:13px;font-weight:600;margin:4px 6px">Open Google Maps Pin</a>');

  var secondaryBtn = (audience === 'guest' && type === 'CHECKOUT')
    ? '<a href="https://www.instagram.com/padharo_house" style="display:inline-block;background:#E1306C;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:999px;font-size:13px;font-weight:600;margin:4px 6px">Tag @padharo_house</a>'
    : '<a href="' + waLink + '" style="display:inline-block;background:#25D366;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:999px;font-size:13px;font-weight:600;margin:4px 6px">Chat on WhatsApp</a>';

  return '<!doctype html><html><body style="margin:0;padding:0;background:#F3ECE2;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica,Arial,sans-serif">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3ECE2;padding:24px 12px">' +
      '<tr><td align="center">' +
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#FFFFFF;border-radius:18px;overflow:hidden;border:1px solid #E6D8C5">' +

          // Header banner
          '<tr><td style="background:#2B211A;padding:22px 26px;text-align:center">' +
            '<img src="' + BRAND.logoUrl + '" alt="Padharo House" width="44" style="display:block;margin:0 auto 8px;border:0" />' +
            '<div style="font-family:Georgia,serif;font-size:24px;color:#FBF6EE;letter-spacing:.02em">Padharo House</div>' +
            '<div style="font-size:9px;letter-spacing:.24em;color:#D8B268;margin-top:4px">' + BRAND.tagline + '</div>' +
            '<div style="margin-top:14px"><span style="display:inline-block;background:' + m.pillBg + ';color:#ffffff;font-size:10px;letter-spacing:.14em;font-weight:700;padding:6px 14px;border-radius:999px">' + m.pill + '</span></div>' +
          '</td></tr>' +

          // Hero photo strip (skip for declined/test to keep clean)
          ((type === 'DECLINED' || type === 'TEST') ? '' :
            '<tr><td style="padding:0;line-height:0"><img src="' + BRAND.heroUrl + '" alt="Amer Fort view from Padharo House" width="620" style="width:100%;max-height:210px;object-fit:cover;display:block;border:0" /></td></tr>'
          ) +

          // Body
          '<tr><td style="padding:26px 26px 20px">' +
            '<h1 style="font-family:Georgia,serif;font-size:22px;color:#2B211A;margin:0 0 8px">' + m.title + '</h1>' +
            '<p style="font-size:14px;line-height:1.65;color:#4E443B;margin:0 0 20px">' +
              (audience === 'guest' ? 'Khamma Ghani <b>' + guestName + '</b>,<br>' : '') + m.lead +
            '</p>' +

            timelineBlock +

            // Details card
            '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border:1px solid #EFE4D4;border-radius:12px;overflow:hidden;margin-bottom:20px">' +
              rowsHtml +
            '</table>' +

            heritageStrip +

            // Finding us note (for guests)
            (audience === 'guest' && type !== 'DECLINED'
              ? '<p style="font-size:13px;line-height:1.6;color:#5A4F45;margin:16px 0 8px"><b>Finding us:</b> Hardly a <b>50 metre walk</b> opposite Amer Fort entrance. Ask your driver for the lane facing the fort, then call <b>' + escHtml(hostPhone) + '</b> — we will walk out to greet you.</p>'
              : '') +

            // CTA buttons
            '<div style="text-align:center;margin:20px 0 6px">' + primaryBtn + secondaryBtn + '</div>' +
          '</td></tr>' +

          // Footer
          '<tr><td style="background:#FAF3E8;padding:18px 24px;text-align:center;border-top:1px solid #EADBC6">' +
            '<div style="font-size:11px;color:#6E645A;line-height:1.6">' +
              '<b style="color:#2B211A">' + BRAND.name + '</b> · ' + BRAND.address + '<br>' +
              '<a href="' + BRAND.siteUrl + '" style="color:#A0472A;text-decoration:none">padharohouse.in</a> · ' +
              '<a href="mailto:' + BRAND.email + '" style="color:#A0472A;text-decoration:none">' + BRAND.email + '</a> · ' +
              escHtml(hostPhone) + '<br>' +
              '<span style="color:#8C7E70;font-size:10px">GSTIN ' + BRAND.gstin + ' · Entire private heritage suite</span>' +
            '</div>' +
          '</td></tr>' +

        '</table>' +
      '</td></tr>' +
    '</table>' +
  '</body></html>';
}

/* ---------------- Subject Lines ---------------- */
function subjectFor(type, d, audience) {
  var ref = d.bookingId ? ' ' + d.bookingId : '';
  var name = d.guestName || 'Guest';
  if (audience === 'guest') {
    if (type === 'CONFIRMED') return 'Padharo House — Booking' + ref + ' CONFIRMED! Your Amer Fort retreat awaits';
    if (type === 'DECLINED')  return 'Padharo House — Update on your booking request' + ref;
    if (type === 'CHECKOUT')  return 'Thank you for staying at Padharo House — share your memories!';
    if (type === 'ENQUIRY')   return 'Padharo House — We received your enquiry';
    if (type === 'ENQUIRY_REPLY') return 'Re: Your enquiry — Padharo House, Amer Fort';
    return 'Padharo House — Booking' + ref + ' received (awaiting verification)';
  }
  if (audience === 'caretaker') {
    return 'ARRIVAL ALERT' + ref + ' — ' + name + ' (' + (d.checkIn || '') + ' → ' + (d.checkOut || '') + ')';
  }
  if (type === 'CONFIRMED') return 'CONFIRMED' + ref + ' — ' + name + ' (' + fmtInr(d.totalAmount) + ')';
  if (type === 'DECLINED')  return 'DECLINED' + ref + ' — ' + name + ' (dates released)';
  if (type === 'CHECKOUT')  return 'CHECKED OUT' + ref + ' — ' + name + ' (review request sent)';
  if (type === 'REVIEW')    return 'NEW ' + (Number(d.rating) || 5) + '★ REVIEW — ' + name + (d.city ? ' (' + d.city + ')' : '');
  if (type === 'ENQUIRY')   return 'New Enquiry — ' + name + ' (' + (d.phone || '') + ')';
  if (type === 'TEST')      return 'Padharo House — Email automation test successful';
  return 'NEW BOOKING' + ref + ' — ' + name + ' (verify ' + (d.paymentRef || d.utr || 'payment') + ')';
}

/* ---------------- Entry Point ---------------- */
function doPost(e) {
  try {
    var d = JSON.parse(e.postData.contents || '{}');
    var type = String(d.type || 'BOOKING').toUpperCase();
    var sent = [];

    // 1. Guest email (unless caller disabled sendGuest: false)
    var guestEmail = String(d.email || '').trim();
    if (d.sendGuest !== false && type !== 'TEST' && guestEmail && guestEmail.indexOf('@') > 0) {
      MailApp.sendEmail({
        to: guestEmail,
        subject: subjectFor(type, d, 'guest'),
        htmlBody: buildEmailHtml(type, d, 'guest'),
        name: BRAND.name,
        replyTo: BRAND.email
      });
      sent.push({ to: guestEmail, role: 'guest' });
    }

    // 2. Role-based team emails (money hidden for caretakers!)
    var rec = (type === 'ENQUIRY_REPLY') ? { moneyEmails: [], caretakerEmails: [] } : resolveRecipients(type, d);
    rec.moneyEmails.forEach(function (email) {
      MailApp.sendEmail({
        to: email,
        subject: subjectFor(type, d, 'team'),
        htmlBody: buildEmailHtml(type, d, 'team'),
        name: BRAND.name,
        replyTo: (guestEmail && guestEmail.indexOf('@') > 0) ? guestEmail : BRAND.email
      });
      sent.push({ to: email, role: 'team' });
    });

    rec.caretakerEmails.forEach(function (email) {
      MailApp.sendEmail({
        to: email,
        subject: subjectFor(type, d, 'caretaker'),
        htmlBody: buildEmailHtml(type, d, 'caretaker'),
        name: BRAND.name,
        replyTo: BRAND.email
      });
      sent.push({ to: email, role: 'caretaker' });
    });

    return ContentService.createTextOutput(JSON.stringify({ ok: true, sent: sent.length }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/* Live iCal (.ics) feed for Airbnb / MakeMyTrip / Booking.com / Agoda:
   Use your Web App URL + ?feed=ical   (e.g. https://script.google.com/macros/s/.../exec?feed=ical)
   Reads publicly-readable `blocked_dates` (zero personal guest data exposed). */
function addDaysIso(iso, days) {
  var p = iso.split('-');
  var dt = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + days));
  return dt.toISOString().slice(0, 10);
}
function toIcsDate(iso) { return String(iso || '').replace(/-/g, '').slice(0, 8); }
function groupBlockedRanges(dates) {
  if (!dates.length) return [];
  var uniq = {}, i;
  for (i = 0; i < dates.length; i++) uniq[dates[i]] = true;
  var sorted = Object.keys(uniq).sort();
  var ranges = [], start = sorted[0], prev = sorted[0];
  for (i = 1; i < sorted.length; i++) {
    if (sorted[i] === addDaysIso(prev, 1)) {
      prev = sorted[i];
    } else {
      ranges.push([start, addDaysIso(prev, 1)]);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push([start, addDaysIso(prev, 1)]);
  return ranges;
}
function buildIcalFeed() {
  var base = 'https://firestore.googleapis.com/v1/projects/padharo-house/databases/(default)/documents/blocked_dates?pageSize=300';
  var dates = [], token = '';
  for (var page = 0; page < 10; page++) {
    var url = token ? base + '&pageToken=' + encodeURIComponent(token) : base;
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('Firestore HTTP ' + res.getResponseCode());
    var data = JSON.parse(res.getContentText() || '{}');
    var docs = data.documents || [];
    for (var i = 0; i < docs.length; i++) {
      var f = docs[i].fields || {};
      var dStr = (f.date && f.date.stringValue) || String(docs[i].name || '').split('/').pop();
      if (/^\d{4}-\d{2}-\d{2}$/.test(dStr)) dates.push(dStr);
    }
    if (!data.nextPageToken) break;
    token = data.nextPageToken;
  }
  var ranges = groupBlockedRanges(dates);
  var stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  var lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Padharo House//Direct Booking Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Padharo House — Blocked Dates',
    'X-WR-TIMEZONE:Asia/Kolkata'
  ];
  for (var r = 0; r < ranges.length; r++) {
    var s = ranges[r][0], e = ranges[r][1];
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + toIcsDate(s) + '-' + toIcsDate(e) + '@padharohouse.in',
      'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + toIcsDate(s),
      'DTEND;VALUE=DATE:' + toIcsDate(e),
      'SUMMARY:Reserved — Padharo House',
      'STATUS:CONFIRMED',
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

/* Health check OR live iCal feed (?feed=ical) when opened in a browser / OTA */
function doGet(e) {
  var feed = e && e.parameter && String(e.parameter.feed || '').toLowerCase();
  if (feed === 'ical' || feed === 'ics') {
    try {
      return ContentService.createTextOutput(buildIcalFeed())
        .setMimeType(ContentService.MimeType.ICAL);
    } catch (err) {
      return ContentService.createTextOutput('Calendar feed error: ' + err)
        .setMimeType(ContentService.MimeType.TEXT);
    }
  }
  return ContentService.createTextOutput('Padharo House Mailer is active.')
    .setMimeType(ContentService.MimeType.TEXT);
}
