"use client";

import { useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  type AddProposalOptions,
  AddToProposalModal,
} from "@/components/common/AddToProposalModal";
import {
  MediaDetailModal,
  MediaDetailPreview,
} from "@/components/common/MediaDetailModal";
import {
  usePartnersCardAccess,
  usePartnersStoreGate,
} from "@/components/common/PartnersAccessNotice";
import { PARTNERS_MEDIA_CATEGORY } from "@/lib/partners";
import type { MediaItemData } from "@/components/common/MediaItem";
import {
  type TourStep,
  useActivePageTourStep,
  usePageTour,
  useShownPageTourStep,
} from "@/components/common/PageTour";
import {
  type MediaCardRow,
  type OperatingArea,
  useMediaDetail,
  useMediaCrowd,
  useMediaTraffic,
  useMediaTrafficVolume,
} from "@/hooks/media";
import { useMe } from "@/hooks/auth";
import { useIsDesktop } from "@/hooks/useIsDesktop";

import {
  MapArea,
  type MapBoundsPayload,
  type MapCluster,
  type MapMarker,
  type MoveTarget,
} from "./MapArea";
import {
  GUIDE_DEMO_DETAIL,
  GUIDE_DEMO_ROW,
  guideDemoPlace,
  guideDemoTransit,
} from "./guideDemo";
import type { MediaFindOnly } from "./collabPick";
import { MarkerMediaPopup } from "./MarkerMediaPopup";
import { MediaFindPanel } from "./MediaFindPanel";
import { useGuidePopGrid, usePopGridState } from "./PopGridLayer";
import { replaceQuery } from "./replaceQuery";
import { StoreDetailModal } from "./StoreDetailModal";

/** 지도 마커 → 매체 찾기 카드 행. 팝업을 목록과 같은 카드로 그리기 위한 변환. */
function markerToCardRow(m: MapMarker): MediaCardRow {
  return {
    id: m.id,
    name: m.name,
    minAdvertisementFeeKrw: m.minAdvertisementFeeKrw ?? null,
    minProductionFeeKrw: m.minProductionFeeKrw ?? null,
    address: m.address ?? null,
    categoryLarge: m.categoryLarge ?? null,
    categorySmall: m.categorySmall ?? null,
    salesType: null,
    thumbnailUrl: m.thumbnailUrl ?? null,
    images: m.images ?? [],
    badge: m.badge ?? null,
    lat: m.lat,
    lng: m.lng,
    stopNo: m.stopNo ?? null,
    partners: m.partners ?? null,
  };
}

/** 카드 행 → 상세 팝업을 여는 데 쓰는 최소 정보. */
function cardRowToItem(row: MediaCardRow): MediaItemData {
  return {
    id: row.id,
    name: row.name,
    price: "",
    images: row.images,
    popular: row.badge === "popular",
  };
}

// 진입 시 지도 기본 위치 — 강남역. 리스트는 스코프하지 않고 지도 시야만 잡는다.
const DEFAULT_CENTER = { lat: 37.497942, lng: 127.027621, level: 4 };

// URL 조회 영역(bbox) — 네 값이 모두 있어야 유효하다.
function parseUrlBounds(sp: URLSearchParams) {
  const nums = (["neLat", "swLat", "neLng", "swLng"] as const).map((k) => {
    const v = sp.get(k);
    return v != null && v !== "" ? Number(v) : NaN;
  });
  if (nums.some((n) => !Number.isFinite(n))) return null;
  const [neLat, swLat, neLng, swLng] = nums;
  return { neLat, swLat, neLng, swLng };
}

// 두 영역이 사실상 같은지 — 각 변의 차이가 영역 폭·높이의 1% 이내면 같다고 본다.
function isSameArea(
  a: { neLat: number; swLat: number; neLng: number; swLng: number },
  b: { neLat: number; swLat: number; neLng: number; swLng: number },
): boolean {
  const tolLat = Math.abs(a.neLat - a.swLat) * 0.01;
  const tolLng = Math.abs(a.neLng - a.swLng) * 0.01;
  return (
    Math.abs(a.neLat - b.neLat) <= tolLat &&
    Math.abs(a.swLat - b.swLat) <= tolLat &&
    Math.abs(a.neLng - b.neLng) <= tolLng &&
    Math.abs(a.swLng - b.swLng) <= tolLng
  );
}

// URL이 길어지지 않게 좌표는 소수 6자리(약 10cm)까지만 남긴다.
function roundCoord(v: number): string {
  return String(Math.round(v * 1e6) / 1e6);
}

const CROWD_STORAGE_KEY = "admix.map.crowd";
// 실시간 인구를 켰을 때 범위 밖을 흑백으로 — 기본은 끔("1"로 켜 둔 경우만 켬).
const CROWD_GRAY_STORAGE_KEY = "admix.map.crowd-gray";
const CROWD_EVENT = "admix:crowd-setting";

/** "실시간 인구" 켜 둔 상태 — 이 브라우저(localStorage)에 기억한다. 서버 렌더에서는 꺼짐. */
function useCrowdSetting(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener(CROWD_EVENT, onChange);
      window.addEventListener("storage", onChange);
      return () => {
        window.removeEventListener(CROWD_EVENT, onChange);
        window.removeEventListener("storage", onChange);
      };
    },
    () => window.localStorage.getItem(CROWD_STORAGE_KEY) === "1",
    () => false,
  );
}

function setCrowdSetting(on: boolean) {
  window.localStorage.setItem(CROWD_STORAGE_KEY, on ? "1" : "0");
  window.dispatchEvent(new Event(CROWD_EVENT));
}

/** "흑백" 켜 둔 상태 — 실시간 인구와 같이 이 브라우저에 기억한다. 기본은 끔. */
function useCrowdGraySetting(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener(CROWD_EVENT, onChange);
      window.addEventListener("storage", onChange);
      return () => {
        window.removeEventListener(CROWD_EVENT, onChange);
        window.removeEventListener("storage", onChange);
      };
    },
    () => window.localStorage.getItem(CROWD_GRAY_STORAGE_KEY) === "1",
    () => false,
  );
}

function setCrowdGraySetting(on: boolean) {
  window.localStorage.setItem(CROWD_GRAY_STORAGE_KEY, on ? "1" : "0");
  window.dispatchEvent(new Event(CROWD_EVENT));
}

// 실시간 인구 장소 이름표를 보일지 — 끄면 범위 색만 남아 아래 격자·매체 핀을 가리지 않는다. 기본은 끔.
const CROWD_LABELS_STORAGE_KEY = "admix.map.crowd-labels";

function useCrowdLabelsSetting(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener(CROWD_EVENT, onChange);
      window.addEventListener("storage", onChange);
      return () => {
        window.removeEventListener(CROWD_EVENT, onChange);
        window.removeEventListener("storage", onChange);
      };
    },
    () => window.localStorage.getItem(CROWD_LABELS_STORAGE_KEY) === "1",
    () => false,
  );
}

function setCrowdLabelsSetting(on: boolean) {
  window.localStorage.setItem(CROWD_LABELS_STORAGE_KEY, on ? "1" : "0");
  window.dispatchEvent(new Event(CROWD_EVENT));
}

// "도로 현황"(서울시 실시간 도로 소통 정보) 켜 둔 상태 — 실시간 인구와 같이 이 브라우저에 기억한다. 기본은 끔.
const TRAFFIC_STORAGE_KEY = "admix.map.traffic";

function useTrafficSetting(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener(CROWD_EVENT, onChange);
      window.addEventListener("storage", onChange);
      return () => {
        window.removeEventListener(CROWD_EVENT, onChange);
        window.removeEventListener("storage", onChange);
      };
    },
    () => window.localStorage.getItem(TRAFFIC_STORAGE_KEY) === "1",
    () => false,
  );
}

function setTrafficSetting(on: boolean) {
  window.localStorage.setItem(TRAFFIC_STORAGE_KEY, on ? "1" : "0");
  window.dispatchEvent(new Event(CROWD_EVENT));
}

// 매체 찾기 가이드 — 단계 id에 맞춰 예시 카드·지도 장소 카드·매체 정보 창을 띄운다(guideDemo).
// 곡률은 대상 곡률 + 밝힌 자리 여백(6px).
const TOUR_STEPS: TourStep[] = [
  {
    id: "search",
    target: ["find-search", "find-tabs"],
    targetAll: true,
    title: "검색·카테고리·정렬",
    body: "검색으로 매체를 찾고, 탭으로 카테고리별 매체를 나눠 봅니다.",
    radius: 26,
  },
  {
    id: "pop-grid",
    target: ["pop-panel", "pop-mobile"],
    targetAll: true,
    title: "인구 분포 (서울)",
    body: "인구 분포 버튼에서 자료·연도·월·시간대·성별·연령을 고르면 서울을 250m 칸으로 나눠 그 사람이 많은 곳일수록 지도에 진하게 칠합니다.",
    mobileBody:
      "위쪽 인구 분포 버튼에서 자료·기간·시간대·성별·연령을 고르면 서울을 250m 칸으로 나눠 그 사람이 많은 곳일수록 지도에 진하게 칠합니다. 지도 왼쪽 위에 고른 조건이 보입니다.",
    radius: 26,
  },
  {
    id: "pop-cell",
    // PC는 칸 정보 카드, 모바일은 지도의 그 칸 자리(팝오버 없이).
    target: ["pop-cell", "pop-cell-map"],
    title: "칸별 인구",
    body: "지도에서 칸을 누르면 그 칸의 인구와 서울 안 순위, 월별 변화가 보입니다.",
    mobileBody:
      "지도에서 칸을 누르면 그 칸의 인구와 서울 안 순위, 월별 변화가 보입니다. 자세히 보기를 누르면 조건도 바꿀 수 있습니다.",
    radius: 24,
  },
  {
    id: "map-layers",
    target: "map-realtime",
    targetAll: true,
    title: "실시간 인구·흑백·장소명·도로 현황",
    body: "장소별 혼잡도와 도로 소통 상태를 지도에서 봅니다. 흑백은 붐비는 곳을 돋보이게 하고, 장소명을 끄면 이름표 없이 구역 색만 남습니다.",
    radius: 21,
    // 모바일은 스위치 상자가 작아 밝힌 자리를 넉넉히.
    mobilePadding: 14,
    mobileRadius: 29,
  },
  {
    id: "crowd-place",
    target: "crowd-place",
    title: "지역별 인구·교통",
    body: "색칠된 지역 범위를 누르면 실시간 인구와 지하철·버스 승하차가 보입니다.",
    radius: 20,
  },
  {
    id: "card",
    target: "find-card-demo",
    // 지도 단계에서 넘어오므로 여기가 매체 목록임을 먼저 알린다.
    title: "매체 목록 · 기획안 담기",
    body: "지도에 보이는 지역의 매체가 이 목록에 카드로 나옵니다. 카드에서 기획안에 바로 담거나, 하트로 관심 매체에 저장합니다.",
    mobileBody:
      "목록 보기에서는 지도에 보이던 지역의 매체가 카드로 나옵니다. 카드에서 기획안에 바로 담거나, 하트로 관심 매체에 저장합니다.",
    radius: 22,
  },
  {
    id: "location",
    target: "detail-location",
    title: "위치·방향 지도",
    body: "매체를 선택하면 상세 정보가 열립니다. 주소를 누르면 지도에서 매체 위치와 바라보는 방향을 볼 수 있습니다.",
    radius: 6,
  },
  {
    id: "options",
    target: "detail-options",
    title: "상품·기간·제작 수",
    body: "상품과 개월 수, 제작 개수를 고르면 예상 비용이 바로 나옵니다.",
    radius: 18,
  },
  {
    id: "info",
    target: "detail-info",
    title: "매체 정보",
    body: "유동인구와 매체 상세 정보를 한눈에 확인합니다.",
    mobileBody: "탭을 넘기며 유동인구와 매체 정보를 확인합니다.",
    radius: 16,
  },
];

const MAP_STEPS = new Set(["map-layers", "crowd-place"]);
const POP_STEPS = new Set(["pop-grid", "pop-cell"]);
const DETAIL_STEPS = new Set(["location", "options", "info"]);
const noop = () => {};

/**
 * 매체 찾기 — 목록 + 지도. only 를 주면 한 카테고리만 보는 같은 화면이 된다
 * (광고주 콜라보 매장 찾기 /partners/find: 콜라보 매장만, 카드에 등급 · 금액, 하트는 관심 매장).
 */
export function FixedMediaView({ only }: { only?: MediaFindOnly } = {}) {
  const searchParams = useSearchParams();
  const isDesktop = useIsDesktop();

  const [selectedMedia, setSelectedMedia] = useState<MediaItemData | null>(
    null,
  );
  // 콜라보 매장 — 매체 정보 팝업 대신 매장 정보 팝업(StoreDetailModal, 11-16 사용자: "admix처럼 상세 팝업"). 값은 매체 ID(CF-0001).
  // 예전엔 매장 상세를 새 탭으로 열었다.
  const [selectedStore, setSelectedStore] = useState<string | null>(null);
  // admix 매체 찾기(only 없음)는 광고주도 간단히 보기만 — 다 보는 건 콜라보 매장 찾기(only)에서(11-19 사용자).
  const storeWhere = only ? "collab" : "admix";
  const storeGate = usePartnersStoreGate(storeWhere);
  const openStore = (row: MediaCardRow) => {
    if (storeGate()) setSelectedStore(row.id);
  };
  // 콜라보 매장 카드 — admix 매체 찾기는 회원이면 누구나(광고주 포함) 간단한 팝업(금액 · 가능 범위 · 관심 없이, 11-19),
  // 콜라보 매장 찾기는 광고주가 다 본다(승인 전 광고주는 보이기만). 비회원은 보이기만 한다(카드가 눌리지 않음).
  const partnersAccess = usePartnersCardAccess(storeWhere);
  // 지도 말풍선에서 고른 매체 — 콜라보 매장은 매장 정보 팝업(비회원은 로그인 안내, 승인 전 광고주는 막힘).
  const selectPopupRow = (row: MediaCardRow) => {
    if (row.categoryLarge === PARTNERS_MEDIA_CATEGORY) openStore(row);
    else setSelectedMedia(cardRowToItem(row));
  };
  const [markers, setMarkers] = useState<MapMarker[]>([]);
  const [clusters, setClusters] = useState<MapCluster[]>([]);
  // 진입 시 지도 위치 — URL에 조회 영역(bbox)이 남아 있으면(새로고침·공유 링크) 그 영역의
  // 가운데와 URL 줌 레벨로 그대로 복원한다. 목록이 지도 영역을 따르므로 둘이 어긋나지 않게 한다.
  // (fitBounds로 맞추면 영역이 다 담기는 레벨을 골라 새로고침할 때마다 한 단계씩 멀어진다.)
  const [moveTarget, setMoveTarget] = useState<MoveTarget | null>(() => {
    const b = parseUrlBounds(searchParams);
    const zoom = Number(searchParams.get("zoom"));
    return b
      ? {
          lat: (b.neLat + b.swLat) / 2,
          lng: (b.neLng + b.swLng) / 2,
          level:
            Number.isFinite(zoom) && zoom > 0 ? zoom : DEFAULT_CENTER.level,
        }
      : { ...(only?.initialView ?? DEFAULT_CENTER) };
  });
  const [focusId, setFocusId] = useState<string | undefined>(undefined);
  // 지도에서 직접 누른 핀 — 이 핀으로 포커스가 옮겨 가도 지도를 가운데로 옮기지 않는다(상세 팝업 뒤 지도가 움직이지 않게).
  const [pinFocusId, setPinFocusId] = useState<string | undefined>(undefined);
  // 콜라보 매장 찾기에 ?store=CF-0002 로 들어오면(admix 매체 찾기 매장 팝업의 "콜라보 바로 가기", 광고주 — 11-19 사용자)
  // 그 매장 정보 팝업을 바로 연다. 지도는 주소의 영역(매장 자리)으로 이미 옮겨 와 있고, 핀은 선택 표시만 한다.
  // 회원 정보를 받은 뒤 한 번만 — 승인 전 광고주는 막힌다(storeGate). 주소에서 store 는 바로 지운다(새로 고침에 다시 안 뜨게).
  const { data: me } = useMe();
  const storeParam = only ? searchParams.get("store") : null;
  useEffect(() => {
    if (!storeParam || !me) return;
    replaceQuery((q) => q.delete("store"));
    if (!storeGate()) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 주소로 넘어온 매장을 한 번 여는 것
    setSelectedStore(storeParam);
    setPinFocusId(storeParam);
    setFocusId(storeParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 회원 정보가 오면 한 번만
  }, [storeParam, me]);
  // 목록에서 마우스를 올린 이동매체의 운행 지역 — 지도에 반투명 영역으로 그린다.
  const [hoverArea, setHoverArea] = useState<OperatingArea | null>(null);
  // 목록에서 마우스를 올린 매체 — 지도에서 그 핀을 강조한다(11-23 사용자).
  const [hoverMarker, setHoverMarker] = useState<MapMarker | null>(null);
  const [popupId, setPopupId] = useState<string | null>(null);
  const [groupPopup, setGroupPopup] = useState<MapMarker[] | null>(null);
  // 지도 팝업 "간략히 보기" — 핀을 바꿔 눌러도 고른 보기를 유지한다.
  const [popupSimple, setPopupSimple] = useState(false);
  // 매체 담기 대상 — 상세 팝업의 "매체 목록"에서 고른 플랜(planNo)까지 함께 넘긴다.
  const [addProposal, setAddProposal] = useState<{
    mediaId: string;
    planNo?: number;
    options?: AddProposalOptions;
  } | null>(null);
  // 프로그램 이동(코드가 지도를 옮긴 것) 중 목록에 반영할 것을 예약한다.
  // initial=첫 진입, rescope=장소·매체 후보 검색, cluster=클러스터 클릭 줌인. null이면 반영 안 함
  // (리스트 카드 클릭 줌인 등 — 목록은 그대로 두고 지도만 옮긴다).
  const pendingCommitRef = useRef<"initial" | "rescope" | "cluster" | null>(
    "initial",
  );
  // 마지막으로 멈춘 지도 영역 — 초기화 때 "지금 보이는 영역" 조회를 유지하는 데 쓴다.
  const lastViewportRef = useRef<MapBoundsPayload | null>(null);
  // "실시간 인구" — 켜 둔 상태는 이 브라우저에 기억한다. 켰을 때만 서울시 혼잡도를 묻는다.
  const crowdOn = useCrowdSetting();
  const crowdGray = useCrowdGraySetting();
  const crowdLabels = useCrowdLabelsSetting();
  const trafficOn = useTrafficSetting();
  const popGrid = usePopGridState();
  // 인구 분포 창의 "차량" — 인구 분포 격자와 따로 켠다. 켰을 때만 받는다.
  // 광고주 매장 찾기(only)는 인구 분포 · 차량을 쓰지 않는다 — 매체 찾기에서 켜 둔 기억이 있어도 묻지 않는다.
  const { data: trafficVolumeData } = useMediaTrafficVolume(
    only ? null : popGrid.vehicle.query,
  );
  // 지도 영역은 실시간 인구·교통을 켰을 때만 상태로 둔다 — 꺼 둔 채로 지도를 옮기거나 확대·축소할 때마다
  // 이 화면 전체(목록 카드 포함)가 다시 그려져 태블릿에서 지도가 버벅였다.
  const [crowdBounds, setCrowdBounds] = useState<MapBoundsPayload | null>(null);
  const toggleCrowd = (on: boolean) => {
    setCrowdSetting(on);
    if (on) setCrowdBounds(lastViewportRef.current);
  };
  const toggleTraffic = (on: boolean) => {
    setTrafficSetting(on);
    if (on) setCrowdBounds(lastViewportRef.current);
  };
  // 지도를 넓게 봐도 보여 준다(인구 분포처럼) — 도로 구간은 서버가 화면 가운데에서 가까운 것부터 2,500개까지만 준다.
  // 광고주 매장 찾기는 실시간 정보(실시간 인구 · 도로 현황)를 쓰지 않는다(11-11 사용자) — 켜 둔 기억이 있어도 묻지 않는다.
  const { data: crowdData } = useMediaCrowd(crowdBounds, crowdOn && !only);
  const tourStep = useActivePageTourStep();
  // 가이드 스위치 단계(map-layers)는 도로 현황을 켠 모습으로 보여 주므로 꺼 둔 사람도 받아 온다.
  const { data: trafficData } = useMediaTraffic(
    crowdBounds,
    (trafficOn || tourStep === "map-layers") && !only,
  );

  // zoom_level만 URL에 반영 → 전체 매체를 그 줌 그리드로 다시 클러스터링한다.
  const commitZoomOnly = useCallback((zoom: number) => {
    replaceQuery((q) => q.set("zoom", String(zoom)));
  }, []);

  // 지금 보이는 지도 영역을 URL 조회 영역(bbox)으로 반영 → 목록·지도 클러스터가 그 영역으로
  // 다시 조회된다. 장소 칩("OO 주변")은 사용자가 지도를 옮기면 더 이상 맞지 않아 뗀다.
  // 검색해서 고른 매체(pin)는 지도를 옮겨도 목록 맨 위에 그대로 둔다 — 새로 검색하거나 초기화할 때만 지운다.
  const commitViewport = useCallback(
    (b: MapBoundsPayload, keepPlace: boolean) => {
      replaceQuery((q) => {
        q.set("zoom", String(b.zoom));
        q.set("neLat", roundCoord(b.neLat));
        q.set("swLat", roundCoord(b.swLat));
        q.set("neLng", roundCoord(b.neLng));
        q.set("swLng", roundCoord(b.swLng));
        if (!keepPlace) q.delete("place");
      });
    },
    [],
  );

  const handleBoundsChange = useCallback(
    (b: MapBoundsPayload) => {
      lastViewportRef.current = b;
      if (crowdOn || trafficOn) setCrowdBounds(b);
      if (b.moveType === "program") {
        const reason = pendingCommitRef.current;
        if (!reason) return;
        pendingCommitRef.current = null;
        // 홈에서 키워드로 바로 들어온 경우는 전체 결과를 보여줘야 해서 영역을 걸지 않는다.
        if (
          reason === "initial" &&
          searchParams.get("kw") &&
          !parseUrlBounds(searchParams)
        ) {
          commitZoomOnly(b.zoom);
          return;
        }
        // 새로고침·공유 링크로 URL에 영역이 이미 있으면 지도를 그 영역으로 복원한 것이라,
        // 반올림 오차만큼(몇 m) 어긋난 영역을 다시 쓰면 같은 목록을 한 번 더 불러오며 깜빡인다.
        // 차이가 미미하면 URL 영역을 그대로 둔다.
        if (reason === "initial") {
          const urlBounds = parseUrlBounds(searchParams);
          if (urlBounds && isSameArea(urlBounds, b)) return;
        }
        commitViewport(b, reason !== "cluster");
        return;
      }
      // 사용자 드래그·줌 → 지금 보이는 영역으로 목록을 다시 조회하고, 골라 둔 마커·지도 팝업은 해제한다.
      // 목록이 바뀌며 올려 둔 카드가 사라질 수 있어(마우스를 떼는 이벤트가 안 온다) 운행 지역도 지운다.
      setFocusId(undefined);
      setHoverArea(null);
      setPopupId(null);
      setGroupPopup(null);
      commitViewport(b, false);
    },
    [commitZoomOnly, commitViewport, searchParams, crowdOn, trafficOn],
  );

  // 이 화면에 있는 채로 영역 없는 /fixed로 다시 들어오면(모바일 하단 탭·사이드바의 "매체 찾기"를 한 번 더 누름)
  // 지도는 그대로라 영역을 다시 알려 주지 않아, 목록이 영역을 기다리며 불러오는 중에 멈춘다.
  // 그럴 땐 마지막으로 멈춘 지도 영역을 다시 걸어 준다. 검색어(kw)·지역(region)은 일부러 영역 없이
  // 전체에서 찾는 경우라 두고, 첫 진입(지도가 아직 자리를 잡는 중)도 지도가 알아서 걸므로 건드리지 않는다.
  useEffect(() => {
    if (pendingCommitRef.current) return;
    if (parseUrlBounds(searchParams)) return;
    if (searchParams.get("kw") || searchParams.has("region")) return;
    const last = lastViewportRef.current;
    if (last) commitViewport(last, false);
  }, [searchParams, commitViewport]);

  const handleRequestMapMove = useCallback(
    (center: {
      lat: number;
      lng: number;
      level?: number;
      rescope?: boolean;
      focusId?: string;
      fitBounds?: {
        neLat: number;
        swLat: number;
        neLng: number;
        swLng: number;
      };
    }) => {
      const level = center.level ?? 5;
      setMoveTarget({
        lat: center.lat,
        lng: center.lng,
        level,
        fitBounds: center.fitBounds,
      });
      if (center.rescope === false) {
        // 리스트(검색 영역)는 고정, 줌만 갱신 → 클러스터만 재조정.
        commitZoomOnly(level);
      } else {
        // 재스코프: 열려있던 지도 팝업/그룹은 해제.
        setPopupId(null);
        setGroupPopup(null);
        if (center.focusId) {
          // 매체 후보 클릭: 그 영역으로 리로드 후 해당 핀 포커스(프리뷰는 유지).
          setFocusId(center.focusId);
        } else {
          // 장소 재검색: 기존 선택/포커스 해제.
          setSelectedMedia(null);
          setSelectedStore(null);
          setFocusId(undefined);
        }
        pendingCommitRef.current = "rescope";
      }
    },
    [commitZoomOnly],
  );

  // 클러스터 클릭 → 줌인이 끝나면 그 영역으로 목록·클러스터를 다시 조회.
  const handleClusterClick = useCallback(() => {
    pendingCommitRef.current = "cluster";
  }, []);

  const handleMapData = useCallback(
    (data: { markers: MapMarker[]; clusters: MapCluster[] }) => {
      setMarkers(data.markers);
      setClusters(data.clusters);
    },
    [],
  );

  const { data: popupDetail } = useMediaDetail(
    popupId && !markers.some((m) => m.id === popupId) ? popupId : null,
  );

  // 핀 팝업은 마커 데이터로 그린다. 마커 목록이 새로 고쳐져 해당 핀이 빠진 경우만
  // 상세 API 값으로 채운다.
  const popupMarker = popupId ? markers.find((m) => m.id === popupId) : null;
  const popupRows: MediaCardRow[] = popupMarker
    ? [markerToCardRow(popupMarker)]
    : popupId && popupDetail
      ? [
          {
            id: popupDetail.id,
            name: popupDetail.name,
            minAdvertisementFeeKrw: popupDetail.minAdvertisementFeeKrw,
            minProductionFeeKrw: popupDetail.minProductionFeeKrw,
            address: popupDetail.address,
            categoryLarge: popupDetail.categoryLarge,
            categorySmall: popupDetail.categorySmall,
            salesType: popupDetail.salesType,
            thumbnailUrl: popupDetail.thumbnailUrl,
            images: popupDetail.imageUrls,
            badge: popupDetail.badge,
            lat: null,
            lng: null,
            stopNo: popupDetail.stopNo ?? null,
          },
        ]
      : [];

  const groupRows: MediaCardRow[] = (groupPopup ?? []).map(markerToCardRow);
  // 검색해서 고른 매체(URL pin) — 지도 팝업(같은 주소 묶음 포함)에서 하이라이트한다.
  // 지도를 직접 옮기면 pin이 지워져 하이라이트도 사라진다.
  const searchedId = searchParams.get("pin");
  // 검색해서 고른 장소 자리("위도,경도") — 지도에 빨간 점으로 찍는다.
  const spotParam = searchParams.get("spot");
  const searchSpot = useMemo(() => {
    const [lat, lng] = (spotParam ?? "").split(",").map(Number);
    return spotParam && Number.isFinite(lat) && Number.isFinite(lng)
      ? { lat, lng }
      : null;
  }, [spotParam]);

  // 단독 핀 — 미리보기(작은 지도 팝업) 없이 바로 상세 팝업(2026-11-19 사용자: "겹쳐 있지 않고 단독일 경우엔 미리보기 없이
  // 바로 팝업"). 겹친 핀(숫자 배지)은 그대로 목록 미리보기. 핀은 선택 표시만 하고 지도는 옮기지 않는다(pinFocusId).
  // 콜라보 매장은 매장 정보 팝업(광고주가 아니면 간단히 보기, 비회원은 로그인 안내) — 목록 미리보기에서 고를 때와 같다(selectPopupRow).
  const handleMarkerClick = (id: string) => {
    setGroupPopup(null);
    setPopupId(null);
    const marker = markers.find((m) => m.id === id);
    if (!marker) return;
    setPinFocusId(id);
    setFocusId(id);
    selectPopupRow(markerToCardRow(marker));
  };

  // 겹친 마커(카운트 배지) 클릭 → 그 매체들을 리스트 팝업으로. 이미 열린 묶음을 다시 누르면 닫는다.
  // 개별 핀 포커스는 해제(겹침핀 활성화 시 다른 핀 selected 유지 방지).
  const handleGroupClick = useCallback((mk: MapMarker[]) => {
    setPopupId(null);
    setFocusId(undefined);
    setGroupPopup((cur) =>
      cur && cur[0]?.id === mk[0]?.id && cur.length === mk.length ? null : mk,
    );
  }, []);

  // 지도 빈 곳 클릭(onPopupClose는 지도 클릭에서만 불린다) → 팝업을 닫고 핀 선택도 푼다.
  // 핀·숫자핀·팝업은 clickable 오버레이라 눌러도 지도 클릭으로 번지지 않는다.
  const closePopup = () => {
    setPopupId(null);
    setGroupPopup(null);
    setFocusId(undefined);
  };

  // 상세 팝업을 닫아도 핀 포커스는 유지한다 — 어느 매체를 보고 있었는지 지도에 남긴다.
  const closeDetail = () => {
    setSelectedMedia(null);
  };

  // 가이드 — 열 때 떠 있던 팝업·창은 닫고, 단계마다 예시 데이터를 띄운다.
  usePageTour("media-find", TOUR_STEPS, {
    onStart: () => {
      setSelectedMedia(null);
      setSelectedStore(null);
      setAddProposal(null);
      closePopup();
      // 가이드 지도 단계에서 지금 보이는 영역의 실제 실시간 인구 장소를 함께 보여 주려고 영역을 잡아 둔다.
      setCrowdBounds(lastViewportRef.current);
    },
  });
  // 예시 화면은 먼저 그려 자리를 재고, 밝힌 자리가 옮겨 갈 때(보이는 단계) 드러낸다.
  const shownStep = useShownPageTourStep();
  const touring = tourStep != null;
  const mapStep = touring && MAP_STEPS.has(tourStep);
  // 인구 분포 단계 — 켠 것처럼 보이는 예시 상태(진짜 켜짐·조건은 그대로). 모바일은 지도로 바꾼다.
  const popStep = touring && POP_STEPS.has(tourStep);
  const shownPop = useGuidePopGrid(
    popGrid,
    !touring
      ? null
      : tourStep === "pop-cell"
        ? "cell"
        : popStep
          ? "conditions"
          : mapStep
            ? "off"
            : null,
  );
  // 지도 단계(인구 분포·실시간 인구) — 실시간 인구·도로 현황은 예시로 바꿔 둔다.
  const mapGuide = mapStep || popStep;
  // 예시 장소는 가이드를 열 때 한 번 만든다(기준 시각 = 지금).
  const demoPlace = useMemo(
    () =>
      touring ? { place: guideDemoPlace(), transit: guideDemoTransit() } : null,
    [touring],
  );
  // 가이드 지도 단계 — 예시 장소(강남역) 말고도 화면 안 실제 장소들을 함께 그린다(실시간 인구를 꺼 둔 사람도).
  const { data: guideCrowdData } = useMediaCrowd(crowdBounds, mapGuide);
  const demoCrowd = demoPlace && {
    // 실시간 인구는 밝힌 자리가 지도 위 스위치로 옮겨 갈 때 켠다.
    on: shownStep != null && MAP_STEPS.has(shownStep),
    onToggle: noop,
    // 가이드에선 흑백은 꺼 두고, 스위치를 밝히는 단계(map-layers)에서만 장소명을 켠 모습으로.
    gray: false,
    onToggleGray: noop,
    labels: shownStep === "map-layers",
    onToggleLabels: noop,
    places: [
      demoPlace.place,
      ...(guideCrowdData?.places ?? []).filter(
        (pl) => pl.code !== demoPlace.place.code,
      ),
    ],
    loading: false,
  };
  // 도로 현황도 스위치 단계(map-layers)에서만 켠 모습 — 실제 구간을 그린다.
  const trafficShown = shownStep === "map-layers";
  const demoTraffic = {
    on: trafficShown,
    onToggle: noop,
    links: trafficShown ? (trafficData?.links ?? []) : [],
    loading: false,
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-gray-50 px-[20px] pt-[20px] pb-[20px] max-sm:px-[16px] max-sm:pt-[12px] max-sm:pb-0">
      <MediaFindPanel
        // 모바일은 목록·지도를 한 번에 하나만 보여서 지도 단계에선 지도로 바꾼다.
        demo={
          touring
            ? {
                row: GUIDE_DEMO_ROW,
                view: mapGuide && !isDesktop ? "map" : "list",
              }
            : null
        }
        selectedId={selectedMedia?.id ?? selectedStore ?? undefined}
        onSelectMedia={setSelectedMedia}
        onSelectStore={openStore}
        onFocusMedia={(id) => {
          // 리스트에서 선택 시 열려있던 지도 팝업/그룹리스트는 닫는다(잔존 방지).
          setPopupId(null);
          setGroupPopup(null);
          setFocusId(id);
        }}
        onAddProposal={(id) => setAddProposal({ mediaId: id })}
        onMapData={handleMapData}
        onRequestMapMove={handleRequestMapMove}
        getViewport={() => lastViewportRef.current}
        onHoverArea={setHoverArea}
        onHoverMedia={setHoverMarker}
        popGrid={only ? undefined : shownPop}
        only={only}
        mapSlot={
          <MapArea
            markers={markers}
            clusters={clusters}
            selectedGroup={groupPopup}
            autoFit={false}
            moveTarget={moveTarget}
            searchSpot={searchSpot}
            onBoundsChange={handleBoundsChange}
            onClusterClick={handleClusterClick}
            onGroupClick={handleGroupClick}
            onMarkerClick={handleMarkerClick}
            focusId={focusId}
            focusCenter={!popupId && focusId !== pinFocusId}
            hoverMarker={hoverMarker}
            popupId={popupId}
            popupPosition={
              groupPopup && groupPopup.length > 0
                ? { lat: groupPopup[0].lat, lng: groupPopup[0].lng }
                : null
            }
            popupContent={
              groupPopup ? (
                <MarkerMediaPopup
                  simple={popupSimple}
                  onSimpleChange={setPopupSimple}
                  rows={groupRows}
                  highlightId={searchedId}
                  // 상세 팝업을 닫으면 보던 묶음 목록으로 돌아오도록 목록 팝업은 열어 둔다.
                  onSelect={selectPopupRow}
                  onAddProposal={(row) => setAddProposal({ mediaId: row.id })}
                  partnersAccess={partnersAccess}
                  pickOf={only?.pickOf}
                />
              ) : popupId ? (
                <MarkerMediaPopup
                  simple={popupSimple}
                  onSimpleChange={setPopupSimple}
                  rows={popupRows}
                  highlightId={searchedId}
                  // 상세 팝업을 닫으면 보던 지도 팝업으로 돌아오도록 지도 팝업은 열어 둔다.
                  onSelect={selectPopupRow}
                  onAddProposal={(row) => setAddProposal({ mediaId: row.id })}
                  partnersAccess={partnersAccess}
                  pickOf={only?.pickOf}
                />
              ) : null
            }
            onPopupClose={closePopup}
            highlightArea={hoverArea}
            demoPlace={
              tourStep === "crowd-place" && demoPlace
                ? { ...demoPlace, visible: shownStep === "crowd-place" }
                : null
            }
            namePins={!!only}
            crowd={
              only
                ? undefined
                : mapGuide && demoCrowd
                  ? demoCrowd
                  : // 서버에 서울시 키가 없으면(enabled=false) 버튼째 숨긴다.
                    crowdData?.enabled === false
                    ? undefined
                    : {
                        on: crowdOn,
                        onToggle: toggleCrowd,
                        gray: crowdGray,
                        onToggleGray: setCrowdGraySetting,
                        labels: crowdLabels,
                        onToggleLabels: setCrowdLabelsSetting,
                        places: crowdData?.places ?? [],
                        loading: !crowdData || crowdData.pending > 0,
                      }
            }
            // 가이드 중에는 예시 상태(useGuidePopGrid) — 실시간 인구 단계에선 끈 스위치만 보여 묶음 모양이 늘 같게.
            popGrid={only ? undefined : shownPop}
            // 가이드가 지도 스위치 묶음을 밝히는 동안 모바일에서도 펼쳐 둔다.
            forceLayersOpen={mapGuide}
            onLiveViewport={(b) => {
              lastViewportRef.current ??= b;
              setCrowdBounds(b);
            }}
            traffic={
              only
                ? undefined
                : mapGuide
                  ? demoTraffic
                  : // 실시간 인구와 같은 기준 — 키가 없으면 숨긴다.
                    trafficData?.enabled === false
                    ? undefined
                    : {
                        on: trafficOn,
                        onToggle: toggleTraffic,
                        links: trafficData?.links ?? [],
                        // 이미 그린 구간이 있으면 다시 받는 중이어도 "불러오는 중"이라 하지 않는다.
                        loading:
                          !trafficData ||
                          (trafficData.pending > 0 &&
                            trafficData.links.length === 0),
                      }
            }
            trafficVolume={
              // 가이드 중엔 그리지 않는다(가이드 예시 인구 분포와 섞이지 않게).
              !mapGuide && !only && popGrid.vehicle.query
                ? (trafficVolumeData?.spots ?? null)
                : null
            }
            className="size-full"
          />
        }
      />

      {touring && DETAIL_STEPS.has(tourStep) && (
        <MediaDetailPreview
          vm={GUIDE_DEMO_DETAIL}
          visible={shownStep != null && DETAIL_STEPS.has(shownStep)}
        />
      )}

      {selectedMedia && (
        <MediaDetailModal
          mediaId={selectedMedia.id}
          onClose={closeDetail}
          // 상세 팝업은 연 채로, 담기 모달을 그 위에 띄운다.
          onAddProposal={(id, planNo, options) =>
            setAddProposal({ mediaId: id, planNo, options })
          }
        />
      )}

      {/* 매장 정보 팝업도 닫아도 핀 포커스는 그대로(매체 정보 팝업과 같다). */}
      {selectedStore && (
        <StoreDetailModal
          mediaId={selectedStore}
          onClose={() => setSelectedStore(null)}
          brief={!only}
        />
      )}

      {addProposal && (
        <AddToProposalModal
          mediaId={addProposal.mediaId}
          planNo={addProposal.planNo}
          options={addProposal.options}
          onClose={() => setAddProposal(null)}
        />
      )}
    </div>
  );
}
