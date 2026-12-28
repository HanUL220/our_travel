import React, { useEffect, useRef, useState } from 'react';
import { X, MapPin, Calendar, CalendarDays, Edit2, Trash2, Image as ImageIcon, ExternalLink } from 'lucide-react';
import { formatImageUrl } from '../utils/imageUtils';
import { formatDisplayDate } from '../utils/dateUtils';
import PlaceRouteTimeline from './PlaceRouteTimeline';

export default function PostDetailModal({ post, focusPlaceTarget = null, onClose, onEditPost, onDeletePost }) {
  const modalBodyRef = useRef(null);
  const contentRef = useRef(null);
  const placeBlockRefs = useRef({});
  const [highlightedBlockKey, setHighlightedBlockKey] = useState(null);

  // Resolve target block index once so we can also eager-load images above it
  const matchedBlockIndex = React.useMemo(() => {
    if (!post || !focusPlaceTarget || !Array.isArray(post.blocks)) return -1;
    let idx = -1;
    if (focusPlaceTarget.blockId != null) {
      idx = post.blocks.findIndex(
        (b) => b && b.type === 'place' && String(b.id) === String(focusPlaceTarget.blockId)
      );
    }
    if (idx < 0 && focusPlaceTarget.blockIndex != null) {
      const candidate = post.blocks[focusPlaceTarget.blockIndex];
      if (candidate && candidate.type === 'place') {
        idx = focusPlaceTarget.blockIndex;
      }
    }
    if (idx < 0 && focusPlaceTarget.placeName) {
      const targetName = focusPlaceTarget.placeName.trim();
      idx = post.blocks.findIndex(
        (b) => b && b.type === 'place' && (b.placeName || '').trim() === targetName
      );
    }
    return idx;
  }, [post, focusPlaceTarget]);

  useEffect(() => {
    if (!post || matchedBlockIndex < 0 || !Array.isArray(post.blocks)) {
      setHighlightedBlockKey(null);
      return;
    }

    const matchedBlock = post.blocks[matchedBlockIndex];
    const matchKey = String(matchedBlock?.id ?? matchedBlockIndex);
    setHighlightedBlockKey(matchKey);

    let userInteracted = false;
    const stopAutoScroll = () => {
      userInteracted = true;
    };

    const scrollContainer = modalBodyRef.current;
    if (scrollContainer) {
      scrollContainer.addEventListener('wheel', stopAutoScroll, { passive: true });
      scrollContainer.addEventListener('touchstart', stopAutoScroll, { passive: true });
      scrollContainer.addEventListener('pointerdown', stopAutoScroll, { passive: true });
    }

    const scrollToSpot = (behavior = 'auto') => {
      if (userInteracted) return;
      const el = placeBlockRefs.current[matchKey];
      if (el) {
        el.scrollIntoView({ behavior, block: 'center' });
      }
    };

    // Initial smooth scroll
    const t1 = setTimeout(() => scrollToSpot('smooth'), 100);
    // Keep target centered as uncached images & map above it finish loading
    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined' && contentRef.current) {
      resizeObserver = new ResizeObserver(() => {
        scrollToSpot('auto');
      });
      resizeObserver.observe(contentRef.current);
    }

    const tStopObserver = setTimeout(() => {
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
    }, 2600);

    const tClear = setTimeout(() => setHighlightedBlockKey(null), 3000);

    return () => {
      clearTimeout(t1);
      clearTimeout(tStopObserver);
      clearTimeout(tClear);
      if (resizeObserver) resizeObserver.disconnect();
      if (scrollContainer) {
        scrollContainer.removeEventListener('wheel', stopAutoScroll);
        scrollContainer.removeEventListener('touchstart', stopAutoScroll);
        scrollContainer.removeEventListener('pointerdown', stopAutoScroll);
      }
    };
  }, [post, matchedBlockIndex]);

  if (!post) return null;

  const handleDelete = () => {
    if (window.confirm('이 소중한 여행 추억을 정말 삭제하시겠습니까?')) {
      onDeletePost(post.id);
      onClose();
    }
  };

  const hasBlocks = post.blocks && Array.isArray(post.blocks) && post.blocks.length > 0;
  const isMultiDay = post.tripType === 'multi' || (post.startDate && post.endDate && post.startDate !== post.endDate) || post.date?.includes(' ~ ');
  const displayDateText = formatDisplayDate(post.date || post.startDate || '');

  // Extract all place blocks in sequential order
  const placeBlocks = hasBlocks 
    ? post.blocks.filter(b => b.type === 'place' && b.placeName && b.placeName.trim()) 
    : [];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card apple-modal-card" onClick={(e) => e.stopPropagation()}>
        {/* Apple Modal Header Bar */}
        <div className="apple-modal-header">
          <div className="apple-modal-actions">
            <button 
              className="apple-action-btn apple-edit-btn" 
              onClick={() => onEditPost(post)}
              title="게시글 수정"
            >
              <Edit2 size={14} />
              <span>수정</span>
            </button>
            <button 
              className="apple-action-btn apple-delete-btn" 
              onClick={handleDelete}
              title="게시글 삭제"
            >
              <Trash2 size={14} />
              <span>삭제</span>
            </button>
          </div>
          <button className="apple-close-btn" onClick={onClose} aria-label="닫기">
            <X size={18} />
          </button>
        </div>

        {/* Post Content Body */}
        <div className="apple-modal-body" ref={modalBodyRef}>
          <div ref={contentRef}>
          <div className="apple-detail-meta-row">
            <div className="apple-meta-item">
              {isMultiDay ? <CalendarDays size={14} className="meta-icon" /> : <Calendar size={14} className="meta-icon" />}
              <span>{displayDateText}</span>
              {post.durationText && (
                <span className="apple-duration-tag">{post.durationText}</span>
              )}
            </div>
            <div className="apple-meta-item">
              <MapPin size={14} className="meta-icon" />
              <span>{post.location}</span>
            </div>
          </div>

          <h1 className="apple-detail-title">{post.title}</h1>

          {/* Cover image if available */}
          {post.mainImage && (
            <div className="apple-cover-image-wrap">
              <img 
                src={formatImageUrl(post.mainImage)} 
                alt={post.title}
                className="apple-cover-image" 
                onError={(e) => {
                  e.target.style.display = 'none';
                }}
              />
            </div>
          )}

          {/* Real Place Map & Timeline Route (positioned directly below cover photo) */}
          {placeBlocks.length > 0 && (
            <PlaceRouteTimeline 
              places={placeBlocks} 
              regionHint={post.location} 
            />
          )}

          {/* Content Blocks */}
          <article className="apple-blog-content">
            {hasBlocks ? (
              post.blocks.map((block, idx) => {
                switch (block.type) {
                  case 'day':
                    return (
                      <div key={block.id || idx} className="apple-day-divider">
                        <div className="apple-day-pill">
                          <span className="apple-day-title">{block.dayTitle || '일정'}</span>
                          {block.dayDate && <span className="apple-day-date">{formatDisplayDate(block.dayDate)}</span>}
                        </div>
                        <div className="apple-day-line" />
                      </div>
                    );
                  case 'heading':
                    return (
                      <h3 key={block.id || idx} className="apple-block-heading">
                        {block.content}
                      </h3>
                    );
                  case 'text':
                    return (
                      <div key={block.id || idx} className="apple-block-text">
                        <p>{block.content}</p>
                      </div>
                    );
                  case 'place': {
                    if (!block.placeName || !block.placeName.trim()) return null;
                    const placeName = block.placeName.trim();
                    const placeIndex = placeBlocks.findIndex(p => p.id === block.id) + 1;
                    const googleMapUrl = block.lat && block.lng
                      ? `https://www.google.com/maps/search/?api=1&query=${block.lat},${block.lng}`
                      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(placeName)}`;
                    const naverMapUrl = `https://map.naver.com/v5/search/${encodeURIComponent(placeName)}`;

                    const blockKey = String(block.id ?? idx);
                    const isHighlighted = highlightedBlockKey === blockKey;

                    return (
                      <div
                        key={block.id || idx}
                        ref={(el) => {
                          if (el) placeBlockRefs.current[blockKey] = el;
                          else delete placeBlockRefs.current[blockKey];
                        }}
                        className={`apple-spot-badge-card ${isHighlighted ? 'is-spot-highlighted' : ''}`}
                      >
                        <div className="apple-spot-main-info">
                          <div className="apple-spot-number-badge">{placeIndex > 0 ? placeIndex : 1}</div>
                          <div>
                            <span className="apple-spot-name">{placeName}</span>
                            {block.address && block.address !== placeName && (
                              <div style={{ fontSize: '11.5px', color: 'var(--apple-muted)', marginTop: '2px' }}>
                                📍 {block.address}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="apple-spot-map-links">
                          <a 
                            href={naverMapUrl} 
                            target="_blank" 
                            rel="noopener noreferrer" 
                            className="apple-map-link-btn"
                            title="네이버 지도에서 위치 보기"
                          >
                            <span className="naver-n-icon-xs">N</span>
                            <span>네이버 지도</span>
                            <ExternalLink size={11} />
                          </a>
                        </div>
                      </div>
                    );
                  }
                  case 'image':
                    return (
                      <figure key={block.id || idx} className="apple-block-figure">
                        {block.url ? (
                          <img 
                            src={formatImageUrl(block.url)} 
                            alt={block.caption || '여행 사진'} 
                            className="apple-block-img"
                            loading={matchedBlockIndex >= 0 && idx < matchedBlockIndex ? 'eager' : 'lazy'}
                            onError={(e) => { e.target.style.display = 'none'; }}
                          />
                        ) : (
                          <div style={{ padding: '2rem', background: 'var(--apple-canvas)', borderRadius: 'var(--radius-card)', color: 'var(--apple-muted)', fontSize: '13px' }}>
                            <ImageIcon size={24} style={{ marginBottom: '0.4rem', opacity: 0.5 }} />
                            <div>등록된 사진이 없습니다.</div>
                          </div>
                        )}
                        {block.caption && (
                          <figcaption className="apple-block-caption">{block.caption}</figcaption>
                        )}
                      </figure>
                    );
                  default:
                    return null;
                }
              })
            ) : (
              <div className="apple-block-text">
                <p>{post.content || '작성된 본문 내용이 없습니다.'}</p>
              </div>
            )}
          </article>
          </div>
        </div>
      </div>
    </div>
  );
}
