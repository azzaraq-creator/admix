"use client";

import { Chip, Tabs } from "@heroui/react";
import { ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { AdminPanel } from "@/components/admin/AdminPanel";
import { LoadingState } from "@/components/common/RouteStates";
import { CommonTable, type TableColumn } from "@/components/common/Table/CommonTable";
import { useAdminDeals } from "@/hooks/collabContract";
import { kstDate, mdw } from "@/lib/advertiserPreview";
import { brandContractLabel, type AdminCollabDeals, type CollabDeal } from "@/lib/collabContract";
import { cn } from "@/lib/utils";

import { CollabPageHead } from "../../_components/collabUi";

/*
 * 계약 · 입금(어드민 "콜라보 관리 → 계약 · 입금") — 2026-12-01 사용자: "캠페인 의뢰 -> 기획안 -> 기획안 확정 -> 매장 모집 -> 매장 확정
 * -> 광고주와 각 확정 매장 계약서 작성 -> 계약서 작성 일자 기준으로 일주일 내로 입금 날짜 공지 -> admix 제작 있으면 제작 시작 …
 * 광고주, 제휴사, 어드민에서 수월하게".
 * 매장 확정이 끝난 콜라보마다 그다음 절차(진행 확정 → 계약서 → 입금 → admix 제작)가 어디까지 왔는지, 지금 누구 차례인지 한 줄로 본다.
 * 같은 날 사용자 피드백:
 * - 숫자 칸 "광고주, 제휴사, admix를 분류해서 보여줘" — admix 할 일 · 광고주 차례 · 제휴사 차례 세 묶음. 숫자를 누르면 그 차례만 표에 남는다.
 *   묶음 안 칸 사이는 세로선 대신 ">"(같은 날 "| 보다는 > 로 순서를 알려주는 거 어떨까?") — 칸은 절차 순서다.
 *   같은 날 "UI를 더 보기 편하게" — 묶음 머리에 합계, 칸은 작은 칩(할 게 있는 칩만 진하게).
 *   같은 날 "차례는 빼줘" — 묶음 · 탭 이름은 "광고주" · "제휴사"(admix 묶음은 "admix 할 일" 그대로), 표 칸도 "지금 할 일".
 * - 표 "계약서를 보여주는 건지, 입금 확인을 보여주는 건지 헷갈려" — 단계 칩 · 계약서 · 입금이 섞인 칸 대신
 *   차례(누가 · 무엇을) + 절차 순서대로 한 칸씩(진행 확정 · 계약서 · 입금 · admix 제작).
 * 줄을 누르면 콜라보 상세 "계약 · 입금" 탭(?tab=deal)에서 처리한다.
 */

const collabHref = (id: string) => `/admin/collab/collabs/${id}?tab=deal`;
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const day = (iso: string) => mdw(kstDate(iso));

type Who = "admix" | "brand" | "store";
const WHO_LABEL: Record<Who, string> = { admix: "admix", brand: "광고주", store: "제휴사" };

/** 지금 누가 무엇을 할 차례인지 — 한 콜라보에 둘 이상일 수 있다(광고주 계약서 확인 + 매장 서명 등). */
function turnsOf(d: CollabDeal): { who: Who; text: string }[] {
  const out: { who: Who; text: string }[] = [];
  switch (d.stage) {
    case "matching":
      out.push(
        d.participants.requested
          ? { who: "store", text: `확정 요청에 답하기 ${d.participants.requested}곳` }
          : { who: "brand", text: "진행 확정" },
      );
      break;
    case "contract":
      out.push(
        d.brand?.status === "submitted"
          ? { who: "admix", text: d.brand.receivedVia === "direct" ? "원본 받으면 계약서 확인" : "스캔본 계약서 확인" }
          : { who: "brand", text: "계약서 보내기" },
      );
      break;
    case "notice":
      out.push({ who: "admix", text: "입금 기한 알리기" });
      break;
    case "payment":
      out.push(
        d.payment.overdue
          ? { who: "admix", text: "입금 지연 · 광고주에 연락" }
          : { who: "brand", text: `${d.payment.dueDate ? mdw(d.payment.dueDate) : ""}까지 입금` },
      );
      break;
    case "production":
      out.push({ who: "admix", text: d.production.startedAt ? "제작 중 · 끝나면 완료" : "제작 시작" });
      break;
  }
  const left = d.storeCount.total - d.storeCount.signed;
  if (d.brand && d.stage !== "cancelled" && left > 0) out.push({ who: "store", text: `매장 계약서 서명 ${left}곳` });
  return out;
}

const turnsWith = (d: CollabDeal, who: Who) => turnsOf(d).some((t) => t.who === who);

// ── 절차 칸(진행 확정 · 계약서 · 입금 · admix 제작) — 아직 안 온 단계는 흐린 "—". ──

const Dim = ({ children = "—" }: { children?: ReactNode }) => <span className="text-disabled">{children}</span>;

function Lines({ a, b, strong }: { a: ReactNode; b?: ReactNode; strong?: boolean }) {
  return (
    <span className="flex flex-col whitespace-nowrap">
      <span className={cn("text-sm", strong ? "font-semibold text-black" : "text-black")}>{a}</span>
      {b && <span className="text-xs text-tone-4a5565">{b}</span>}
    </span>
  );
}

function proceedCell(d: CollabDeal) {
  if (d.proceededAt) return <Lines a={day(d.proceededAt)} b={d.proceededBy === "admix" ? "admix 대리" : "광고주"} />;
  if (d.stage === "cancelled") return <Dim />;
  return <Lines a={<Dim>대기</Dim>} b={`확정 매장 ${d.participants.confirmed}곳`} />;
}

function contractCell(d: CollabDeal) {
  if (!d.brand) return <Dim />;
  return <Lines a={`광고주 ${brandContractLabel(d.brand)}`} b={`매장 서명 ${d.storeCount.signed}/${d.storeCount.total}곳`} />;
}

function paymentCell(d: CollabDeal) {
  const p = d.payment;
  if (p.paidAt) return <Lines a={`입금 확인 ${day(p.paidAt)}`} b={won(p.amount ?? 0)} />;
  if (p.noticedAt && p.dueDate)
    return <Lines a={`${mdw(p.dueDate)}까지${p.overdue ? " · 지연" : ""}`} b={won(p.amount ?? 0)} strong={p.overdue} />;
  if (d.brand?.status === "confirmed") return <Lines a="기한 알리기 전" b={p.suggestedDue ? `기본 ${mdw(p.suggestedDue)}` : undefined} />;
  return <Dim />;
}

function productionCell(d: CollabDeal) {
  const m = d.production;
  if (!m.needed) return <Dim>없음</Dim>;
  if (m.doneAt) return <Lines a="완료" b={day(m.doneAt)} />;
  if (m.startedAt) return <Lines a="제작 중" b={`${day(m.startedAt)} 시작`} />;
  if (d.payment.paidAt) return <Lines a="시작 전" />;
  return <Dim>입금 뒤</Dim>;
}

function Turns({ d }: { d: CollabDeal }) {
  const turns = turnsOf(d);
  if (!turns.length) return <Dim>{d.stage === "cancelled" ? "취소" : "준비 끝"}</Dim>;
  return (
    <span className="flex flex-col gap-[4px]">
      {turns.map((t) => (
        <span key={t.who + t.text} className="flex items-center gap-[6px] whitespace-nowrap">
          <Chip size="sm" variant="soft" color={t.who === "admix" ? "accent" : "default"} className="shrink-0">
            {WHO_LABEL[t.who]}
          </Chip>
          <span className={cn("text-sm", t.who === "admix" ? "font-semibold text-black" : "text-tone-4a5565")}>
            {t.text}
          </span>
        </span>
      ))}
    </span>
  );
}

// ── 위 숫자 — 차례별 세 묶음 ──

type Tab = "all" | Who;
type Stat = { label: string; value: number; unit: string; hint: string };

function groupsOf(k: AdminCollabDeals["counts"], items: CollabDeal[]): { who: Who; title: string; stats: Stat[] }[] {
  const brandPending = items.filter((d) => d.stage === "contract" && d.brand?.status === "pending").length;
  const answering = items.filter((d) => d.stage === "matching").reduce((n, d) => n + d.participants.requested, 0);
  return [
    {
      who: "admix",
      title: "admix 할 일",
      stats: [
        { label: "계약서 확인", value: k.brandReview, unit: "건", hint: "광고주가 보낸 스캔본 · 원본을 확인" },
        { label: "입금 기한 알리기", value: k.noticeTodo, unit: "건", hint: "계약서를 확인했는데 기한을 알리지 않음" },
        { label: "입금 지연", value: k.paymentOverdue, unit: "건", hint: "기한이 지났는데 입금 확인 전 — 광고주에 연락" },
        { label: "제작 시작", value: k.productionTodo, unit: "건", hint: "입금을 확인했는데 admix 제작을 시작하지 않음" },
      ],
    },
    {
      who: "brand",
      title: "광고주",
      stats: [
        { label: "진행 확정", value: k.proceedWait, unit: "건", hint: "매장 확정이 끝났는데 진행 확정 전" },
        { label: "계약서 보내기", value: brandPending, unit: "건", hint: "진행을 확정했는데 계약서를 보내지 않음" },
        { label: "입금", value: k.paymentWait - k.paymentOverdue, unit: "건", hint: "기한 안에 입금을 기다림" },
      ],
    },
    {
      who: "store",
      title: "제휴사",
      stats: [
        { label: "확정 요청 답", value: answering, unit: "곳", hint: "최종 확정 요청에 아직 답하지 않은 매장" },
        { label: "매장 계약서 서명", value: k.storeUnsigned, unit: "곳", hint: "서명하지 않은 확정 매장 — 상세에서 링크 복사" },
      ],
    },
  ];
}

export function DealsBoardView() {
  const router = useRouter();
  const { data, isLoading, isError } = useAdminDeals();
  const [tab, setTab] = useState<Tab>("all");
  const items = data?.items ?? [];
  const k = data?.counts;
  const inTab = (t: Tab) => (t === "all" ? items : items.filter((d) => turnsWith(d, t)));
  const shown = inTab(tab);
  const TABS: { id: Tab; label: string }[] = [
    { id: "all", label: "전체" },
    { id: "admix", label: "admix 할 일" },
    { id: "brand", label: "광고주" },
    { id: "store", label: "제휴사" },
  ];

  const columns: TableColumn<CollabDeal>[] = [
    {
      name: "title",
      label: "브랜드 · 캠페인",
      renderer: (d) => (
        <span className="flex max-w-[240px] min-w-0 flex-col">
          <span className="truncate font-semibold text-black" title={d.title}>
            {d.title}
          </span>
          <span className="truncate text-xs text-disabled">
            {d.brandName} · 설치 {mdw(d.installDate)}
          </span>
        </span>
      ),
    },
    { name: "turn", label: "지금 할 일", renderer: (d) => <Turns d={d} /> },
    { name: "proceed", label: "진행 확정", renderer: proceedCell },
    { name: "contract", label: "계약서", renderer: contractCell },
    { name: "payment", label: "입금", renderer: paymentCell },
    { name: "production", label: "admix 제작", renderer: productionCell },
  ];

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      <CollabPageHead
        title="계약 · 입금"
        desc="매장 확정이 끝난 콜라보가 진행 확정 → 계약서 → 입금 → admix 제작 중 어디까지 왔는지, 지금 누가 할 일인지 봐요."
      />
      {isLoading ? (
        <LoadingState />
      ) : isError || !k ? (
        <AdminPanel>
          <p className="py-[32px] text-center text-sm text-disabled">목록을 불러오지 못했어요.</p>
        </AdminPanel>
      ) : (
        <>
          {/*
           * 차례별 세 묶음(12-01 사용자 "UI를 더 보기 편하게") — 머리에 묶음 합계, 아래는 절차 순서 칩을 ">"로 잇는다.
           * 할 게 있는 칩(0보다 큰 칸)만 옅은 회색 바탕 + 진한 글자, 0인 칩은 흐린 글자만. 예전 같은 크기 숫자 칸 나열은 뺐다.
           */}
          {/* 묶음 너비는 칩 줄 길이에 맞추고 남는 폭을 나눠 갖는다(admix 묶음 칩이 두 줄로 넘어가지 않게). */}
          <div className="flex flex-wrap gap-[12px]">
            {groupsOf(k, items).map((g) => {
              const total = g.stats.reduce((n, t) => n + t.value, 0);
              return (
                <section
                  key={g.who}
                  aria-label={g.title}
                  className="flex min-w-0 flex-[1_1_auto] flex-col gap-[12px] rounded-[16px] bg-surface px-[18px] py-[16px] shadow-surface max-sm:basis-full"
                >
                  <button
                    type="button"
                    onClick={() => setTab(g.who)}
                    className="group flex items-baseline justify-between gap-[12px] text-left"
                  >
                    <h2 className="text-[15px] leading-[22px] font-bold text-black underline-offset-2 group-hover:underline">
                      {g.title}
                    </h2>
                    <span className="flex items-baseline gap-[2px]">
                      <span
                        className={cn(
                          "text-[22px] leading-[28px] font-bold",
                          total === 0 ? "text-gray-400" : g.who === "admix" ? "text-primary-800" : "text-black",
                        )}
                      >
                        {total}
                      </span>
                      <span className="text-[13px] font-semibold text-tone-4a5565">{g.stats[0].unit}</span>
                    </span>
                  </button>
                  <div className="flex flex-wrap items-center gap-x-[2px] gap-y-[6px]">
                    {g.stats.map((t, i) => (
                      // ">"는 뒤 칩과 한 덩어리 — 줄이 바뀌면 ">"가 줄 끝에 홀로 남지 않고 다음 줄 앞에 온다.
                      <span key={t.label} className="flex items-center gap-x-[2px]">
                        {i > 0 && <ChevronRight aria-hidden className="size-[14px] shrink-0 text-gray-400" />}
                        <button
                          type="button"
                          title={t.hint}
                          onClick={() => setTab(g.who)}
                          className={cn(
                            "flex h-[30px] items-center gap-[6px] rounded-full px-[10px] text-[13px] whitespace-nowrap",
                            t.value ? "bg-gray-100 font-semibold text-black" : "text-gray-400",
                          )}
                        >
                          {t.label}
                          <span className={cn(t.value && "font-bold", t.value && g.who === "admix" && "text-primary-800")}>
                            {t.value}
                          </span>
                        </button>
                      </span>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>

          <Tabs selectedKey={tab} onSelectionChange={(key) => setTab(key as Tab)}>
            <Tabs.ListContainer className="w-fit max-w-full overflow-x-auto">
              <Tabs.List aria-label="누가 할 일">
                {TABS.map((t) => (
                  <Tabs.Tab key={t.id} id={t.id} className="gap-[4px] px-[12px] whitespace-nowrap">
                    {t.label}
                    <span className="text-disabled">{inTab(t.id).length}</span>
                    <Tabs.Indicator />
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </Tabs.ListContainer>
          </Tabs>

          <AdminPanel>
            {shown.length ? (
              <>
                <div className="hidden md:block">
                  <CommonTable<CollabDeal>
                    ariaLabel="계약 · 입금"
                    columnList={columns}
                    data={shown}
                    idKey="collabId"
                    pageSize={shown.length}
                    useSearch={false}
                    framed={false}
                    onRowClick={(d) => router.push(collabHref(d.collabId))}
                  />
                </div>
                <ul className="flex flex-col md:hidden">
                  {shown.map((d, i) => (
                    <li key={d.collabId} className={cn(i > 0 && "border-t border-gray-100")}>
                      <button
                        type="button"
                        onClick={() => router.push(collabHref(d.collabId))}
                        className="flex w-full flex-col gap-[10px] py-[14px] text-left"
                      >
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate font-semibold text-black">{d.title}</span>
                          <span className="truncate text-xs text-disabled">
                            {d.brandName} · 설치 {mdw(d.installDate)}
                          </span>
                        </span>
                        <Turns d={d} />
                        <dl className="grid grid-cols-2 gap-x-[12px] gap-y-[8px]">
                          {(
                            [
                              ["진행 확정", proceedCell(d)],
                              ["계약서", contractCell(d)],
                              ["입금", paymentCell(d)],
                              ["admix 제작", productionCell(d)],
                            ] as [string, ReactNode][]
                          ).map(([label, cell]) => (
                            <div key={label} className="flex min-w-0 flex-col gap-[2px]">
                              <dt className="text-xs text-tone-4a5565">{label}</dt>
                              <dd className="min-w-0">{cell}</dd>
                            </div>
                          ))}
                        </dl>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="py-[32px] text-center text-sm text-disabled">
                {tab === "all" ? "매장 확정이 끝난 콜라보가 없어요." : `${WHO_LABEL[tab]}가 할 일이 있는 콜라보가 없어요.`}
              </p>
            )}
          </AdminPanel>
        </>
      )}
    </div>
  );
}
