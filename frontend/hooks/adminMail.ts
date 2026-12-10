import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { isAxiosError } from "axios";

import { api } from "@/lib/api";
import { extractApiError } from "@/lib/apiError";

/** 메일 본문 — 에디터(Tiptap) 문서 JSON. 서버가 메일 HTML · 글 본문으로 그린다. */
export type MailDoc = { type: "doc"; content?: unknown[] };

/** 버튼 모양 — 그라데이션(from → via → to) 또는 단색(color), 알약 · 둥근 네모 */
export interface MailButtonStyle {
  style: "gradient" | "solid";
  color: string;
  from: string;
  via: string;
  to: string;
  shape: "pill" | "rounded";
}

/** 메일 상황별 템플릿 — 어드민 메일 · 카카오톡 메뉴의 메일 탭. 로고 · 광고 바닥글 말고는 다 고친다. */
export interface MailTemplateFields {
  /** 끄면 그 상황엔 메일을 보내지 않는다(직접 만든 메일은 늘 켜짐) */
  enabled: boolean;
  subject: string;
  body: MailDoc;
  button: string;
  buttonStyle: MailButtonStyle;
  /** 광고 — 제목 (광고) · 수신거부 바닥글 · 마케팅 이메일 동의 회원에게만 */
  ad: boolean;
}

export interface MailVariable {
  name: string;
  desc: string;
  sample: string;
  /** 묶음 — 문단에 이것 하나만 두면 목록으로 그려진다 */
  block: boolean;
}

export interface MailTemplate {
  key: string;
  label: string;
  group: string;
  when: string;
  to: string;
  /** 버튼을 누르면 가는 곳(기본) */
  link: string;
  /** 버튼 주소(코드에서 정함, 보기만) — #{값}은 보낼 때 바뀐다 */
  linkUrl: string;
  /** 받는 회원 유형 */
  members: MailMember[];
  /** 본문에 콜라보 브랜드 사진을 넣을 수 있는지 */
  brandImage: boolean;
  variables: MailVariable[];
  current: MailTemplateFields;
  default: MailTemplateFields;
  customized: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface MailTemplateBoard {
  templates: MailTemplate[];
  limits: {
    subject: number;
    text: number;
    button: number;
  };
}

const KEY = ["adminMail", "templates"] as const;
const PATH = "/admin/collab/mail";

export const useMailTemplates = () =>
  useQuery({
    queryKey: KEY,
    queryFn: () =>
      api.get<MailTemplateBoard>(`${PATH}/templates`).then((r) => r.data),
  });

function useSaved() {
  const qc = useQueryClient();
  return (board: MailTemplateBoard) => qc.setQueryData(KEY, board);
}

export type MailDraft = MailTemplateFields;

export const useSaveMailTemplate = () => {
  const saved = useSaved();
  return useMutation({
    mutationFn: ({ key, fields }: { key: string; fields: MailDraft }) =>
      api
        .put<MailTemplateBoard>(`${PATH}/templates/${key}`, fields)
        .then((r) => r.data),
    onSuccess: saved,
  });
};

export type MailPreview =
  | { subject: string; html: string; error: null }
  | { subject: null; html: null; error: string };

export type MailMember = "advertiser" | "partner";

/** 화면에 적힌 글로 만든 실제 메일(예시 값). 글이 맞지 않으면(변수 · 길이) error 에 서버 문구.
 * member — 광고주 · 제휴사가 같이 받는 메일의 예시 유형. */
export const useMailPreview = (key: string, fields: MailDraft, member?: MailMember) =>
  useQuery({
    queryKey: ["adminMail", "preview", key, fields, member],
    queryFn: async (): Promise<MailPreview> => {
      try {
        const r = await api.post<{ subject: string; html: string }>(
          `${PATH}/templates/${key}/preview`,
          { ...fields, previewMember: member },
        );
        return { ...r.data, error: null };
      } catch (err) {
        if (isAxiosError(err) && err.response?.status === 400)
          return { subject: null, html: null, error: extractApiError(err) };
        throw err;
      }
    },
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: Infinity,
  });

/** 본문 사진 올리기 — 저장된 주소를 돌려준다. */
export const useUploadMailImage = () =>
  useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return api
        .post<{ url: string }>(`${PATH}/images`, form)
        .then((r) => r.data.url);
    },
  });

export const useTestMailTemplate = () =>
  useMutation({
    mutationFn: ({
      key,
      fields,
      email,
      member,
    }: {
      key: string;
      fields: MailDraft;
      email: string;
      member?: MailMember;
    }) =>
      api
        .post<{ ok: boolean }>(`${PATH}/templates/${key}/test`, {
          ...fields,
          email,
          previewMember: member,
        })
        .then((r) => r.data),
  });
