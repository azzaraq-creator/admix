import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api";

/** 제휴사 카카오톡(브랜드메시지) 상황별 템플릿 — 어드민 카카오톡 메뉴. */
export type KakaoImageMode = "none" | "brand" | "upload";

export interface KakaoTemplateFields {
  enabled: boolean;
  body: string;
  button: string;
  imageMode: KakaoImageMode;
  imageUrl: string | null;
  /** 광고 — (광고) 첫 줄 · 수신거부 줄이 붙고 밤엔 아침 8시에. 아니면 안내(본문만, 밤에도 바로). */
  ad: boolean;
}

export interface KakaoVariable {
  name: string;
  desc: string;
  sample: string;
}

export interface KakaoTemplate {
  key: string;
  label: string;
  group: string;
  when: string;
  to: string;
  /** 버튼을 누르면 가는 곳(기본) */
  link: string;
  /** 버튼 주소(코드에서 정함, 보기만) — #{값}은 보낼 때 바뀐다 */
  linkUrl: string;
  variables: KakaoVariable[];
  imageModes: KakaoImageMode[];
  current: KakaoTemplateFields;
  default: KakaoTemplateFields;
  customized: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface KakaoTemplateBoard {
  templates: KakaoTemplate[];
  /** 광고 카카오톡에 똑같이 붙는 줄 — 첫 줄 · 끝의 수신거부 · 문의 */
  frame: {
    head: string;
    optOut: string;
    contact: string;
    defaultHead: string;
    defaultOptOut: string;
    defaultContact: string;
    customized: boolean;
    updatedAt: string | null;
    updatedBy: string | null;
  };
  limits: {
    text: number;
    textBreaks: number;
    imageText: number;
    imageBreaks: number;
    button: number;
    head: number;
    optOut: number;
    contact: number;
  };
  /** 이 서버에 솔라피 키가 있어 실제로 보내는지 */
  sending: boolean;
}

const KEY = ["adminKakao", "templates"] as const;
const PATH = "/admin/collab/kakao";

export const useKakaoTemplates = () =>
  useQuery({
    queryKey: KEY,
    queryFn: () =>
      api.get<KakaoTemplateBoard>(`${PATH}/templates`).then((r) => r.data),
  });

function useSaved() {
  const qc = useQueryClient();
  return (board: KakaoTemplateBoard) => qc.setQueryData(KEY, board);
}

export const useSaveKakaoTemplate = () => {
  const saved = useSaved();
  return useMutation({
    mutationFn: ({
      key,
      fields,
    }: {
      key: string;
      fields: KakaoTemplateFields;
    }) =>
      api
        .put<KakaoTemplateBoard>(`${PATH}/templates/${key}`, fields)
        .then((r) => r.data),
    onSuccess: saved,
  });
};

export const useSaveKakaoFrame = () => {
  const saved = useSaved();
  return useMutation({
    mutationFn: (frame: { head: string; optOut: string; contact: string }) =>
      api.put<KakaoTemplateBoard>(`${PATH}/frame`, frame).then((r) => r.data),
    onSuccess: saved,
  });
};

export const useUploadKakaoImage = () =>
  useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return api
        .post<{ url: string }>(`${PATH}/images`, form)
        .then((r) => r.data.url);
    },
  });

export const useTestKakaoTemplate = () =>
  useMutation({
    mutationFn: ({
      key,
      fields,
      phone,
    }: {
      key: string;
      fields: KakaoTemplateFields;
      phone: string;
    }) =>
      api
        .post<{ scheduledAt: string | null; image: boolean }>(
          `${PATH}/templates/${key}/test`,
          { ...fields, phone },
        )
        .then((r) => r.data),
  });
