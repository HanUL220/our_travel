import React, { useState, useMemo } from 'react';
import { ArrowLeft, Plus, MapPin, Calendar, ExternalLink } from 'lucide-react';
import {
  KOREA_16_REGIONS,
  analyzeKoreaDotVisits
} from '../utils/koreaRegionMapper';
import {
  KOREA_DOT_MAP_VIEWBOX,
  KOREA_DOT_RADIUS,
  KOREA_NATIONAL_DOTS,
  KOREA_REGION_DETAIL_DOTS
} from '../data/koreaDotMapData';
import { KOREA_SUB_REGIONS } from '../data/koreaSubRegionsData';

function formatVisitDate(dateStr) {
  if (!dateStr) return '날짜 미지정';
  return String(dateStr).replace(/-/g, '.');
}

// Find indices of dots closest to each visited spot's projected SVG coordinate
function computePinpointDotIndices(dots, spots, isDetailMode = false) {
  const pinpointSet = new Set();
  if (!dots || dots.length === 0 || !spots || spots.length === 0) return pinpointSet;

  const radius = isDetailMode ? 8.5 : 7.5;

  for (const spot of spots) {
    const targetX = isDetailMode ? spot.svgX : (spot.natSvgX ?? spot.svgX);
    const targetY = isDetailMode ? spot.svgY : (spot.natSvgY ?? spot.svgY);
    if (targetX == null || targetY == null) continue;
    let closestIdx = -1;
    let closestDist = Infinity;

    for (let i = 0; i < dots.length; i++) {
      const dx = (isDetailMode ? dots[i][2] : dots[i][0]) - targetX;
      const dy = (isDetailMode ? dots[i][3] : dots[i][1]) - targetY;
      const dist = Math.hypot(dx, dy);

      if (dist < closestDist) {
        closestDist = dist;
        closestIdx = i;
      }
      if (dist <= radius) {
        pinpointSet.add(i);
      }
    }

    if (closestIdx !== -1) {
      pinpointSet.add(closestIdx);
    }
  }

  return pinpointSet;
}

function RegionMiniDotBadge({ regionId, spots = [], hasVisits = false }) {
  const detailData = KOREA_REGION_DETAIL_DOTS[regionId];
  if (!detailData) return null;

  const pinpointSet = useMemo(
    () => computePinpointDotIndices(detailData.dots, spots, true),
    [detailData, spots]
  );

  return (
    <svg
      className="dot-badge-mini-svg"
      viewBox="0 0 100 100"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {detailData.dots.map((dot, idx) => {
        const isPinpoint = pinpointSet.has(idx);
        let cls = 'dot-cell is-unvisited';
        if (isPinpoint) cls = 'dot-cell is-pinpoint';
        else if (hasVisits) cls = 'dot-cell is-region-visited';

        return (
          <circle
            key={idx}
            cx={dot[0]}
            cy={dot[1]}
            r={isPinpoint ? 2.65 : 2.15}
            className={cls}
          />
        );
      })}
    </svg>
  );
}

export default function KoreaMapCollection({
  posts = [],
  onSelectPost,
  onOpenCreate,
  onResetView
}) {
  const [selectedRegionId, setSelectedRegionId] = useState(null);
  const [selectedSubRegion, setSelectedSubRegion] = useState(null);
  const [hoveredRegionId, setHoveredRegionId] = useState(null);

  // Analyze all posts & Kakao place blocks -> 16 regions, 288 sub-regions + projected GPS spots
  const visitAnalysis = useMemo(
    () => analyzeKoreaDotVisits(posts, KOREA_REGION_DETAIL_DOTS),
    [posts]
  );

  const { totalVisitedSubRegions, totalSubRegions, byRegion } = visitAnalysis;

  const allVisitedSpots = useMemo(
    () => Object.values(byRegion).flatMap((entry) => entry.spots || []),
    [byRegion]
  );

  const nationalPinpointSet = useMemo(
    () => computePinpointDotIndices(KOREA_NATIONAL_DOTS, allVisitedSpots, false),
    [allVisitedSpots]
  );

  const selectedEntry = selectedRegionId ? byRegion[selectedRegionId] : null;
  const selectedRegion = selectedEntry?.region || null;
  const selectedDetailMap = selectedRegionId ? KOREA_REGION_DETAIL_DOTS[selectedRegionId] : null;

  // Spots filtered by selected sub-region (e.g. 강남구) if active, else all spots in this region
  const visibleRegionSpots = useMemo(() => {
    if (!selectedEntry) return [];
    if (!selectedSubRegion) return selectedEntry.spots;
    return selectedEntry.spots.filter((s) => s.subRegion === selectedSubRegion);
  }, [selectedEntry, selectedSubRegion]);

  // All official sub-regions for the selected province/city (plus any custom unmatched ones visited)
  const allSubRegionsForSelected = useMemo(() => {
    if (!selectedRegionId || !selectedEntry) return [];
    const official = KOREA_SUB_REGIONS[selectedRegionId] || [];
    const extras = selectedEntry.visitedSubList.filter((s) => !official.includes(s));
    return [...official, ...extras];
  }, [selectedRegionId, selectedEntry]);

  const selectedDetailPinpointSet = useMemo(() => {
    if (!selectedDetailMap || !selectedEntry) return new Set();
    return computePinpointDotIndices(selectedDetailMap.dots, visibleRegionSpots, true);
  }, [selectedDetailMap, selectedEntry, visibleRegionSpots]);

  // 16 regions in exact reference photo order (2 columns x 8 rows)
  const orderedBadgeRegions = useMemo(() => {
    return KOREA_16_REGIONS.map((r) => byRegion[r.id]).filter(Boolean);
  }, [byRegion]);

  const handleSelectRegion = (regionId) => {
    setSelectedRegionId(regionId);
    setSelectedSubRegion(null);
    setHoveredRegionId(null);
    window.scrollTo(0, 0);
  };

  const handleToggleSubRegion = (subName) => {
    setSelectedSubRegion((prev) => (prev === subName ? null : subName));
  };

  return (
    <div className="korea-map-collection-container dot-map-experience animate-fade-in">
      {/* Top Navigation Bar */}
      <div className="map-view-header">
        <button
          type="button"
          className="map-back-btn"
          onClick={onResetView}
          title="전체 타임라인 피드로 돌아가기"
        >
          <ArrowLeft size={16} />
          <span>전체 피드로 돌아가기</span>
        </button>

        {selectedRegion && (
          <button
            type="button"
            className="dot-map-reset-region-btn"
            onClick={() => setSelectedRegionId(null)}
          >
            <ArrowLeft size={14} />
            <span>대한민국 전체 지도</span>
          </button>
        )}
      </div>

      {/* Main Layout */}
      <div className={`dot-map-layout ${selectedRegion ? 'is-region-detail' : 'is-national'}`}>
        {/* Left / Top Card: National Dot Map OR Selected Region Zoomed Dot Map */}
        <div className="dot-map-stage-card">
          {!selectedRegion ? (
            <>
              <div className="dot-map-stage-top">
                <span className="dot-map-stage-kicker">대한민국</span>
                {hoveredRegionId && byRegion[hoveredRegionId] && (
                  <span className="dot-map-hover-pill">
                    {byRegion[hoveredRegionId].region.fullName} · {byRegion[hoveredRegionId].visitedSubCount} / {byRegion[hoveredRegionId].totalSub}
                  </span>
                )}
              </div>

              {/* National Dot Matrix SVG Map */}
              <div className="dot-map-svg-frame">
                <svg
                  className="dot-national-svg"
                  viewBox={KOREA_DOT_MAP_VIEWBOX}
                  xmlns="http://www.w3.org/2000/svg"
                  role="img"
                  aria-label="대한민국 도트 지도"
                >
                  {KOREA_NATIONAL_DOTS.map((dot, idx) => {
                    const regId = dot[2];
                    const entry = byRegion[regId];
                    const hasRegionVisit = (entry?.spots?.length || 0) > 0;
                    const isPinpoint = nationalPinpointSet.has(idx);
                    const isHovered = hoveredRegionId === regId;

                    let cls = 'dot-cell is-unvisited';
                    if (isPinpoint) cls = 'dot-cell is-pinpoint';
                    else if (hasRegionVisit) cls = 'dot-cell is-region-visited';
                    if (isHovered) cls += ' is-hovered';

                    const baseR = KOREA_DOT_RADIUS || 2.4;
                    return (
                      <circle
                        key={idx}
                        cx={dot[0]}
                        cy={dot[1]}
                        r={isPinpoint ? baseR * 1.12 : isHovered ? baseR * 1.08 : baseR}
                        className={cls}
                        onClick={() => handleSelectRegion(regId)}
                        onMouseEnter={() => setHoveredRegionId(regId)}
                        onMouseLeave={() => setHoveredRegionId(null)}
                      >
                        <title>
                          {entry
                            ? `${entry.region.fullName} (${entry.visitedSubCount}/${entry.totalSub} · ${entry.spots.length}곳 방문)`
                            : regId}
                        </title>
                      </circle>
                    );
                  })}
                </svg>
              </div>

              {/* Bottom Counter: 발 디딘 지역 N / 288 */}
              <div className="dot-map-stage-footer">
                <div className="dot-map-counter-block">
                  <span className="dot-map-counter-label">발 디딘 지역</span>
                  <div className="dot-map-counter-value">
                    <strong>{totalVisitedSubRegions}</strong>
                    <span className="dot-map-counter-total">/ {totalSubRegions}</span>
                  </div>
                </div>
                <p className="dot-map-stage-hint">
                  지도나 지역 배지를 누르면 방문한 장소 목록을 볼 수 있어요
                </p>
              </div>
            </>
          ) : (
            <>
              {/* Zoomed Single Region Dot Map */}
              <div className="dot-map-stage-top">
                <span className="dot-map-stage-kicker">{selectedRegion.fullName}</span>
                <span className="dot-map-region-progress-pill">
                  {selectedEntry.visitedSubCount} / {selectedEntry.totalSub}
                </span>
              </div>

              <div className="dot-map-svg-frame is-zoomed">
                {selectedDetailMap && (
                  <svg
                    className="dot-region-zoomed-svg"
                    viewBox="0 0 100 100"
                    xmlns="http://www.w3.org/2000/svg"
                    role="img"
                    aria-label={`${selectedRegion.fullName} 도트 지도`}
                  >
                    {selectedDetailMap.dots.map((dot, idx) => {
                      const isPinpoint = selectedDetailPinpointSet.has(idx);
                      const hasRegionVisit = selectedEntry.spots.length > 0;

                      let cls = 'dot-cell is-unvisited';
                      if (isPinpoint) cls = 'dot-cell is-pinpoint';
                      else if (hasRegionVisit) cls = 'dot-cell is-region-visited';

                      return (
                        <circle
                          key={idx}
                          cx={dot[0]}
                          cy={dot[1]}
                          r={isPinpoint ? 2.55 : 2.0}
                          className={cls}
                        />
                      );
                    })}
                  </svg>
                )}
              </div>

              {/* All Sub-regions Checklist (Visited = colored & clickable, Unvisited = muted disabled) */}
              <div className="dot-map-stage-footer is-detail">
                <div className="dot-map-counter-row">
                  <div className="dot-map-counter-block">
                    <span className="dot-map-counter-label">{selectedRegion.name} 발 디딘 곳</span>
                    <div className="dot-map-counter-value">
                      <strong>{selectedEntry.visitedSubCount}</strong>
                      <span className="dot-map-counter-total">/ {selectedEntry.totalSub}</span>
                    </div>
                  </div>
                  {selectedSubRegion && (
                    <button
                      type="button"
                      className="dot-sub-clear-btn"
                      onClick={() => setSelectedSubRegion(null)}
                    >
                      전체 보기
                    </button>
                  )}
                </div>

                <div className="dot-visited-sub-chips">
                  {allSubRegionsForSelected.map((sub) => {
                    const isVisitedSub = selectedEntry.visitedSubs.has(sub);
                    const isActiveSub = selectedSubRegion === sub;

                    return (
                      <button
                        key={sub}
                        type="button"
                        disabled={!isVisitedSub}
                        className={[
                          'dot-sub-chip-btn',
                          isVisitedSub ? 'is-visited' : 'is-unvisited',
                          isActiveSub ? 'is-active' : ''
                        ].filter(Boolean).join(' ')}
                        onClick={() => isVisitedSub && handleToggleSubRegion(sub)}
                        title={
                          isVisitedSub
                            ? `${sub} 방문지만 모아보기`
                            : `${sub} (미방문)`
                        }
                      >
                        {isVisitedSub && <MapPin size={10} />}
                        <span>{sub}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Right / Bottom Section: 16 Regional Badges Grid OR Date-sorted Visited Spots List */}
        {!selectedRegion ? (
          <div className="dot-badges-panel">
            <div className="dot-badges-panel-header">
              <h2 className="dot-badges-panel-title">지역 배지</h2>
              <span className="dot-badges-panel-sub">
                총 {allVisitedSpots.length}곳 방문
              </span>
            </div>

            <div className="dot-badges-grid">
              {orderedBadgeRegions.map((entry) => {
                const { region, visitedSubCount, totalSub, spots } = entry;
                const isVisited = spots.length > 0;

                return (
                  <button
                    key={region.id}
                    type="button"
                    className={`dot-badge-item ${isVisited ? 'is-visited' : ''}`}
                    onClick={() => handleSelectRegion(region.id)}
                    onMouseEnter={() => setHoveredRegionId(region.id)}
                    onMouseLeave={() => setHoveredRegionId(null)}
                  >
                    <div className="dot-badge-thumb">
                      <RegionMiniDotBadge
                        regionId={region.id}
                        spots={spots}
                        hasVisits={isVisited}
                      />
                    </div>
                    <div className="dot-badge-meta">
                      <strong className="dot-badge-name">{region.fullName}</strong>
                      <span className="dot-badge-stats">
                        {visitedSubCount} / {totalSub} · {isVisited ? `${spots.length}곳 방문` : '미기록'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="map-posts-section">
            <div className="region-posts-header-card">
              <div className="region-header-info">
                <span className="region-header-emoji">{selectedRegion.emoji}</span>
                <div>
                  <h2 className="region-header-title">
                    {selectedSubRegion
                      ? `${selectedRegion.name} · ${selectedSubRegion}`
                      : selectedRegion.fullName}
                  </h2>
                  <p className="region-header-desc">
                    {visibleRegionSpots.length > 0
                      ? `${selectedSubRegion || selectedRegion.name}에서 함께 방문한 ${visibleRegionSpots.length}곳의 발자취`
                      : `${selectedSubRegion || selectedRegion.name}에 아직 등록된 방문지가 없습니다.`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="region-create-cta"
                onClick={() => onOpenCreate && onOpenCreate({ location: selectedSubRegion || selectedRegion.name })}
                title={`${selectedRegion.name} 여행 기록 추가`}
              >
                <Plus size={14} />
                <span>이 지역 추억 기록</span>
              </button>
            </div>

            {visibleRegionSpots.length > 0 ? (
              <div className="dot-visited-spots-list">
                {visibleRegionSpots.map((spot) => {
                  const naverUrl = `https://map.naver.com/v5/search/${encodeURIComponent(spot.name)}`;
                  const openSpotInPost = () => {
                    if (!spot.post || !onSelectPost) return;
                    onSelectPost(spot.post, {
                      blockId: spot.blockId ?? null,
                      blockIndex: spot.blockIndex ?? null,
                      placeName: spot.name
                    });
                  };
                  return (
                    <div
                      key={spot.id}
                      className="dot-visited-spot-card"
                      onClick={openSpotInPost}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openSpotInPost();
                        }
                      }}
                    >
                      <div className="dot-spot-left">
                        <div className="dot-spot-date-row">
                          <span className="dot-spot-date-badge">
                            <Calendar size={11} />
                            {formatVisitDate(spot.visitDate)}
                          </span>
                          {spot.subRegion && (
                            <span className="dot-spot-sub-badge">{spot.subRegion}</span>
                          )}
                        </div>
                        <h4 className="dot-spot-name">{spot.name}</h4>
                        {spot.address && spot.address !== spot.name && (
                          <div className="dot-spot-addr">📍 {spot.address}</div>
                        )}
                      </div>

                      <div
                        className="dot-spot-actions"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <a
                          href={naverUrl}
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
                })}
              </div>
            ) : (
              <div className="region-empty-state-card">
                <div className="empty-state-emoji">{selectedRegion.emoji}</div>
                <h3 className="empty-state-title">
                  아직 <strong>{selectedRegion.fullName}</strong>에 방문한 기록이 없어요
                </h3>
                <p className="empty-state-text">
                  둘만의 다음 여행지로 {selectedRegion.name}을 계획해보는 건 어떨까요? 🚗💨
                </p>
                <button
                  type="button"
                  className="apple-btn-primary"
                  onClick={() => onOpenCreate && onOpenCreate({ location: selectedRegion.name })}
                >
                  <Plus size={15} />
                  <span>{selectedRegion.name}에 첫 추억 남기기</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
