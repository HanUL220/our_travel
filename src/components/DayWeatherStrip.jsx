import React, { useEffect, useState, useRef } from 'react';
import { Droplets, MapPin } from 'lucide-react';
import { resolveDayWeatherTarget, fetchDailyHourlyWeather } from '../utils/weatherUtils';

export default function DayWeatherStrip({ dayGroup, allDayGroups, tripLocation, fallbackDate = '' }) {
  const dateStr = (dayGroup?.dayDate || fallbackDate || '').trim();
  const [weatherState, setWeatherState] = useState({ status: 'loading' });
  const [regionLabel, setRegionLabel] = useState('');
  const scrollRef = useRef(null);

  // Stable key representing places so weather re-evaluates if spots change
  const placesSignature = (dayGroup?.items || [])
    .filter((i) => i.type === 'place')
    .map((p) => `${p.placeName}:${p.lat}:${p.lng}`)
    .join('|');

  const allPlacesSignature = (allDayGroups || [])
    .flatMap((g) => g.items || [])
    .filter((i) => i.type === 'place')
    .map((p) => `${p.lat}:${p.lng}`)
    .join('|');

  useEffect(() => {
    let isCancelled = false;

    async function loadWeather() {
      if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        setWeatherState({ status: 'no_date' });
        return;
      }

      setWeatherState({ status: 'loading' });

      const target = await resolveDayWeatherTarget(dayGroup, allDayGroups, tripLocation);
      if (isCancelled) return;

      if (!target) {
        setWeatherState({ status: 'no_location' });
        return;
      }

      setRegionLabel(target.label || tripLocation || '');
      const result = await fetchDailyHourlyWeather(target.lat, target.lng, dateStr);
      if (isCancelled) return;

      setWeatherState(result);
    }

    loadWeather();

    return () => {
      isCancelled = true;
    };
  }, [dateStr, tripLocation, placesSignature, allPlacesSignature]);

  if (!dateStr || weatherState.status === 'no_date' || weatherState.status === 'invalid') {
    return null;
  }

  if (weatherState.status === 'no_location') {
    return (
      <div className="planner-weather-notice">
        <span>🌤️ 장소를 추가하면 해당 지역 날씨가 자동으로 표시됩니다.</span>
      </div>
    );
  }

  if (weatherState.status === 'too_far') {
    return (
      <div className="planner-weather-notice">
        <span>
          🗓️ {regionLabel ? `${regionLabel} · ` : ''}출발 16일 전부터 00~23시 시간별 날씨가 자동으로 표시됩니다.
        </span>
      </div>
    );
  }

  if (weatherState.status === 'loading') {
    return (
      <div className="planner-weather-notice is-loading">
        <div className="apple-spinner planner-weather-spinner" />
        <span>날씨 불러오는 중...</span>
      </div>
    );
  }

  if (weatherState.status !== 'ok') {
    return null;
  }

  const { summary, hours, isArchive } = weatherState;
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const isToday = dateStr === todayStr;
  const currentHour = now.getHours();

  return (
    <div className="planner-weather-card" aria-label={`${regionLabel} 시간별 날씨`}>
      {/* Top Summary Bar */}
      <div className="planner-weather-summary">
        <div className="planner-weather-summary-left">
          <span className="planner-weather-main-emoji">{summary.emoji}</span>
          <strong className="planner-weather-status">{summary.label}</strong>
          <span className="planner-weather-minmax">
            <span className="temp-min">{summary.minTemp}°</span>
            <span className="temp-sep">/</span>
            <span className="temp-max">{summary.maxTemp}°</span>
          </span>
          {summary.maxPrecipProb != null && summary.maxPrecipProb > 0 && (
            <span className="planner-weather-rain-badge">
              <Droplets size={11} />
              {summary.maxPrecipProb}%
            </span>
          )}
        </div>

        <div className="planner-weather-summary-right">
          {isArchive && <span className="planner-weather-past-tag">지난 날씨</span>}
          {regionLabel && (
            <span className="planner-weather-region-chip">
              <MapPin size={11} />
              {regionLabel}
            </span>
          )}
        </div>
      </div>

      {/* 00:00 ~ 23:00 Hourly Horizontal Scroll Strip */}
      <div ref={scrollRef} className="planner-weather-hours-scroll">
        {hours.map((h) => {
          const isNowHour = isToday && h.hour === currentHour;
          const showRainProb = h.precipProb != null && h.precipProb >= 20;
          const showRainMm = h.precipMm != null && h.precipMm > 0;

          return (
            <div
              key={h.hour}
              className={`planner-weather-hour-item ${isNowHour ? 'is-now' : ''}`}
              title={`${h.hourLabel} ${h.label} ${h.temp}°`}
            >
              <span className="weather-hour-label">{isNowHour ? '지금' : h.hourLabel}</span>
              <span className="weather-hour-emoji">{h.emoji}</span>
              <span className="weather-hour-temp">{h.temp != null ? `${h.temp}°` : '-'}</span>
              <span className="weather-hour-rain">
                {showRainProb ? `💧${h.precipProb}%` : showRainMm ? `💧${h.precipMm.toFixed(1)}` : ''}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
