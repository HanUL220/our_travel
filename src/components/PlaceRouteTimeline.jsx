import React, { useEffect, useRef, useState } from 'react';
import { Navigation, ExternalLink, MapPin } from 'lucide-react';
import { geocodePlaceList, loadKakaoMapSdk } from '../utils/geoUtils';

export default function PlaceRouteTimeline({ places = [], regionHint = '' }) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const overlaysRef = useRef([]);
  const pinElementsRef = useRef([]);
  const activePopupRef = useRef(null);
  const polylineRef = useRef(null);

  const [resolvedSpots, setResolvedSpots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [mapError, setMapError] = useState('');
  const [activeSpotIndex, setActiveSpotIndex] = useState(null);

  // 1. Resolve coordinates for all places (preserves saved coordinates strictly)
  useEffect(() => {
    let isMounted = true;
    async function loadCoords() {
      setLoading(true);
      try {
        const spots = await geocodePlaceList(places, regionHint);
        if (isMounted) {
          setResolvedSpots(spots);
        }
      } catch (err) {
        console.error('Failed to geocode places:', err);
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    if (places && places.length > 0) {
      loadCoords();
    } else {
      setResolvedSpots([]);
      setLoading(false);
    }

    return () => {
      isMounted = false;
    };
  }, [places, regionHint]);

  // Helper to open Kakao CustomOverlay popup for a specific spot index
  const openSpotPopup = (kakao, map, spot) => {
    if (activePopupRef.current) {
      activePopupRef.current.setMap(null);
      activePopupRef.current = null;
    }

    const naverMapUrl = `https://map.naver.com/v5/search/${encodeURIComponent(spot.name)}`;
    const popupEl = document.createElement('div');
    popupEl.className = 'apple-kakao-popup-card';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'apple-kakao-popup-close';
    closeBtn.setAttribute('aria-label', '닫기');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (activePopupRef.current) {
        activePopupRef.current.setMap(null);
        activePopupRef.current = null;
      }
    });

    const headerEl = document.createElement('div');
    headerEl.className = 'apple-map-popup-header';

    const badgeEl = document.createElement('span');
    badgeEl.className = 'popup-badge';
    badgeEl.textContent = `코스 #${spot.index}`;

    const titleEl = document.createElement('strong');
    titleEl.className = 'popup-title';
    titleEl.textContent = spot.name;

    headerEl.appendChild(badgeEl);
    headerEl.appendChild(titleEl);

    if (spot.address && spot.address !== spot.name) {
      const addrEl = document.createElement('div');
      addrEl.className = 'apple-kakao-popup-addr';
      addrEl.textContent = `📍 ${spot.address}`;
      headerEl.appendChild(addrEl);
    }

    const linksEl = document.createElement('div');
    linksEl.className = 'popup-links';

    const naverLink = document.createElement('a');
    naverLink.href = naverMapUrl;
    naverLink.target = '_blank';
    naverLink.rel = 'noopener noreferrer';
    naverLink.textContent = '네이버 지도에서 보기 ↗';
    linksEl.appendChild(naverLink);

    popupEl.appendChild(closeBtn);
    popupEl.appendChild(headerEl);
    popupEl.appendChild(linksEl);

    const popupOverlay = new kakao.maps.CustomOverlay({
      position: new kakao.maps.LatLng(spot.lat, spot.lng),
      content: popupEl,
      yAnchor: 1.38,
      zIndex: 20
    });
    popupOverlay.setMap(map);
    activePopupRef.current = popupOverlay;
  };

  // 2. Initialize and update Kakao Map
  useEffect(() => {
    if (!mapContainerRef.current || resolvedSpots.length === 0) return;

    let isCancelled = false;
    let relayoutTimer = null;

    async function initKakaoMap() {
      setMapError('');
      const kakao = await loadKakaoMapSdk();
      if (isCancelled || !mapContainerRef.current) return;

      if (!kakao?.maps) {
        setMapError('카카오맵을 불러올 수 없습니다. API 키 설정을 확인해 주세요.');
        return;
      }

      // Clean up previous overlays & polyline
      overlaysRef.current.forEach(ov => ov.setMap(null));
      overlaysRef.current = [];
      pinElementsRef.current = [];
      if (activePopupRef.current) {
        activePopupRef.current.setMap(null);
        activePopupRef.current = null;
      }
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
        polylineRef.current = null;
      }

      const firstSpot = resolvedSpots[0];
      const initialCenter = new kakao.maps.LatLng(firstSpot.lat, firstSpot.lng);

      const map = new kakao.maps.Map(mapContainerRef.current, {
        center: initialCenter,
        level: 5
      });

      // Smooth page scrolling: disable mouse wheel zoom, provide zoom control buttons
      map.setZoomable(false);
      const zoomControl = new kakao.maps.ZoomControl();
      map.addControl(zoomControl, kakao.maps.ControlPosition.TOPRIGHT);

      mapInstanceRef.current = map;

      // Close popup when clicking empty map area
      kakao.maps.event.addListener(map, 'click', () => {
        if (activePopupRef.current) {
          activePopupRef.current.setMap(null);
          activePopupRef.current = null;
        }
      });

      const latLngs = [];
      const bounds = new kakao.maps.LatLngBounds();

      // Create custom numbered pin markers
      resolvedSpots.forEach((spot, idx) => {
        const position = new kakao.maps.LatLng(spot.lat, spot.lng);
        latLngs.push(position);
        bounds.extend(position);

        const pinWrap = document.createElement('div');
        pinWrap.className = 'apple-kakao-pin-wrap';

        const pinEl = document.createElement('div');
        pinEl.className = 'apple-map-marker-pin';
        pinEl.innerHTML = `<span class="marker-number">${spot.index}</span>`;
        pinWrap.appendChild(pinEl);

        pinEl.addEventListener('click', (e) => {
          e.stopPropagation();
          setActiveSpotIndex(idx);
          map.panTo(position);
          openSpotPopup(kakao, map, spot);
        });

        const overlay = new kakao.maps.CustomOverlay({
          position,
          content: pinWrap,
          yAnchor: 1.05,
          zIndex: 10
        });
        overlay.setMap(map);

        overlaysRef.current.push(overlay);
        pinElementsRef.current.push(pinEl);
      });

      // Draw route polyline if 2 or more spots
      if (latLngs.length > 1) {
        const polyline = new kakao.maps.Polyline({
          path: latLngs,
          strokeWeight: 4,
          strokeColor: '#ff4e78',
          strokeOpacity: 0.9,
          strokeStyle: 'shortdash'
        });
        polyline.setMap(map);
        polylineRef.current = polyline;

        map.setBounds(bounds, 55, 55, 55, 55);
      } else if (latLngs.length === 1) {
        map.setCenter(latLngs[0]);
        map.setLevel(4);
      }

      // Ensure proper layout inside modals or animated views
      relayoutTimer = setTimeout(() => {
        if (!isCancelled && mapInstanceRef.current) {
          mapInstanceRef.current.relayout();
          if (latLngs.length > 1) {
            mapInstanceRef.current.setBounds(bounds, 55, 55, 55, 55);
          } else if (latLngs.length === 1) {
            mapInstanceRef.current.setCenter(latLngs[0]);
          }
        }
      }, 250);
    }

    initKakaoMap();

    return () => {
      isCancelled = true;
      if (relayoutTimer) clearTimeout(relayoutTimer);
      overlaysRef.current.forEach(ov => ov.setMap(null));
      overlaysRef.current = [];
      pinElementsRef.current = [];
      if (activePopupRef.current) {
        activePopupRef.current.setMap(null);
        activePopupRef.current = null;
      }
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
        polylineRef.current = null;
      }
      mapInstanceRef.current = null;
    };
  }, [resolvedSpots]);

  // Sync active pin visual state without re-creating the map
  useEffect(() => {
    pinElementsRef.current.forEach((pinEl, idx) => {
      if (!pinEl) return;
      if (idx === activeSpotIndex) {
        pinEl.classList.add('is-active');
      } else {
        pinEl.classList.remove('is-active');
      }
    });
  }, [activeSpotIndex]);

  // Click on a timeline step to highlight and pan to that marker
  const handleSpotClick = (index) => {
    setActiveSpotIndex(index);
    const spot = resolvedSpots[index];
    const map = mapInstanceRef.current;
    const kakao = typeof window !== 'undefined' ? window.kakao : null;

    if (map && spot && kakao?.maps) {
      const position = new kakao.maps.LatLng(spot.lat, spot.lng);
      if (map.getLevel() > 5) {
        map.setLevel(4);
      }
      map.panTo(position);
      openSpotPopup(kakao, map, spot);
    }
  };

  if (!places || places.length === 0) return null;

  return (
    <div className="apple-route-timeline-container">
      {/* Route Header */}
      <div className="apple-route-header">
        <div className="apple-route-title-group">
          <div className="apple-route-icon-badge">
            <Navigation size={15} />
          </div>
          <div>
            <h3 className="apple-route-title">
              여행 코스 & 타임라인
            </h3>
            <p className="apple-route-subtitle">
              방문한 {resolvedSpots.length || places.length}곳의 여행지를 순서대로 지도에 기록했어요
            </p>
          </div>
        </div>

        <div className="apple-route-header-right">
          <span className="apple-route-count-badge">
            총 {resolvedSpots.length || places.length}개 스팟
          </span>
        </div>
      </div>

      {/* Interactive Kakao Map Box */}
      <div className="apple-route-map-box">
        {(loading || mapError) && (
          <div className="apple-map-loading-overlay">
            {loading ? (
              <>
                <div className="apple-map-spinner" />
                <span>장소 좌표를 확인하고 지도를 불러오는 중...</span>
              </>
            ) : (
              <span>{mapError}</span>
            )}
          </div>
        )}
        <div ref={mapContainerRef} className="apple-leaflet-map-root apple-kakao-map-root" />
      </div>

      {/* Sequential Timeline Stepper List */}
      <div className="apple-route-timeline-stepper">
        {resolvedSpots.map((spot, idx) => {
          const isActive = activeSpotIndex === idx;
          const naverUrl = `https://map.naver.com/v5/search/${encodeURIComponent(spot.name)}`;

          return (
            <div
              key={spot.id || idx}
              className={`apple-timeline-step-card ${isActive ? 'is-active' : ''}`}
              onClick={() => handleSpotClick(idx)}
            >
              {/* Step indicator with number */}
              <div className="apple-timeline-step-indicator">
                <div className="apple-timeline-pin-number">
                  {spot.index}
                </div>
              </div>

              {/* Step Main Info */}
              <div className="apple-timeline-step-content">
                <div className="apple-timeline-step-name-row">
                  <span className="apple-timeline-step-order">코스 {spot.index}</span>
                  <h4 className="apple-timeline-step-name">{spot.name}</h4>
                </div>

                {spot.address && spot.address !== spot.name && (
                  <div className="apple-timeline-step-address">
                    <MapPin size={11} />
                    <span>{spot.address}</span>
                  </div>
                )}

                <div className="apple-timeline-step-actions" onClick={(e) => e.stopPropagation()}>
                  <a
                    href={naverUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="apple-timeline-btn apple-timeline-btn-naver"
                    title="네이버 지도에서 장소 보기"
                  >
                    <span className="naver-n-icon-xs">N</span>
                    <span>네이버 지도</span>
                    <ExternalLink size={11} />
                  </a>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
