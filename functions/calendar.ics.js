/**
 * Live RFC 5545 iCalendar (.ics) Export Feed for Airbnb / MakeMyTrip / Booking.com / Agoda
 * Endpoint: https://padharohouse.in/calendar.ics
 *
 * Reads publicly-readable `blocked_dates` from Firestore (`padharo-house`)
 * using zero secrets and zero personal data (guest names/phones are never exposed).
 */
const FIRESTORE_URL =
  'https://firestore.googleapis.com/v1/projects/padharo-house/databases/(default)/documents/blocked_dates?pageSize=300';

function toIcsDate(iso) {
  return String(iso || '').replace(/-/g, '').slice(0, 8);
}

function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function groupRanges(dates) {
  if (!dates.length) return [];
  const sorted = [...new Set(dates)].sort();
  const ranges = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    if (cur === addDays(prev, 1)) {
      prev = cur;
    } else {
      ranges.push([start, addDays(prev, 1)]); // DTEND is exclusive in iCal
      start = cur;
      prev = cur;
    }
  }
  ranges.push([start, addDays(prev, 1)]);
  return ranges;
}

async function fetchAllBlockedDates() {
  const dates = [];
  let pageToken = '';

  for (let page = 0; page < 10; page++) {
    const url = pageToken
      ? `${FIRESTORE_URL}&pageToken=${encodeURIComponent(pageToken)}`
      : FIRESTORE_URL;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Firestore REST error: ${res.status}`);
    const data = await res.json();

    const docs = Array.isArray(data.documents) ? data.documents : [];
    for (const doc of docs) {
      const f = doc.fields || {};
      const dateStr =
        (f.date && f.date.stringValue) ||
        String(doc.name || '').split('/').pop();
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        dates.push(dateStr);
      }
    }

    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  return dates;
}

export async function onRequestGet() {
  try {
    const dates = await fetchAllBlockedDates();
    const ranges = groupRanges(dates);
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Padharo House//Direct Booking Calendar//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:Padharo House — Blocked Dates',
      'X-WR-TIMEZONE:Asia/Kolkata'
    ];

    for (const [startIso, endIso] of ranges) {
      lines.push(
        'BEGIN:VEVENT',
        `UID:${toIcsDate(startIso)}-${toIcsDate(endIso)}@padharohouse.in`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${toIcsDate(startIso)}`,
        `DTEND;VALUE=DATE:${toIcsDate(endIso)}`,
        'SUMMARY:Reserved — Padharo House',
        'STATUS:CONFIRMED',
        'END:VEVENT'
      );
    }

    lines.push('END:VCALENDAR');

    return new Response(lines.join('\r\n') + '\r\n', {
      status: 200,
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'inline; filename="padharo-house-calendar.ics"',
        'Cache-Control': 'public, max-age=300, must-revalidate',
        'Access-Control-Allow-Origin': '*'
      }
    });
  } catch (err) {
    return new Response(`Calendar feed error: ${err.message}`, {
      status: 502,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}
