import React, { useEffect, useState } from 'react';
import { X, Heart, Download, Film, Loader2 } from 'lucide-react';
import { fetchDDayVideosFromSupabase } from '../utils/supabaseClient';

export default function DDayVideoModal({ startDate = '2026-06-20', onClose }) {
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState(null);

  // Calculate D-day (same formula as Header)
  const start = new Date(`${startDate}T00:00:00`);
  const today = new Date();
  const now = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const dDay = Math.floor((now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  const dDayText = dDay > 0 ? `D+${dDay}일` : `D${dDay}일`;
  const formattedStartDate = startDate.replace(/-/g, '.');

  useEffect(() => {
    let active = true;
    async function loadVideos() {
      setLoading(true);
      const list = await fetchDDayVideosFromSupabase();
      if (active) {
        setVideos(list);
        setLoading(false);
      }
    }
    loadVideos();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleDownload = async (video) => {
    if (!video?.url || downloadingId) return;
    setDownloadingId(video.id);
    try {
      // Trigger direct attachment download via Supabase ?download= parameter
      const link = document.createElement('a');
      link.href = video.downloadUrl || video.url;
      link.download = video.name || 'our_travel_video.mp4';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      setTimeout(() => setDownloadingId(null), 700);
    }
  };

  const isSingle = videos.length === 1;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className={`modal-card apple-modal-card dday-video-modal ${isSingle ? 'is-single' : 'is-multi'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="apple-modal-header">
          <div className="dday-modal-title-group">
            <span className="dday-modal-heart">
              <Heart size={15} fill="currentColor" />
            </span>
            <div className="dday-modal-title-text">
              <h3>함께한 지 {dDayText}</h3>
              <span>{formattedStartDate} ~</span>
            </div>
          </div>
          <button className="apple-close-btn" onClick={onClose} aria-label="닫기">
            <X size={18} />
          </button>
        </div>

        <div className="dday-video-modal-body">
          {loading ? (
            <div className="dday-video-state">
              <Loader2 size={26} className="dday-spin" />
              <p>동영상을 불러오는 중이에요...</p>
            </div>
          ) : videos.length === 0 ? (
            <div className="dday-video-state">
              <Film size={32} style={{ opacity: 0.45 }} />
              <p>아직 등록된 동영상이 없어요</p>
              <span>Supabase Storage의 dday-videos 버킷에 영상을 올려주세요.</span>
            </div>
          ) : (
            <div className={`dday-video-grid ${isSingle ? 'is-single' : ''}`}>
              {videos.map((video) => (
                <div key={video.id} className="dday-video-card">
                  <div className="dday-video-frame">
                    <video
                      src={video.url}
                      controls
                      playsInline
                      preload="metadata"
                      className="dday-video-player"
                    />
                  </div>
                  <button
                    type="button"
                    className="dday-video-download-btn"
                    onClick={() => handleDownload(video)}
                    disabled={downloadingId === video.id}
                  >
                    <Download size={15} />
                    <span>{downloadingId === video.id ? '저장 시작됨...' : '동영상 저장'}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
