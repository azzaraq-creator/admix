"use client";

import { useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type SVGProps } from "react";

import {
  Button,
  Checkbox,
  FieldError,
  Input,
  InputGroup,
  Label,
  Modal,
  Separator,
  TextField,
} from "@heroui/react";

import { ChevronRightIcon, EyeIcon, XIcon } from "@/components/icons";
import { LogoFullDark } from "@/components/icons/LogoFull";
import {
  RESTORED_TOAST,
  authApi,
  authKeys,
  useLogin,
  useSnsLogin,
} from "@/hooks/auth";
import { useSonner } from "@/hooks/useSonner";
import { getUserToken, setTokens } from "@/lib/userToken";
import { PARTNERS_DASHBOARD_HREF } from "@/lib/partners";
import { resetPartnerResume } from "@/app/(client)/partners/_components/PartnerResumeModal";
import { COLLAB_SIGNUP_HREF } from "@/app/(client)/(auth)/signup/_components/CategoryStep";

import { saveSignupNext } from "@/app/(client)/(auth)/signup/_components/useFinishSignup";

import {
  setLoginLeaving,
  setLoginModalOpen,
  takeLoginNext,
  useLoginModalOpen,
} from "./useLoginModal";
import { CircleAlert } from "lucide-react";
import { ModalKind } from "@/components/common/ModalKind";

function KakaoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <rect x="0" y="0" width="24" height="24" rx="6" fill="#FEE500" />
      <path
        d="M12 5.8c-3.98 0-7.2 2.55-7.2 5.69 0 2.03 1.35 3.81 3.38 4.82-.15.51-.54 1.97-.62 2.28-.1.38.14.38.29.27.12-.08 1.92-1.31 2.7-1.83.46.07.94.1 1.45.1 3.98 0 7.2-2.55 7.2-5.69S15.98 5.8 12 5.8Z"
        fill="#3C1E1E"
      />
    </svg>
  );
}

function NaverIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <rect x="1.5" y="1.5" width="21" height="21" rx="4.5" fill="#00C300" />
      <path d="M7 7h3l4 5.8V7h3v10h-3l-4-5.8V17H7V7Z" fill="#fff" />
    </svg>
  );
}

// 곡률 규칙: 높이/2 - 3px. 입력칸·버튼 모두 HeroUI 기본 높이 36px → 15px.
const CONTROL_RADIUS = "rounded-[15px]";

// 간편 로그인 — 각 소셜 브랜드 색(카카오 노랑·네이버 초록). 크기는 HeroUI 기본 버튼(md) 그대로.
const SNS_BUTTON_CLASS = `gap-[6px] text-[14px] font-semibold ${CONTROL_RADIUS}`;

function getErrorStatus(error: unknown): number | undefined {
  return (error as { response?: { status?: number } })?.response?.status;
}

/**
 * 로그인 창 — admix 화면과 콜라보(/partners) 화면이 같이 쓴다.
 * partners: 로고 아래 Collaboration(콜라보 사이드바 로고와 같은 모양) · 콜라보 문구 · 간편 로그인(카카오 · 네이버, 마치면 보던 콜라보 화면으로) ·
 * 회원가입은 콜라보 가입(/signup?from=collab — 1단계부터, 광고주 · 제휴사(콜라보)만 고름, 11-10 사용자)으로.
 */
export function LoginModal({
  variant = "default",
}: {
  variant?: "default" | "partners";
}) {
  const partners = variant === "partners";
  const router = useRouter();
  const queryClient = useQueryClient();
  const open = useLoginModalOpen();
  const loginMutation = useLogin();
  const { success: toastSuccess } = useSonner();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [keepLoggedIn, setKeepLoggedIn] = useState(true);
  const [credentialError, setCredentialError] = useState(false);
  const [restrictedOpen, setRestrictedOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // 다른 화면에서 LOGIN_HREF(?login=1)로 들어오면 로그인 창을 연다. 새로고침 때 다시 열리지
  // 않도록 주소에서 표시는 지운다. 이미 로그인한 상태면 열지 않는다.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("login") !== "1") return;
    url.searchParams.delete("login");
    window.history.replaceState(
      null,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
    if (!getUserToken()) setLoginModalOpen(true);
  }, []);

  // 소셜 페이지에서 뒤로가기로 돌아와도 버튼이 잠긴 채 남지 않게 useSnsLogin이 풀어 준다.
  const { pending: snsPending, start: startSnsLogin } = useSnsLogin();
  // 콜라보 화면에서 소셜 로그인하면 로그인 뒤 보던 콜라보 화면으로 돌아온다(admix 화면은 콜백이 정한다).
  // 갈 주소(openLoginModalTo)가 있으면 그리로 — 처음 가입이면 가입을 마친 뒤 그리로(광고주만, useFinishSignup).
  const handleSnsLogin = (provider: "kakao" | "naver") => {
    const next = takeLoginNext()?.href ?? null;
    saveSignupNext(next);
    startSnsLogin(
      provider,
      next ??
        (partners
          ? `${window.location.pathname}${window.location.search}`
          : undefined),
    );
  };

  const closeLogin = (value: boolean) => {
    setLoginModalOpen(value);
    if (!value) {
      setCredentialError(false);
      takeLoginNext();
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!email || !password) {
      setCredentialError(true);
      return;
    }
    setCredentialError(false);
    try {
      const res = await loginMutation.mutateAsync({
        email,
        password,
        remember: keepLoggedIn,
      });
      setTokens(res.access_token, res.refresh_token, keepLoggedIn);
      // 탈퇴를 신청한(30일 유예 중) 계정이면 서버가 로그인하며 되살렸다.
      if (res.restored) toastSuccess(RESTORED_TOAST.title, RESTORED_TOAST.detail);
      // 갈 주소를 받고 열린 창(콜라보 소개 "의뢰서 작성하기")이면 회원 정보를 받기 전에 "옮겨 가는 중"을 켠다 —
      // 회원 정보가 들어오면 보던 소개 화면이 광고주를 대시보드로 보내려 해서다(PartnersHome).
      const next = takeLoginNext();
      if (next) setLoginLeaving(true);
      // 진행 중인 기본협약 창 — 로그인할 때마다 다시 묻는다.
      resetPartnerResume();
      // 로그인(기존 회원)은 게스트 기획안을 승계하지 않는다 — 무관한 잔여
      // 게스트 세션이 딸려오는 것 방지. 승계는 회원가입(이메일/소셜 신규)만.
      // 로그인 직후 me 캐시를 즉시 채워 사이드바가 바로 반영되도록 한다.
      // useMe 는 enabled:!!token 이라 로그인 전엔 disabled 상태이고,
      // disabled 옵저버는 invalidate 로 refetch 되지 않으므로 fetchQuery 로 강제 조회.
      // me 조회 실패가 로그인 성공을 뒤집지 않도록 catch 로 흡수.
      const me = await queryClient
        .fetchQuery({ queryKey: authKeys.me, queryFn: authApi.me })
        .catch(() => null);
      setEmail("");
      setPassword("");
      setLoginModalOpen(false);
      // 모달 로그인은 페이지 이동이 없어 서버 컴포넌트(예: 쿠키 기반 member 판정)와
      // 게스트로 이미 캐시된 쿼리(예: 내 기획안)이 그대로 남는다. 사이드바(useMe)만
      // 반영되고 페이지는 비회원처럼 보이는 문제 → 로그인 시점에 강제 재동기화.
      queryClient.invalidateQueries();
      // 갈 주소를 받고 열린 창(콜라보 소개 "의뢰서 작성하기")이면 그리로.
      if (next) {
        // 그 유형만 쓰는 곳(광고주 의뢰서)인데 다른 유형으로 로그인했으면 옮기지 않고 안내 창(11-23 사용자) —
        // 제휴사는 보던 소개가 대시보드로 보내려다 "옮겨 가는 중"이라 멈춰 있으니 직접 대시보드로.
        if (next.only && me && me.member_category !== next.only.category) {
          setLoginLeaving(false);
          next.only.onOther();
          if (me.member_category === "partner") router.replace(PARTNERS_DASHBOARD_HREF);
          else router.refresh();
          return;
        }
        router.push(next.href);
        return;
      }
      // admix 화면에서 제휴사(콜라보)로 로그인하면 매장용 대시보드로 보낸다(콜라보 화면 로그인은 그 자리에 둔다).
      if (!partners && me?.member_category === "partner") {
        router.push(PARTNERS_DASHBOARD_HREF);
        return;
      }
      router.refresh();
    } catch (error) {
      if (getErrorStatus(error) === 403) {
        takeLoginNext();
        setLoginModalOpen(false);
        setRestrictedOpen(true);
        return;
      }
      setCredentialError(true);
    }
  };

  const goTo = (path: string) => {
    takeLoginNext();
    setLoginModalOpen(false);
    router.push(path);
  };

  // 콜라보 화면에서는 콜라보 가입(1단계부터, 광고주 · 제휴사(콜라보)만)으로.
  // 갈 주소를 받고 열린 창이면 가입을 마친 뒤 그리로(?next= — 광고주로 가입했을 때만 따른다, useFinishSignup) ·
  // 그 주소가 한 유형만 쓰는 곳이면 1단계에서 그 유형을 미리 골라 둔다(바꿀 수는 있다, 11-23 사용자).
  const goToSignup = () => {
    const next = partners ? takeLoginNext() : null;
    let href = partners ? COLLAB_SIGNUP_HREF : "/signup";
    if (next?.only) href += `&category=${next.only.category}`;
    if (next) href += `&next=${encodeURIComponent(next.href)}`;
    goTo(href);
  };

  return (
    <>
      <Modal.Backdrop isOpen={open} onOpenChange={closeLogin}>
        {/* 바깥 스크롤 — 기본(안쪽 스크롤)은 창 높이를 보이는 화면 높이에 맞춰 줄이는데, 아이폰 Safari에서
            키보드가 올라오면 본문이 줄어 입력칸·로그인 버튼이 밖으로 넘치고 아래 회원가입 줄이 그 위에 겹쳤다.
            창은 원래 높이 그대로 두고, 화면이 낮으면 창 전체를 스크롤한다. */}
        <Modal.Container
          placement="center"
          scroll="outside"
          className="px-[16px] sm:px-0"
        >
          <Modal.Dialog
            aria-label="로그인"
            data-ui-plain
            className="w-full max-w-[420px] gap-0 rounded-[24px] bg-surface px-[24px] pt-[36px] pb-[28px] shadow-[0px_20px_60px_-12px_rgba(47,52,66,0.28)] sm:px-[36px]"
          >
            <Modal.CloseTrigger
              aria-label="닫기"
              className="top-[16px] right-[16px] size-[32px] rounded-[13px] bg-transparent p-0 text-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-black"
            >
              <XIcon className="size-[20px]" />
            </Modal.CloseTrigger>

            <Modal.Header className="flex flex-col items-center gap-[14px] p-0 text-center">
              {partners ? (
                <PartnersLoginLogo />
              ) : (
                <LogoFullDark className="h-[28px]" />
              )}
              {/* 콜라보 문구는 짧게(11-08 사용자: "문구를 줄여줘", PC · 모바일 모두). */}
              <p className="text-[13px] leading-[20px] text-gray-500">
                {partners
                  ? "로그인 후 콜라보 시작"
                  : "로그인 후 AI 믹시 추천과 기획안 이어서 관리"}
              </p>
            </Modal.Header>

            <Modal.Body className="m-0 mt-[24px] flex flex-col gap-[20px] overflow-visible p-0">
              {/* 모바일은 입력 칸 글자를 13px로 — 옆 "로그인 유지" · "비밀번호 재설정"과 같은 크기(11-08 사용자: "Input의 폰트 크기가 커").
                  화면 확대 막힘(maximumScale 1)이라 16px 아래여도 iOS가 확대하지 않는다. */}
              <form
                onSubmit={handleSubmit}
                noValidate
                className="flex flex-col gap-[14px] max-sm:[&_input]:text-[13px]"
              >
                <TextField
                  type="email"
                  value={email}
                  onChange={(value) => {
                    setEmail(value);
                    if (credentialError) setCredentialError(false);
                  }}
                  isInvalid={credentialError}
                  autoComplete="email"
                  aria-label="이메일"
                  fullWidth
                >
                  {/* 라벨 없이 placeholder로 안내한다. */}
                  <Input placeholder="이메일" className="rounded-[15px]" />
                </TextField>

                <TextField
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(value) => {
                    setPassword(value);
                    if (credentialError) setCredentialError(false);
                  }}
                  isInvalid={credentialError}
                  autoComplete="current-password"
                  aria-label="비밀번호"
                  fullWidth
                >
                  <InputGroup fullWidth className="rounded-[15px]">
                    <InputGroup.Input placeholder="비밀번호" />
                    <InputGroup.Suffix>
                      <Button
                        isIconOnly
                        variant="ghost"
                        size="sm"
                        aria-label={
                          showPassword ? "비밀번호 숨기기" : "비밀번호 보기"
                        }
                        onPress={() => setShowPassword((prev) => !prev)}
                        className="size-[28px] min-w-0 rounded-[11px] text-gray-400 data-[hovered=true]:text-black"
                      >
                        <EyeIcon off={showPassword} className="size-[16px]" />
                      </Button>
                    </InputGroup.Suffix>
                  </InputGroup>
                  <FieldError>
                    이메일 또는 비밀번호를 확인해 주시기 바랍니다
                  </FieldError>
                </TextField>

                <div className="flex items-center justify-between">
                  {/* HeroUI가 쓰는 accent·accent-foreground 색이 globals.css에서 shadcn 값(연보라 바탕·
                      진보라 체크)으로 덮여 있어, 체크됐을 때 브랜드 보라 바탕 + 흰 체크로 되돌린다. */}
                  <Checkbox
                    isSelected={keepLoggedIn}
                    onChange={setKeepLoggedIn}
                    className="group"
                  >
                    <Checkbox.Content className="gap-[8px]">
                      <Checkbox.Control className="size-[18px] rounded-[6px] group-data-[selected=true]:text-white! group-data-[selected=true]:before:bg-primary!">
                        <Checkbox.Indicator className="[&_svg]:stroke-white!" />
                      </Checkbox.Control>
                      <Label className="text-[13px] font-medium text-black">
                        로그인 유지
                      </Label>
                    </Checkbox.Content>
                  </Checkbox>
                  <Button
                    variant="ghost"
                    size="sm"
                    onPress={() => goTo("/find-account")}
                    className="h-auto min-w-0 p-0 text-[13px] font-medium text-gray-500 data-[hovered=true]:bg-transparent data-[hovered=true]:text-primary"
                  >
                    비밀번호 재설정
                  </Button>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  fullWidth
                  isPending={loginMutation.isPending}
                  className={`mt-[4px] bg-primary font-semibold text-white ${CONTROL_RADIUS}`}
                >
                  {loginMutation.isPending ? "로그인 중..." : "로그인"}
                </Button>
              </form>

              {/* 간편 로그인 — admix · 콜라보 화면 모두(제휴사(콜라보)도 소셜 로그인, 11-08 사용자). */}
              <div className="flex items-center gap-[12px]">
                <Separator className="flex-1 bg-stroke" />
                <span className="text-[12px] font-medium text-gray-400">
                  간편 로그인
                </span>
                <Separator className="flex-1 bg-stroke" />
              </div>

              <div className="grid grid-cols-2 gap-[8px]">
                <Button
                  variant="ghost"
                  fullWidth
                  isDisabled={snsPending}
                  onPress={() => void handleSnsLogin("kakao")}
                  className={`${SNS_BUTTON_CLASS} bg-[#FEE500] text-[#191919] data-[hovered=true]:bg-[#F5DC00]`}
                >
                  <KakaoIcon className="size-[18px] shrink-0" />
                  카카오
                </Button>
                <Button
                  variant="ghost"
                  fullWidth
                  isDisabled={snsPending}
                  onPress={() => void handleSnsLogin("naver")}
                  className={`${SNS_BUTTON_CLASS} bg-[#03C75A] text-white data-[hovered=true]:bg-[#02B350]`}
                >
                  <NaverIcon className="size-[18px] shrink-0" />
                  네이버
                </Button>
              </div>
            </Modal.Body>

            {/* 회원가입 유도 — 색은 로그인 버튼(보라)과 간편 로그인에만 쓰고, 여기는 무채색 한 줄로 조용히 둔다. */}
            <Modal.Footer className="mt-[24px] flex items-center justify-center gap-[6px] border-t border-stroke p-0 pt-[20px] text-[13px]">
              <span className="text-gray-500">아직 회원이 아니십니까?</span>
              <Button
                variant="ghost"
                size="sm"
                onPress={goToSignup}
                className="h-auto min-w-0 gap-[1px] p-0 text-[13px] font-semibold text-black underline-offset-4 data-[hovered=true]:bg-transparent data-[hovered=true]:underline"
              >
                회원가입
                <ChevronRightIcon className="size-[14px]" />
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      <Modal.Backdrop isOpen={restrictedOpen} onOpenChange={setRestrictedOpen}>
        <Modal.Container placement="center" className="px-[16px] sm:px-0">
          <Modal.Dialog
            aria-label="서비스 이용 제한"
            className="w-full max-w-[400px] gap-[20px] rounded-[24px] bg-surface p-[28px]"
          >
            <ModalKind icon={CircleAlert} danger>이용 제한</ModalKind>
            <Modal.Header className="p-0">
              <Modal.Heading className="text-[18px] leading-[28px] font-bold text-black">
                서비스 이용이 제한되었습니다
              </Modal.Heading>
            </Modal.Header>
            <Modal.Body className="m-0 p-0 text-[14px] leading-[22px] text-gray-700">
              <p>
                운영 정책 위반으로 인해 회원님의 계정 이용이 일시적으로
                제한되었습니다.
              </p>
              <p>문의가 필요한 경우 [문의하기]로 문의해 주시기 바랍니다.</p>
            </Modal.Body>
            <Modal.Footer className="p-0">
              <Button
                slot="close"
                variant="primary"
                fullWidth
                className="h-[48px] rounded-[21px] bg-primary text-[15px] font-semibold text-white"
              >
                확인
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}

/**
 * 콜라보 로그인 창 로고 — /partners 사이드바 로고(PartnersSidebar의 PartnersLogo)와 같은 모양:
 * 왼쪽 admix 심볼 + 오른쪽 위 글자 로고, 그 밑에 옅은 회색 Collaboration(Pretendard 중간 굵기).
 */
function PartnersLoginLogo() {
  return (
    <span className="flex items-center gap-[10px]">
      <Image
        src="/service/symbol.svg"
        alt=""
        width={36}
        height={37}
        className="h-[36px] w-auto shrink-0"
      />
      <span className="flex flex-col items-start gap-[5px]">
        <Image
          src="/service/admix-text-logo.svg"
          alt="admix"
          width={56}
          height={16}
          className="h-[16px] w-auto dark:brightness-0 dark:invert"
        />
        {/* "C" 왼쪽 여백(약 0.05em)만큼 당겨 글자 로고 "a" 왼쪽 끝과 맞춘다 — 사이드바 로고와 같게(11-19 사용자). */}
        <span className="-ml-[0.05em] text-[13px] leading-none font-medium tracking-[0.04em] whitespace-nowrap text-gray-400">
          Collaboration
        </span>
      </span>
    </span>
  );
}
