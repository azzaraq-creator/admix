import type { BizLicenseParams } from "@/lib/bizLicense";
import type { WithdrawalParams } from "@/lib/withdrawal";

import type { MemberListParams } from "./apis";

export const membersKeys = {
  all: ["members"] as const,
  list: (params?: MemberListParams) =>
    [...membersKeys.all, "list", params ?? {}] as const,
  detail: (id: string) => [...membersKeys.all, "detail", id] as const,
  bizLicenses: (params: BizLicenseParams) =>
    [...membersKeys.all, "bizLicenses", params] as const,
  withdrawals: (params: WithdrawalParams) =>
    [...membersKeys.all, "withdrawals", params] as const,
  withdrawalRecords: (userId: string) =>
    [...membersKeys.all, "withdrawalRecords", userId] as const,
};
