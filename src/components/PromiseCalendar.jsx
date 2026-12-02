import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { ArrowLeft, RotateCw, ChevronLeft, ChevronRight, Clock, MapPin, AlertCircle } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../utils/supabaseClient';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toDateKey(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function decodeHtmlEntities(str) {
  if (!str || typeof str !== 'string') return '';
  if (!str.includes('&')) return str;
  const textarea = document.createElement('textarea');
  textarea.innerHTML = str;
  return textarea.value;
}

function formatKoreanTime(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  const period = h < 12 ? '오전' : '오후';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${period} ${h12}시` : `${period} ${h12}:${pad2(m)}`;
}

function buildMonthGrid(year, month) {
  const firstDay = new Date(year, month - 1, 1);
  const startWeekday = firstDay.getDay(); // 0 = Sun
  const daysInMonth = new Date(year, month, 0).getDate();
  const prevMonthDays = new Date(year, month - 1, 0).getDate();

  const cells = [];

  // Leading days from previous month
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  for (let i = startWeekday - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    cells.push({
      dateKey: toDateKey(prevYear, prevMonth, d),
      year: prevYear,
      month: prevMonth,
      day: d,
      isCurrentMonth: false
    });
  }

  // Current month days
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      dateKey: toDateKey(year, month, d),
      year,
      month,
      day: d,
      isCurrentMonth: true
    });
  }

  // Trailing days from next month to fill complete weeks (35 or 42 cells)
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const remainder = cells.length % 7;
  const trailingCount = remainder === 0 ? 0 : 7 - remainder;
  for (let d = 1; d <= trailingCount; d++) {
    cells.push({
      dateKey: toDateKey(nextYear, nextMonth, d),
      year: nextYear,
      month: nextMonth,
      day: d,
      isCurrentMonth: false
    });
  }

  return cells;
}

export default function PromiseCalendar({ onResetView }) {
  const now = new Date();
  const todayKey = toDateKey(now.getFullYear(), now.getMonth() + 1, now.getDate());

  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth() + 1);
  const [selectedDateKey, setSelectedDateKey] = useState(todayKey);
  const [calendarFilter, setCalendarFilter] = useState('all'); // 'all' | 'cal1' | 'cal2'

  const [events, setEvents] = useState([]);
  const [holidays, setHolidays] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [isRotating, setIsRotating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const fetchCalendarData = useCallback(async (year, month, isManual = false) => {
    if (isManual) setIsRotating(true);
    setIsLoading(true);
    setErrorMsg('');

    try {
      if (!isSupabaseConfigured || !supabase) {
        throw new Error('Supabase가 설정되지 않았습니다.');
      }

      const { data, error } = await supabase.functions.invoke('naver-calendar-sync', {
        body: { year, month }
      });

      if (error) {
        throw new Error(error.message || '캘린더 동기화 함수 호출에 실패했습니다.');
      }

      if (!data || !data.ok) {
        throw new Error(data?.error || '네이버 캘린더 일정을 불러오지 못했습니다.');
      }

      const decodedEvents = Array.isArray(data.events)
        ? data.events.map(ev => ({
            ...ev,
            title: decodeHtmlEntities(ev.title),
            place: decodeHtmlEntities(ev.place),
            memo: decodeHtmlEntities(ev.memo)
          }))
        : [];
      setEvents(decodedEvents);
      setHolidays(data.holidays && typeof data.holidays === 'object' ? data.holidays : {});
    } catch (err) {
      console.error('Unified calendar sync error:', err);
      setErrorMsg(err.message || '일정을 불러오는 중 문제가 발생했습니다.');
    } finally {
      setIsLoading(false);
      if (isManual) {
        setTimeout(() => setIsRotating(false), 600);
      }
    }
  }, []);

  useEffect(() => {
    fetchCalendarData(viewYear, viewMonth, false);
  }, [viewYear, viewMonth, fetchCalendarData]);

  const handlePrevMonth = () => {
    if (viewMonth === 1) {
      setViewYear(y => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth(m => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 12) {
      setViewYear(y => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth(m => m + 1);
    }
  };

  const handleGoToday = () => {
    const t = new Date();
    const y = t.getFullYear();
    const m = t.getMonth() + 1;
    const d = t.getDate();
    setViewYear(y);
    setViewMonth(m);
    setSelectedDateKey(toDateKey(y, m, d));
  };

  const handleReload = () => {
    fetchCalendarData(viewYear, viewMonth, true);
  };

  // Filtered events
  const filteredEvents = useMemo(() => {
    if (calendarFilter === 'all') return events;
    return events.filter(ev => ev.calendarKey === calendarFilter);
  }, [events, calendarFilter]);

  // Build month grid cells
  const gridCells = useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);

  // Map dateKey -> array of events covering that day
  const eventsByDate = useMemo(() => {
    const map = {};
    for (const cell of gridCells) {
      map[cell.dateKey] = [];
    }

    for (const ev of filteredEvents) {
      for (const cell of gridCells) {
        if (cell.dateKey >= ev.startDay && cell.dateKey <= ev.endDay) {
          map[cell.dateKey].push(ev);
        }
      }
    }

    return map;
  }, [gridCells, filteredEvents]);

  const selectedDayEvents = eventsByDate[selectedDateKey] || [];
  const selectedHoliday = holidays[selectedDateKey] || '';

  const selectedDateLabel = useMemo(() => {
    if (!selectedDateKey) return '';
    const [y, m, d] = selectedDateKey.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return `${y}년 ${m}월 ${d}일 (${WEEKDAYS[dt.getDay()]})`;
  }, [selectedDateKey]);

  return (
    <div className="promise-calendar-container animate-fade-in">
      {/* Top Header Navigation */}
      <div className="calendar-view-header">
        <button
          type="button"
          className="map-back-btn"
          onClick={onResetView}
          title="전체 타임라인 피드로 돌아가기"
        >
          <ArrowLeft size={16} />
          <span>전체 피드로 돌아가기</span>
        </button>

        <div className="calendar-header-actions">
          {/* Calendar Filter Tabs */}
          <div className="mac-cal-filter-group" role="tablist" aria-label="캘린더 필터">
            <button
              type="button"
              className={`mac-cal-filter-btn ${calendarFilter === 'all' ? 'active' : ''}`}
              onClick={() => setCalendarFilter('all')}
            >
              전체
            </button>
            <button
              type="button"
              className={`mac-cal-filter-btn ${calendarFilter === 'cal1' ? 'active' : ''}`}
              onClick={() => setCalendarFilter('cal1')}
            >
              <span className="mac-cal-legend-dot is-cal1" />
              약속
            </button>
            <button
              type="button"
              className={`mac-cal-filter-btn ${calendarFilter === 'cal2' ? 'active' : ''}`}
              onClick={() => setCalendarFilter('cal2')}
            >
              <span className="mac-cal-legend-dot is-cal2" />
              링링
            </button>
          </div>

          <div className="live-sync-indicator" title="네이버 캘린더 2개와 실시간 연동 중">
            <span className="pulse-dot" />
            <span className="sync-text">실시간 연동</span>
          </div>

          <button
            type="button"
            className={`calendar-action-btn ${isRotating ? 'rotating' : ''}`}
            onClick={handleReload}
            title="캘린더 새로고침"
          >
            <RotateCw size={15} />
            <span className="action-btn-text">새로고침</span>
          </button>
        </div>
      </div>

      {/* Main Mac-style Unified Calendar Card */}
      <div className="mac-calendar-card">
        {/* Month Toolbar */}
        <div className="mac-calendar-toolbar">
          <h2 className="mac-calendar-month-title">
            {viewYear}년 {viewMonth}월
          </h2>

          <div className="mac-calendar-nav-group">
            <button
              type="button"
              className="mac-cal-nav-btn"
              onClick={handlePrevMonth}
              aria-label="이전 달"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              className="mac-cal-today-btn"
              onClick={handleGoToday}
            >
              오늘
            </button>
            <button
              type="button"
              className="mac-cal-nav-btn"
              onClick={handleNextMonth}
              aria-label="다음 달"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>

        {/* Error Banner */}
        {errorMsg && (
          <div className="mac-cal-error-banner">
            <AlertCircle size={16} />
            <span>{errorMsg}</span>
            <button type="button" onClick={handleReload} className="mac-cal-retry-btn">
              다시 시도
            </button>
          </div>
        )}

        {/* Weekday Header Row */}
        <div className="mac-cal-weekdays">
          {WEEKDAYS.map((day, idx) => (
            <div
              key={day}
              className={`mac-cal-weekday ${idx === 0 ? 'is-sun' : idx === 6 ? 'is-sat' : ''}`}
            >
              {day}
            </div>
          ))}
        </div>

        {/* Calendar Grid */}
        <div className={`mac-cal-grid-wrap ${isLoading ? 'is-loading' : ''}`}>
          {isLoading && (
            <div className="mac-cal-loading-bar">
              <div className="apple-spinner" />
            </div>
          )}

          <div className="mac-cal-grid">
            {gridCells.map((cell, idx) => {
              const weekday = idx % 7;
              const isToday = cell.dateKey === todayKey;
              const isSelected = cell.dateKey === selectedDateKey;
              const holidayName = holidays[cell.dateKey];
              const dayEvents = eventsByDate[cell.dateKey] || [];
              const maxVisibleDesktop = 4;
              const overflowCount = Math.max(0, dayEvents.length - maxVisibleDesktop);

              return (
                <div
                  key={cell.dateKey}
                  className={[
                    'mac-cal-cell',
                    !cell.isCurrentMonth ? 'is-outside' : '',
                    isToday ? 'is-today' : '',
                    isSelected ? 'is-selected' : '',
                    weekday === 0 || holidayName ? 'is-holiday-day' : '',
                    weekday === 6 ? 'is-sat-day' : ''
                  ].filter(Boolean).join(' ')}
                  onClick={() => setSelectedDateKey(cell.dateKey)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedDateKey(cell.dateKey);
                    }
                  }}
                >
                  {/* Day Number Row */}
                  <div className="mac-cal-cell-top">
                    <span className={`mac-cal-day-num ${isToday ? 'is-today-circle' : ''}`}>
                      {cell.day === 1 && !isToday ? `${cell.month}월 1일` : `${cell.day}`}
                    </span>
                  </div>

                  {/* Events List inside cell */}
                  <div className="mac-cal-cell-events">
                    {holidayName && (
                      <div className="mac-cal-event-pill is-holiday" title={holidayName}>
                        <span className="mac-cal-event-title">{holidayName}</span>
                      </div>
                    )}

                    {dayEvents.slice(0, maxVisibleDesktop).map((ev) => (
                      <div
                        key={`${cell.dateKey}-${ev.id}`}
                        className={[
                          'mac-cal-event-pill',
                          ev.calendarKey === 'cal1' ? 'is-cal1' : 'is-cal2',
                          ev.isAllDay ? 'is-allday' : 'is-timed'
                        ].join(' ')}
                        title={`${ev.title}${ev.startTime ? ` (${formatKoreanTime(ev.startTime)})` : ''}`}
                      >
                        {!ev.isAllDay && <span className="mac-cal-event-bar" />}
                        <span className="mac-cal-event-title">{ev.title}</span>
                        {!ev.isAllDay && ev.startTime && (
                          <span className="mac-cal-event-time">{formatKoreanTime(ev.startTime)}</span>
                        )}
                      </div>
                    ))}

                    {overflowCount > 0 && (
                      <div className="mac-cal-more-count">+{overflowCount}개 더보기</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Selected Day Agenda Panel (Great for both Mobile & Desktop detail view) */}
      <div className="mac-cal-agenda-card">
        <div className="mac-cal-agenda-header">
          <div className="mac-cal-agenda-title-wrap">
            <h3 className="mac-cal-agenda-date">{selectedDateLabel}</h3>
            {selectedHoliday && (
              <span className="mac-cal-agenda-holiday">{selectedHoliday}</span>
            )}
          </div>
          <span className="mac-cal-agenda-count">
            일정 {selectedDayEvents.length}건
          </span>
        </div>

        {selectedDayEvents.length === 0 ? (
          <div className="mac-cal-agenda-empty">
            등록된 일정이 없습니다.
          </div>
        ) : (
          <div className="mac-cal-agenda-list">
            {selectedDayEvents.map((ev) => (
              <div
                key={`agenda-${ev.id}`}
                className={`mac-cal-agenda-item ${ev.calendarKey === 'cal1' ? 'is-cal1' : 'is-cal2'}`}
              >
                <div className="mac-cal-agenda-indicator" />
                <div className="mac-cal-agenda-body">
                  <div className="mac-cal-agenda-item-top">
                    <span className={`mac-cal-agenda-tag ${ev.calendarKey === 'cal1' ? 'is-cal1' : 'is-cal2'}`}>
                      {ev.calendarKey === 'cal1' ? '약속' : '링링'}
                    </span>
                    <strong className="mac-cal-agenda-item-title">{ev.title}</strong>
                  </div>
                  <div className="mac-cal-agenda-item-meta">
                    <span className="mac-cal-agenda-meta-chip">
                      <Clock size={12} />
                      {ev.isAllDay
                        ? ev.startDay !== ev.endDay
                          ? `${ev.startDay.slice(5).replace('-', '.')} ~ ${ev.endDay.slice(5).replace('-', '.')} (종일)`
                          : '하루 종일'
                        : `${formatKoreanTime(ev.startTime)}${ev.endTime ? ` ~ ${formatKoreanTime(ev.endTime)}` : ''}`}
                    </span>
                    {ev.place && (
                      <span className="mac-cal-agenda-meta-chip">
                        <MapPin size={12} />
                        {ev.place}
                      </span>
                    )}
                  </div>
                  {ev.memo && (
                    <p className="mac-cal-agenda-memo">{ev.memo}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
