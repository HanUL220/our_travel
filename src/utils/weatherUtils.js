// Travel Planner Daily & Hourly (00:00 ~ 23:00) Weather Utility
// Uses Open-Meteo (free, no API key required, best-match Korean/ECMWF/JMA high-res models)

import { KNOWN_LOCATIONS, searchKakaoPlaces, isKakaoMapConfigured } from './geoUtils';

const weatherCache = new Map();
const locationCoordCache = new Map();

// WMO Weather interpretation codes -> Korean label & emoji (day / night aware)
export function getWeatherDisplay(code, isDay = 1) {
  const c = Number(code);
  const night = isDay === 0;

  if (c === 0) return { label: '맑음', emoji: night ? '🌙' : '☀️' };
  if (c === 1) return { label: '대체로 맑음', emoji: night ? '🌙' : '🌤️' };
  if (c === 2) return { label: '구름 조금', emoji: night ? '☁️' : '⛅' };
  if (c === 3) return { label: '흐림', emoji: '☁️' };
  if (c === 45 || c === 48) return { label: '안개', emoji: '🌫️' };
  if (c >= 51 && c <= 57) return { label: '이슬비', emoji: '🌦️' };
  if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return { label: '비', emoji: '🌧️' };
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return { label: '눈', emoji: '🌨️' };
  if (c >= 95 && c <= 99) return { label: '뇌우', emoji: '⛈️' };
  return { label: '맑음', emoji: night ? '🌙' : '☀️' };
}

// Haversine distance in km between two GPS points
function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Check if a place looks like a departure transport hub (airport, KTX/SRT station, terminal, home)
function isLikelyDepartureHub(name = '') {
  const clean = String(name).trim();
  return /(공항|역$|역\s|ktx|srt|터미널|우리\s*집|집$|출발)/i.test(clean);
}

// Extract concise Korean city/region label from address or place name
export function extractShortRegionName(address = '', fallbackName = '') {
  const addr = String(address || '').trim();
  if (addr) {
    const tokens = addr.split(/\s+/).filter(Boolean);
    if (tokens.length >= 2) {
      const first = tokens[0];
      const second = tokens[1];
      if (/^(서울|부산|대구|인천|광주|대전|울산|세종)/.test(first)) {
        const city = first.replace(/(특별시|광역시|특별자치시)$/, '');
        return `${city} ${second}`;
      }
      if (/^제주/.test(first)) {
        return second.replace(/시$/, '') === '서귀포' ? '서귀포' : '제주';
      }
      // 도 단위 (강원, 경기, 충북, 충남, 전북, 전남, 경북, 경남) -> 시/군 반환
      return second.replace(/(시|군)$/, '');
    }
    if (tokens.length === 1) {
      return tokens[0].replace(/(특별자치도|특별자치시|특별시|광역시|도)$/, '');
    }
  }
  return String(fallbackName || '').trim().slice(0, 12);
}

function getValidPlaces(items = []) {
  return items.filter(
    (item) =>
      item &&
      item.type === 'place' &&
      item.lat != null &&
      item.lng != null &&
      !isNaN(Number(item.lat)) &&
      !isNaN(Number(item.lng))
  );
}

/**
 * Pick the best destination spot from a list of places, smartly excluding
 * departure hubs (e.g., Gimpo Airport / Seoul Station) when traveling elsewhere.
 */
function pickRepresentativeSpot(places) {
  if (!places || places.length === 0) return null;
  if (places.length === 1) return places[0];

  const first = places[0];
  const rest = places.slice(1);

  // Average lat/lng of remaining spots
  const restAvgLat = rest.reduce((sum, p) => sum + Number(p.lat), 0) / rest.length;
  const restAvgLng = rest.reduce((sum, p) => sum + Number(p.lng), 0) / rest.length;
  const distFromFirst = haversineKm(Number(first.lat), Number(first.lng), restAvgLat, restAvgLng);

  // If the first spot is far (> 40km) from the rest OR is a departure hub far (> 15km) from the rest, skip it
  const candidates =
    distFromFirst > 40 || (isLikelyDepartureHub(first.placeName) && distFromFirst > 15)
      ? rest
      : places;

  // Prefer a non-hub spot among candidates (e.g., actual sightseeing/hotel/restaurant)
  const nonHub = candidates.find((p) => !isLikelyDepartureHub(p.placeName));
  return nonHub || candidates[candidates.length - 1];
}

// Well-known Korean city/province fallback centers for tripLocation text matching
const REGION_CENTER_MAP = {
  '서울': { lat: 37.5665, lng: 126.9780, label: '서울' },
  '제주': { lat: 33.4996, lng: 126.5312, label: '제주' },
  '서귀포': { lat: 33.2541, lng: 126.5601, label: '서귀포' },
  '부산': { lat: 35.1796, lng: 129.0756, label: '부산' },
  '강릉': { lat: 37.7519, lng: 128.8761, label: '강릉' },
  '속초': { lat: 38.2070, lng: 128.5918, label: '속초' },
  '양양': { lat: 38.0754, lng: 128.6189, label: '양양' },
  '춘천': { lat: 37.8813, lng: 127.7298, label: '춘천' },
  '고성': { lat: 38.3806, lng: 128.4678, label: '고성' },
  '평창': { lat: 37.3705, lng: 128.3900, label: '평창' },
  '가평': { lat: 37.8315, lng: 127.5095, label: '가평' },
  '양평': { lat: 37.4917, lng: 127.4876, label: '양평' },
  '파주': { lat: 37.7599, lng: 126.7802, label: '파주' },
  '인천': { lat: 37.4563, lng: 126.7052, label: '인천' },
  '강화': { lat: 37.7465, lng: 126.4879, label: '강화' },
  '수원': { lat: 37.2636, lng: 127.0286, label: '수원' },
  '용인': { lat: 37.2411, lng: 127.1776, label: '용인' },
  '경주': { lat: 35.8562, lng: 129.2247, label: '경주' },
  '포항': { lat: 36.0190, lng: 129.3435, label: '포항' },
  '대구': { lat: 35.8714, lng: 128.6014, label: '대구' },
  '울산': { lat: 35.5384, lng: 129.3114, label: '울산' },
  '통영': { lat: 34.8544, lng: 128.4332, label: '통영' },
  '거제': { lat: 34.8806, lng: 128.6211, label: '거제' },
  '남해': { lat: 34.8377, lng: 127.8924, label: '남해' },
  '여수': { lat: 34.7604, lng: 127.6622, label: '여수' },
  '순천': { lat: 34.9507, lng: 127.4872, label: '순천' },
  '전주': { lat: 35.8242, lng: 127.1480, label: '전주' },
  '군산': { lat: 35.9677, lng: 126.7366, label: '군산' },
  '광주': { lat: 35.1595, lng: 126.8526, label: '광주' },
  '목포': { lat: 34.8118, lng: 126.3922, label: '목포' },
  '담양': { lat: 35.3212, lng: 126.9882, label: '담양' },
  '대전': { lat: 36.3504, lng: 127.3845, label: '대전' },
  '태안': { lat: 36.7456, lng: 126.2979, label: '태안' },
  '보령': { lat: 36.3334, lng: 126.6129, label: '보령' },
  '단양': { lat: 36.9845, lng: 128.3655, label: '단양' },
  '제천': { lat: 37.1326, lng: 128.1910, label: '제천' },
  '청주': { lat: 36.6424, lng: 127.4890, label: '청주' },
  '안동': { lat: 36.5684, lng: 128.7294, label: '안동' },
  '울릉': { lat: 37.4844, lng: 130.9057, label: '울릉도' }
};

/**
 * Smartly resolves the target { lat, lng, label } for a specific day in a trip planner.
 * Priority:
 *  1) Valid place spots in THIS day (excluding departure hub like Gimpo Airport / Seoul Station)
 *  2) Valid place spots across ALL days of this trip (handles non-geo titles like "크리스마스")
 *  3) Region name text match (KNOWN_LOCATIONS / Korean cities / Kakao Places)
 */
export async function resolveDayWeatherTarget(dayGroup, allDayGroups = [], tripLocation = '') {
  // 1. Places inside this specific day
  const dayPlaces = getValidPlaces(dayGroup?.items || []);
  const daySpot = pickRepresentativeSpot(dayPlaces);
  if (daySpot) {
    return {
      lat: Number(daySpot.lat),
      lng: Number(daySpot.lng),
      label: extractShortRegionName(daySpot.address, daySpot.placeName)
    };
  }

  // 2. Fallback to places across all days in this trip
  const allPlaces = allDayGroups.flatMap((g) => getValidPlaces(g?.items || []));
  const tripSpot = pickRepresentativeSpot(allPlaces);
  if (tripSpot) {
    return {
      lat: Number(tripSpot.lat),
      lng: Number(tripSpot.lng),
      label: extractShortRegionName(tripSpot.address, tripSpot.placeName)
    };
  }

  // 3. Fallback to tripLocation text (only if it matches a real Korean place/region)
  const cleanLoc = String(tripLocation || '').trim();
  if (!cleanLoc) return null;

  if (locationCoordCache.has(cleanLoc)) {
    return locationCoordCache.get(cleanLoc);
  }

  // 3a. Direct match in REGION_CENTER_MAP
  for (const [key, info] of Object.entries(REGION_CENTER_MAP)) {
    if (cleanLoc.includes(key)) {
      locationCoordCache.set(cleanLoc, info);
      return info;
    }
  }

  // 3b. Direct match in KNOWN_LOCATIONS
  for (const [name, info] of Object.entries(KNOWN_LOCATIONS)) {
    if (cleanLoc.includes(name) || name.includes(cleanLoc)) {
      const resolved = {
        lat: Number(info.lat),
        lng: Number(info.lng),
        label: extractShortRegionName(info.address, name)
      };
      locationCoordCache.set(cleanLoc, resolved);
      return resolved;
    }
  }

  // 3c. Try Kakao Places keyword search if configured (e.g., "성수", "을지로", "해리단길")
  if (isKakaoMapConfigured() && cleanLoc.length >= 2) {
    try {
      const results = await searchKakaoPlaces(cleanLoc, 1);
      if (Array.isArray(results) && results.length > 0 && results[0].lat && results[0].lng) {
        const top = results[0];
        const resolved = {
          lat: Number(top.lat),
          lng: Number(top.lng),
          label: extractShortRegionName(top.address, top.name)
        };
        locationCoordCache.set(cleanLoc, resolved);
        return resolved;
      }
    } catch {
      // ignore
    }
  }

  locationCoordCache.set(cleanLoc, null);
  return null;
}

/**
 * Fetch 00:00 ~ 23:00 hourly weather + daily summary for a specific date & coordinate.
 */
export async function fetchDailyHourlyWeather(lat, lng, dateStr) {
  if (lat == null || lng == null || !dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return { status: 'invalid' };
  }

  const latFixed = Number(lat).toFixed(3);
  const lngFixed = Number(lng).toFixed(3);
  const cacheKey = `${latFixed}_${lngFixed}_${dateStr}`;
  if (weatherCache.has(cacheKey)) {
    return weatherCache.get(cacheKey);
  }

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(`${dateStr}T00:00:00`);
  const diffDays = Math.round((target - today) / (1000 * 60 * 60 * 24));

  // Beyond 16-day forecast horizon
  if (diffDays > 15) {
    const res = {
      status: 'too_far',
      daysUntilForecast: diffDays - 15
    };
    weatherCache.set(cacheKey, res);
    return res;
  }

  const isArchive = diffDays < -2;

  try {
    const endpoint = isArchive
      ? `https://archive-api.open-meteo.com/v1/archive?latitude=${latFixed}&longitude=${lngFixed}&start_date=${dateStr}&end_date=${dateStr}&hourly=temperature_2m,precipitation,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=Asia%2FSeoul`
      : `https://api.open-meteo.com/v1/forecast?latitude=${latFixed}&longitude=${lngFixed}&start_date=${dateStr}&end_date=${dateStr}&hourly=temperature_2m,precipitation_probability,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FSeoul`;

    const response = await fetch(endpoint);
    if (!response.ok) {
      throw new Error(`Weather API error (${response.status})`);
    }

    const data = await response.json();
    const hourlyTimes = data?.hourly?.time || [];
    const hourlyTemps = data?.hourly?.temperature_2m || [];
    const hourlyCodes = data?.hourly?.weather_code || [];
    const hourlyIsDay = data?.hourly?.is_day || [];
    const hourlyPrecipProb = data?.hourly?.precipitation_probability || [];
    const hourlyPrecipMm = data?.hourly?.precipitation || [];

    const hours = [];
    for (let i = 0; i < hourlyTimes.length; i++) {
      const timeStr = String(hourlyTimes[i] || '');
      if (!timeStr.startsWith(dateStr)) continue;
      const hourNum = Number(timeStr.slice(11, 13));
      const code = hourlyCodes[i] ?? 0;
      const isDay = hourlyIsDay[i] ?? (hourNum >= 6 && hourNum <= 18 ? 1 : 0);
      const display = getWeatherDisplay(code, isDay);

      hours.push({
        hour: hourNum,
        hourLabel: `${String(hourNum).padStart(2, '0')}시`,
        temp: hourlyTemps[i] != null ? Math.round(hourlyTemps[i]) : null,
        precipProb: !isArchive && hourlyPrecipProb[i] != null ? Math.round(hourlyPrecipProb[i]) : null,
        precipMm: isArchive && hourlyPrecipMm[i] != null ? Number(hourlyPrecipMm[i]) : null,
        code,
        emoji: display.emoji,
        label: display.label
      });
    }

    if (hours.length === 0) {
      return { status: 'unavailable' };
    }

    const dailyCode = data?.daily?.weather_code?.[0] ?? hours[12]?.code ?? hours[0]?.code ?? 0;
    const dailyDisplay = getWeatherDisplay(dailyCode, 1);
    const minTemp =
      data?.daily?.temperature_2m_min?.[0] != null
        ? Math.round(data.daily.temperature_2m_min[0])
        : Math.min(...hours.map((h) => h.temp).filter((t) => t != null));
    const maxTemp =
      data?.daily?.temperature_2m_max?.[0] != null
        ? Math.round(data.daily.temperature_2m_max[0])
        : Math.max(...hours.map((h) => h.temp).filter((t) => t != null));
    const maxPrecipProb =
      !isArchive && data?.daily?.precipitation_probability_max?.[0] != null
        ? Math.round(data.daily.precipitation_probability_max[0])
        : null;

    const result = {
      status: 'ok',
      isArchive,
      dateStr,
      summary: {
        emoji: dailyDisplay.emoji,
        label: dailyDisplay.label,
        minTemp,
        maxTemp,
        maxPrecipProb
      },
      hours
    };

    weatherCache.set(cacheKey, result);
    return result;
  } catch (err) {
    console.warn('Failed to fetch weather:', err);
    return { status: 'error' };
  }
}
