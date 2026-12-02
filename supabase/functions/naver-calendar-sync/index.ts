// Supabase Edge Function: naver-calendar-sync
// Secrets required in Supabase Dashboard -> Edge Functions -> Secrets:
//   NAVER_CALENDAR_URL_1 = https://naver.me/x3cV46WI
//   NAVER_CALENDAR_URL_2 = https://naver.me/xeFkdNAw

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

// In-memory cache for resolved publishedKeys (lives across warm invocations)
const keyCache = new Map<string, string>();

async function resolvePublishedKey(rawUrl: string): Promise<string | null> {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (keyCache.has(trimmed)) {
    return keyCache.get(trimmed)!;
  }

  // If already contains publishedKey directly
  try {
    const parsed = new URL(trimmed);
    const directKey = parsed.searchParams.get('publishedKey');
    if (directKey) {
      keyCache.set(trimmed, directKey);
      return directKey;
    }
  } catch {
    // Not a full URL; treat as raw key if long hex-like string
    if (/^[a-f0-9]{20,}$/i.test(trimmed)) {
      keyCache.set(trimmed, trimmed);
      return trimmed;
    }
  }

  // Follow naver.me redirect to extract publishedKey
  const res = await fetch(trimmed, {
    method: 'GET',
    redirect: 'follow',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
    },
  });

  const finalUrl = res.url || '';
  try {
    const parsedFinal = new URL(finalUrl);
    const key = parsedFinal.searchParams.get('publishedKey');
    if (key) {
      keyCache.set(trimmed, key);
      return key;
    }
  } catch {
    // Fallback to HTML regex below
  }

  const html = await res.text();
  const match = html.match(/sPublishedKey\s*=\s*['"]([^'"]+)['"]/);
  if (match && match[1]) {
    keyCache.set(trimmed, match[1]);
    return match[1];
  }

  return null;
}

function adjustEndDate(endDateStr: string): string {
  // Naver stores exclusive midnight end dates as YYYY-MM-DD 00:00:00 for all-day / multi-day events
  if (endDateStr && endDateStr.endsWith('00:00:00')) {
    const datePart = endDateStr.slice(0, 10);
    const [y, m, d] = datePart.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d - 1));
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd} 23:59:59`;
  }
  return endDateStr;
}

interface NormalizedEvent {
  id: string;
  calendarKey: 'cal1' | 'cal2';
  calendarLabel: string;
  title: string;
  startDate: string; // YYYY-MM-DD HH:mm:ss
  endDate: string;   // YYYY-MM-DD HH:mm:ss
  startDay: string;  // YYYY-MM-DD
  endDay: string;    // YYYY-MM-DD
  startTime: string; // HH:mm or ''
  endTime: string;   // HH:mm or ''
  isAllDay: boolean;
  place: string;
  memo: string;
}

async function fetchNaverSchedules(
  publishedKey: string,
  startDate: string,
  endDate: string,
  calendarKey: 'cal1' | 'cal2',
  calendarLabel: string
): Promise<NormalizedEvent[]> {
  const ts = Date.now();
  const body = new URLSearchParams({
    bo: JSON.stringify({
      publishedKey,
      startDate: `${startDate} 00:00:00`,
      endDate: `${endDate} 00:00:00`,
    }),
  });

  const res = await fetch(`https://calendar.naver.com/ajax/public/GetScheduleList?ts=${ts}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'Referer': `https://calendar.naver.com/publicCalendar?publishedKey=${publishedKey}`,
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
    },
    body: body.toString(),
  });

  const json = await res.json();
  if (json.result !== 'success' || !Array.isArray(json.schedules)) {
    return [];
  }

  const events: NormalizedEvent[] = [];

  for (const raw of json.schedules) {
    const title = String(raw.content || '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&hearts;/g, '♥')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .trim();

    if (!title) continue;

    // scheduleType: 1 = anniversary, 2 = all-day, 3 = timed, 4 = multi-day
    const isAllDay = raw.scheduleType === 1 || raw.scheduleType === 2 || raw.scheduleType === 4;

    const occurrences: Array<{ startDate: string; endDate: string }> =
      raw.repetitive && Array.isArray(raw.repeatDateList) && raw.repeatDateList.length > 0
        ? raw.repeatDateList
        : [{ startDate: raw.startDate, endDate: raw.endDate }];

    occurrences.forEach((occ, idx) => {
      const sDate = occ.startDate || raw.startDate || '';
      const eDate = adjustEndDate(occ.endDate || raw.endDate || sDate);
      const startDay = sDate.slice(0, 10);
      const endDay = eDate.slice(0, 10) || startDay;

      const sTime = !isAllDay && sDate.length >= 16 ? sDate.slice(11, 16) : '';
      const eTime = !isAllDay && eDate.length >= 16 ? eDate.slice(11, 16) : '';

      events.push({
        id: `${calendarKey}_${raw.scheduleId || Math.random().toString(36).slice(2)}_${idx}`,
        calendarKey,
        calendarLabel,
        title,
        startDate: sDate,
        endDate: eDate,
        startDay,
        endDay: endDay < startDay ? startDay : endDay,
        startTime: sTime,
        endTime: eTime,
        isAllDay: isAllDay || endDay > startDay,
        place: raw.place || '',
        memo: raw.memo || '',
      });
    });
  }

  return events;
}

async function fetchNaverHolidays(year: number): Promise<Record<string, string>> {
  try {
    const ts = Date.now();
    const body = new URLSearchParams({
      bo: JSON.stringify({
        startDate: `${year}-01-01 00:00:00`,
        endDate: `${year}-12-31 23:59:59`,
      }),
    });

    const res = await fetch(`https://calendar.naver.com/ajax/GetHolidayList?ts=${ts}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'Referer': 'https://calendar.naver.com/',
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      },
      body: body.toString(),
    });

    const json = await res.json();
    const map: Record<string, string> = {};
    const list = json?.returnValue;
    if (Array.isArray(list)) {
      for (const item of list) {
        if (item.date && (item.type === 'holiday' || item.type === 'consecutive')) {
          const day = String(item.date).slice(0, 10);
          map[day] = map[day] ? `${map[day]}, ${item.name}` : item.name;
        }
      }
    }
    return map;
  } catch {
    return {};
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);
    let year = Number(url.searchParams.get('year'));
    let month = Number(url.searchParams.get('month'));

    if (req.method === 'POST') {
      try {
        const body = await req.json();
        if (body?.year) year = Number(body.year);
        if (body?.month) month = Number(body.month);
      } catch {
        // ignore empty POST body
      }
    }

    const now = new Date();
    if (!year || year < 2000 || year > 2100) year = now.getFullYear();
    if (!month || month < 1 || month > 12) month = now.getMonth() + 1;

    // Pad range by 7 days before & after month to cover leading/trailing calendar grid days
    const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
    const startRange = new Date(firstOfMonth.getTime() - 7 * 24 * 60 * 60 * 1000);
    const lastOfMonth = new Date(Date.UTC(year, month, 0));
    const endRange = new Date(lastOfMonth.getTime() + 8 * 24 * 60 * 60 * 1000);

    const fmt = (d: Date) =>
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;

    const startDate = fmt(startRange);
    const endDate = fmt(endRange);

    const url1 = Deno.env.get('NAVER_CALENDAR_URL_1') || '';
    const url2 = Deno.env.get('NAVER_CALENDAR_URL_2') || '';

    const [key1, key2] = await Promise.all([
      resolvePublishedKey(url1),
      resolvePublishedKey(url2),
    ]);

    const [events1, events2, holidays] = await Promise.all([
      key1 ? fetchNaverSchedules(key1, startDate, endDate, 'cal1', '약속') : Promise.resolve([]),
      key2 ? fetchNaverSchedules(key2, startDate, endDate, 'cal2', '링링') : Promise.resolve([]),
      fetchNaverHolidays(year),
    ]);

    const allEvents = [...events1, ...events2].sort((a, b) => {
      if (a.startDay !== b.startDay) return a.startDay.localeCompare(b.startDay);
      if (a.isAllDay !== b.isAllDay) return a.isAllDay ? -1 : 1;
      return (a.startTime || '').localeCompare(b.startTime || '');
    });

    return new Response(
      JSON.stringify({
        ok: true,
        year,
        month,
        calendarsConnected: {
          cal1: Boolean(key1),
          cal2: Boolean(key2),
        },
        events: allEvents,
        holidays,
        syncedAt: new Date().toISOString(),
      }),
      {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json; charset=utf-8',
        },
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : 'Unknown error',
      }),
      {
        status: 500,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json; charset=utf-8',
        },
      }
    );
  }
});
