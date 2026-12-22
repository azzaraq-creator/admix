import { useMutation, useQueryClient } from "@tanstack/react-query";

import { contractKeys } from "@/hooks/collabContract";
import type {
  AdminAdvCollabRequestDetail,
  AdvertiserBizAction,
  BizAction,
} from "@/lib/adminCollab";
import type { PlanRoundPayload } from "@/lib/collabPlan";
import type {
  AdminCollabDetail,
  AdminCollabPayload,
  AdminPartnerMember,
  AgreementAction,
  CollabPhotoStep,
  ParticipantStatus,
  StoreRequestStatus,
} from "@/lib/partners";

import { adminPartnersKeys } from "../adminPartners/keys";
import {
  adminCollabApi,
  type AdminCollabRequestPayload,
  type StartRecruitingPayload,
  type StoreTypePayload,
  type UpdateMemberPayload,
} from "./apis";
import { adminCollabKeys } from "./keys";

/** 회원 · 매장 연결이 바뀌면 매장 목록 · 숫자도 같이 다시 불러온다. */
function useMemberSaved() {
  const queryClient = useQueryClient();
  return (member: AdminPartnerMember) => {
    queryClient.setQueryData(adminCollabKeys.member(member.id), member);
    void queryClient.invalidateQueries({ queryKey: adminCollabKeys.all });
    void queryClient.invalidateQueries({ queryKey: adminPartnersKeys.all });
  };
}

/** 콜라보 상세를 돌려받는 처리 — 받은 값으로 바로 바꾸고 목록 · 숫자는 다시 불러온다. */
function useCollabSaved() {
  const queryClient = useQueryClient();
  return (detail: AdminCollabDetail) => {
    queryClient.setQueryData(adminCollabKeys.collab(detail.id), detail);
    void queryClient.invalidateQueries({
      queryKey: [...adminCollabKeys.all, "collabs"],
    });
    void queryClient.invalidateQueries({ queryKey: adminCollabKeys.summary() });
    // 확정 기획안이 새 차수로 바뀌었으면 의뢰 상세 · 목록(차수 기록 · 확정 기획안)도 다시.
    if (detail.planRound != null) {
      void queryClient.invalidateQueries({
        queryKey: [...adminCollabKeys.all, "advRequest"],
      });
      void queryClient.invalidateQueries({
        queryKey: [...adminCollabKeys.all, "advRequests"],
      });
    }
  };
}

/** 광고주 상호 · 사업자번호 저장 — 받은 상세로 바로 바꾸고 광고주 목록은 다시 불러온다. */
export const useUpdateAdvertiserBiz = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      bizName,
      bizNo,
    }: {
      id: string;
      bizName: string | null;
      bizNo: string | null;
    }) =>
      adminCollabApi.updateAdvertiserBiz(id, {
        business_name: bizName,
        business_registration_no: bizNo,
      }),
    onSuccess: (member) => {
      queryClient.setQueryData(adminCollabKeys.advertiser(member.id), member);
      void queryClient.invalidateQueries({
        queryKey: [...adminCollabKeys.all, "advertisers"],
      });
    },
  });
};

/** 광고주 사업자 인증(11-18) — 받은 값으로 상세를 바꾸고 목록 · 메뉴 숫자는 다시 불러온다. */
export const useAdvertiserBizAction = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      action,
      reason,
    }: {
      id: string;
      action: AdvertiserBizAction;
      reason?: string | null;
    }) => adminCollabApi.advertiserBizAction(id, action, reason),
    onSuccess: (member) => {
      queryClient.setQueryData(adminCollabKeys.advertiser(member.id), member);
      void queryClient.invalidateQueries({ queryKey: adminCollabKeys.all });
    },
  });
};

/** 사업자등록증 대신 올리기(11-19). */
export const useUploadBizFile = () => {
  const onSaved = useMemberSaved();
  return useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) =>
      adminCollabApi.uploadBizFile(id, file),
    onSuccess: onSaved,
  });
};

export const useBizAction = () => {
  const onSaved = useMemberSaved();
  return useMutation({
    mutationFn: ({
      id,
      action,
      reason,
    }: {
      id: string;
      action: BizAction;
      reason?: string | null;
    }) => adminCollabApi.bizAction(id, action, reason),
    onSuccess: onSaved,
  });
};

/** 기본협약 해지(갱신 거절) · 해지 취소(096, 11-18). */
export const useAgreementAction = () => {
  const onSaved = useMemberSaved();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: AgreementAction }) =>
      adminCollabApi.agreementAction(id, action),
    onSuccess: onSaved,
  });
};

export const useUpdateCollabMember = () => {
  const onSaved = useMemberSaved();
  return useMutation({
    mutationFn: ({ id, ...payload }: { id: string } & UpdateMemberPayload) =>
      adminCollabApi.updateMember(id, payload),
    onSuccess: onSaved,
  });
};

export const useLinkStore = () => {
  const onSaved = useMemberSaved();
  return useMutation({
    mutationFn: ({ id, storeCode }: { id: string; storeCode: string }) =>
      adminCollabApi.linkStore(id, storeCode),
    onSuccess: onSaved,
  });
};

export const useUnlinkStore = () => {
  const onSaved = useMemberSaved();
  return useMutation({
    mutationFn: ({ id, storeId }: { id: string; storeId: string }) =>
      adminCollabApi.unlinkStore(id, storeId),
    onSuccess: onSaved,
  });
};

export const useUpdateStoreRequest = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: { status?: StoreRequestStatus; admin_reply?: string | null };
    }) => adminCollabApi.updateRequest(id, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminCollabKeys.all });
      void queryClient.invalidateQueries({ queryKey: adminPartnersKeys.all });
    },
  });
};

export const useSaveCollab = () => {
  const onSaved = useCollabSaved();
  return useMutation({
    // 어드민에서 새로 만들기는 없앴다(11-26) — 고치기만.
    mutationFn: ({ id, payload }: { id: string; payload: AdminCollabPayload }) =>
      adminCollabApi.updateCollab(id, payload),
    onSuccess: onSaved,
  });
};

/** 광고주 대신 콜라보 취소 — 받은 상세로 바꾸고 목록 · 거래(계약 · 입금)는 다시 불러온다. */
export const useCancelCollab = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => adminCollabApi.cancelCollab(id),
    onSuccess: (detail: AdminCollabDetail) => {
      queryClient.setQueryData(adminCollabKeys.collab(detail.id), detail);
      void queryClient.invalidateQueries({ queryKey: adminCollabKeys.all });
    },
  });
};

/**
 * 매장 변동(117) — 빠진 매장은 계약서 줄이 서명 안 해도 되는 줄로 바뀌니 계약서도 다시 불러온다.
 * 다시 제안할 대체 매장 수가 콜라보 진행 메뉴 숫자에 들어 있어 거래 목록도.
 */
function useChangeSaved() {
  const onSaved = useCollabSaved();
  const queryClient = useQueryClient();
  return (detail: AdminCollabDetail) => {
    onSaved(detail);
    void queryClient.invalidateQueries({ queryKey: contractKeys.admin(detail.id) });
    void queryClient.invalidateQueries({ queryKey: contractKeys.adminDeals() });
  };
}

export const useDropParticipant = () => {
  const onSaved = useChangeSaved();
  return useMutation({
    mutationFn: ({
      participantId,
      reason,
      proposedStoreCode,
    }: {
      participantId: string;
      reason: string;
      proposedStoreCode: string | null;
    }) =>
      adminCollabApi.dropParticipant(participantId, reason, proposedStoreCode),
    onSuccess: onSaved,
  });
};

export const useProposeReplacement = () => {
  const onSaved = useChangeSaved();
  return useMutation({
    mutationFn: ({
      changeId,
      storeCode,
    }: {
      changeId: string;
      storeCode: string;
    }) => adminCollabApi.proposeReplacement(changeId, storeCode),
    onSuccess: onSaved,
  });
};

export const useEditStoreChange = () => {
  const onSaved = useCollabSaved();
  return useMutation({
    mutationFn: ({ changeId, reason }: { changeId: string; reason: string }) =>
      adminCollabApi.editStoreChange(changeId, reason),
    onSuccess: onSaved,
  });
};

export const useBulkParticipantStatus = () => {
  const onSaved = useCollabSaved();
  return useMutation({
    mutationFn: ({
      collabId,
      ids,
      status,
    }: {
      collabId: string;
      ids: string[];
      status: ParticipantStatus;
    }) => adminCollabApi.bulkStatus(collabId, ids, status),
    onSuccess: onSaved,
  });
};

export const useUpdateParticipant = () => {
  const onSaved = useCollabSaved();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Parameters<typeof adminCollabApi.updateParticipant>[1];
    }) => adminCollabApi.updateParticipant(id, payload),
    onSuccess: onSaved,
  });
};

export const useUploadParticipantPhoto = () => {
  const onSaved = useCollabSaved();
  return useMutation({
    mutationFn: ({
      participantId,
      step,
      file,
    }: {
      participantId: string;
      step: CollabPhotoStep;
      file: File;
    }) => adminCollabApi.uploadPhoto(participantId, step, file),
    onSuccess: onSaved,
  });
};

export const useDeleteParticipantPhoto = () => {
  // 검토 대기 사진을 지우면 콜라보 진행 메뉴 숫자도 바뀐다.
  const onSaved = useChangeSaved();
  return useMutation({
    mutationFn: (photoId: string) => adminCollabApi.deletePhoto(photoId),
    onSuccess: onSaved,
  });
};

/** 점검 사진 검토 — 광고주에게 올리기 · 내리기(118). 검토 대기 수가 콜라보 진행 메뉴 숫자에 들어 있다. */
export const usePublishParticipantPhoto = () => {
  const onSaved = useChangeSaved();
  return useMutation({
    mutationFn: ({ photoId, published }: { photoId: string; published: boolean }) =>
      adminCollabApi.publishPhoto(photoId, published),
    onSuccess: onSaved,
  });
};

/** 설치 · 철수 방문 안내 보내기(118). */
export const useSendCollabVisits = () => {
  const onSaved = useCollabSaved();
  return useMutation({
    mutationFn: ({
      collabId,
      kind,
      rows,
    }: {
      collabId: string;
      kind: "install" | "removal";
      rows: Parameters<typeof adminCollabApi.sendVisits>[2];
    }) => adminCollabApi.sendVisits(collabId, kind, rows),
    onSuccess: onSaved,
  });
};

/** 철수 완료 기록 · 되돌리기(119) — 상세 · 진행 목록 · 달력이 다시 받는다. */
export const useRecordCollabRemovals = () => {
  const onSaved = useCollabSaved();
  return useMutation({
    mutationFn: ({
      collabId,
      participantIds,
      done,
      at,
    }: {
      collabId: string;
      participantIds: string[];
      done: boolean;
      at?: string;
    }) => adminCollabApi.recordRemovals(collabId, participantIds, done, at),
    onSuccess: onSaved,
  });
};

/** 결과 보고서 파일 올리기(086) — 하나씩. 여러 개는 차례로 부른다. */
export const useUploadCollabReport = () => {
  const onSaved = useCollabSaved();
  return useMutation({
    mutationFn: ({ collabId, file }: { collabId: string; file: File }) =>
      adminCollabApi.uploadReport(collabId, file),
    onSuccess: onSaved,
  });
};

/** 결과 보고서 임시 글 저장(134). */
export const useSaveCollabReportNote = () => {
  const onSaved = useCollabSaved();
  return useMutation({
    mutationFn: ({
      collabId,
      note,
    }: {
      collabId: string;
      note: { summary: string; result: string; feedback: string; next: string };
    }) => adminCollabApi.saveReportNote(collabId, note),
    onSuccess: onSaved,
  });
};

export const useDeleteCollabReport = () => {
  const onSaved = useCollabSaved();
  return useMutation({
    mutationFn: (fileId: string) => adminCollabApi.deleteReport(fileId),
    onSuccess: onSaved,
  });
};

export const useAddCollabNotice = () => {
  const onSaved = useCollabSaved();
  return useMutation({
    mutationFn: ({
      collabId,
      payload,
    }: {
      collabId: string;
      payload: { title: string; body: string; author?: string | null };
    }) => adminCollabApi.addNotice(collabId, payload),
    onSuccess: onSaved,
  });
};

export const useDeleteCollabNotice = () => {
  const onSaved = useCollabSaved();
  return useMutation({
    mutationFn: (noticeId: string) => adminCollabApi.deleteNotice(noticeId),
    onSuccess: onSaved,
  });
};

export const useUploadCollabImage = () =>
  useMutation({ mutationFn: (file: File) => adminCollabApi.uploadImage(file) });

/** 매장 유형 관리 — 유형 더하기 · 고치기 · 지우기. 매장 목록(유형 이름)도 같이 다시 불러온다. */
function useStoreTypesSaved() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({
      queryKey: adminCollabKeys.storeTypes(),
    });
    void queryClient.invalidateQueries({ queryKey: adminPartnersKeys.all });
  };
}

export const useCreateStoreType = () => {
  const onSaved = useStoreTypesSaved();
  return useMutation({
    mutationFn: (payload: StoreTypePayload) =>
      adminCollabApi.createStoreType(payload),
    onSuccess: onSaved,
  });
};

export const useUpdateStoreType = () => {
  const onSaved = useStoreTypesSaved();
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: StoreTypePayload }) =>
      adminCollabApi.updateStoreType(id, payload),
    onSuccess: onSaved,
  });
};

export const useDeleteStoreType = () => {
  const onSaved = useStoreTypesSaved();
  return useMutation({
    mutationFn: (id: number) => adminCollabApi.deleteStoreType(id),
    onSuccess: onSaved,
  });
};

/** 확정한 의뢰로 매장 모집 시작(101) — 새 콜라보는 콜라보 목록 · 진행에, 의뢰는 다시 불러와 "콜라보 진행 보기"로. */
export const useStartRecruiting = () => {
  const queryClient = useQueryClient();
  const onSaved = useCollabSaved();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: StartRecruitingPayload;
    }) => adminCollabApi.startRecruiting(id, payload),
    onSuccess: (detail: AdminCollabDetail, { id }) => {
      onSaved(detail);
      void queryClient.invalidateQueries({
        queryKey: adminCollabKeys.advRequest(id),
      });
      void queryClient.invalidateQueries({
        queryKey: [...adminCollabKeys.all, "advRequests"],
      });
    },
  });
};

/** 의뢰서 작성(103) — admix가 광고주 대신 써서 올린다. 받은 의뢰서를 상세 캐시에 넣고 목록은 다시 불러온다. */
export const useCreateAdvRequest = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: AdminCollabRequestPayload) =>
      adminCollabApi.createAdvRequest(payload),
    onSuccess: (detail: AdminAdvCollabRequestDetail) => {
      queryClient.setQueryData(adminCollabKeys.advRequest(detail.id), detail);
      void queryClient.invalidateQueries({
        queryKey: [...adminCollabKeys.all, "advRequests"],
      });
      void queryClient.invalidateQueries({ queryKey: adminCollabKeys.summary() });
    },
  });
};

/** admix가 대신 쓴 의뢰서(103)의 추가 기획 첨부 — 올린 뒤 받은 의뢰서로 상세를 바꾼다. */
export const useUploadAdvRequestFile = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) =>
      adminCollabApi.uploadAdvRequestFile(id, file),
    onSuccess: (detail: AdminAdvCollabRequestDetail) => {
      queryClient.setQueryData(adminCollabKeys.advRequest(detail.id), detail);
    },
  });
};

/** 회원 아닌 광고주 의뢰 확정(103) — 상세는 바로 바꾸고 목록 · 매장 모집 · 사이드 메뉴 숫자는 다시 불러온다. */
export const useConfirmAdvRequest = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, round }: { id: string; round: number }) =>
      adminCollabApi.confirmAdvRequest(id, round),
    onSuccess: (detail: AdminAdvCollabRequestDetail) => {
      queryClient.setQueryData(adminCollabKeys.advRequest(detail.id), detail);
      void queryClient.invalidateQueries({
        queryKey: [...adminCollabKeys.all, "advRequests"],
      });
      void queryClient.invalidateQueries({
        queryKey: adminCollabKeys.recruitBoard(),
      });
      void queryClient.invalidateQueries({ queryKey: adminCollabKeys.summary() });
    },
  });
};

/** 어드민 의뢰 취소(103) — 상세는 바로 바꾸고 목록 · 매장 모집(확정 의뢰) · 사이드 메뉴 숫자는 다시 불러온다. */
/** 확정 취소 — 목록 · 매장 모집(확정 의뢰) · 메뉴 숫자도 다시 받는다. */
export const useUnconfirmAdvRequest = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => adminCollabApi.unconfirmAdvRequest(id),
    onSuccess: (detail: AdminAdvCollabRequestDetail) => {
      queryClient.setQueryData(adminCollabKeys.advRequest(detail.id), detail);
      void queryClient.invalidateQueries({
        queryKey: [...adminCollabKeys.all, "advRequests"],
      });
      void queryClient.invalidateQueries({
        queryKey: adminCollabKeys.recruitBoard(),
      });
      void queryClient.invalidateQueries({ queryKey: adminCollabKeys.summary() });
    },
  });
};

export const useCancelAdvRequest = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => adminCollabApi.cancelAdvRequest(id),
    onSuccess: (detail: AdminAdvCollabRequestDetail) => {
      queryClient.setQueryData(adminCollabKeys.advRequest(detail.id), detail);
      void queryClient.invalidateQueries({
        queryKey: [...adminCollabKeys.all, "advRequests"],
      });
      // 모집 전 취소는 콜라보 진행 결과 탭에 의뢰 줄로 남는다.
      void queryClient.invalidateQueries({
        queryKey: [...adminCollabKeys.all, "collabs", "results"],
      });
      void queryClient.invalidateQueries({
        queryKey: adminCollabKeys.recruitBoard(),
      });
      void queryClient.invalidateQueries({ queryKey: adminCollabKeys.summary() });
    },
  });
};

/** admix 기획안 보내기(085) — 받은 의뢰서로 바로 바꾸고 목록 · 사이드 메뉴 숫자는 다시 불러온다. */
export const useSendAdvRequestRound = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: PlanRoundPayload }) =>
      adminCollabApi.sendAdvRequestRound(id, payload),
    onSuccess: (detail: AdminAdvCollabRequestDetail) => {
      queryClient.setQueryData(adminCollabKeys.advRequest(detail.id), detail);
      void queryClient.invalidateQueries({
        queryKey: [...adminCollabKeys.all, "advRequests"],
      });
      void queryClient.invalidateQueries({ queryKey: adminCollabKeys.summary() });
    },
  });
};
