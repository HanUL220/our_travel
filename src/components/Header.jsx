import React from 'react';
import { Heart, Sun, Moon, Plus } from 'lucide-react';

export default function Header({ theme, toggleTheme, onOpenNewPost, onOpenDDayModal, startDate = "2026-06-20" }) {
  // Calculate D-day accurately (Day 1 starts on startDate 2026-06-20)
  const calculateDDay = (dateStr) => {
    const start = new Date(dateStr + "T00:00:00");
    const today = new Date();
    const now = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const diffTime = now.getTime() - start.getTime();
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24)) + 1;
    return diffDays;
  };

  const dDay = calculateDDay(startDate);
  const dDayText = dDay > 0 ? `D+${dDay}일` : `D${dDay}일`;

  return (
    <header className="site-header">
      <div className="header-inner">
        <a
          href="./"
          className="brand-logo"
          onClick={(e) => {
            e.preventDefault();
            window.location.reload();
          }}
          title="홈페이지 새로고침"
        >
          <Heart className="brand-icon" size={17} fill="currentColor" />
          <span>Our Travel</span>
        </a>

        <div className="header-actions">
          <button
            type="button"
            className="dday-badge is-clickable"
            onClick={onOpenDDayModal}
            title={`우리가 시작한 날: ${startDate} (눌러서 영상 보기)`}
          >
            <span className="dday-dot" />
            <span className="dday-text">
              <span className="dday-label-desktop">함께한 지 </span>
              <strong>{dDayText}</strong>
            </span>
          </button>

          <button 
            className="btn-icon" 
            onClick={toggleTheme} 
            title={theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
            aria-label="테마 전환"
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>

          <button className="apple-btn-primary" onClick={onOpenNewPost}>
            <Plus size={15} />
            <span>추억 기록</span>
          </button>
        </div>
      </div>
    </header>
  );
}
