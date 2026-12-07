import { http } from './http';

export type RuleSeverity = 'BLOCK' | 'REVIEW';
export type RuleMatchType = 'MUST_CONTAIN' | 'MUST_NOT_CONTAIN';
export type RuleAdKind = 'CASH' | 'FINANCE' | 'LEASE';

/** A rule in the admin catalog. `custom` rules (AD-18) also carry their name, match type, phrases and ad type. */
export type ComplianceRule = {
  ruleId: string;
  enabled: boolean;
  severity: RuleSeverity;
  message: string;
  updatedBy: string;
  updatedAt: string | null;
  custom: boolean;
  name: string | null;
  matchType: RuleMatchType | null;
  phrases: string[] | null;
  /** Null applies the rule to every ad. */
  adKind: RuleAdKind | null;
};

export type CustomRuleBody = {
  name: string; matchType: RuleMatchType; phrases: string[]; adKind: RuleAdKind | null;
  severity: RuleSeverity; message: string; enabled: boolean;
};

/** The numeric id behind a custom rule id such as CUSTOM_7. */
const customId = (ruleId: string) => ruleId.replace(/^CUSTOM_/, '');

/** Platform-admin editor for the shared ad-compliance rule catalog. */
export const complianceRulesApi = {
  list: () => http.get<ComplianceRule[]>('/api/v1/admin/compliance-rules'),
  update: (ruleId: string, rule: Pick<ComplianceRule, 'enabled' | 'severity' | 'message'>) =>
    http.put<ComplianceRule>(`/api/v1/admin/compliance-rules/${encodeURIComponent(ruleId)}`, rule),
  createCustom: (body: CustomRuleBody) => http.post<ComplianceRule>('/api/v1/admin/compliance-rules/custom', body),
  updateCustom: (ruleId: string, body: CustomRuleBody) =>
    http.put<ComplianceRule>(`/api/v1/admin/compliance-rules/custom/${customId(ruleId)}`, body),
  deleteCustom: (ruleId: string) => http.delete(`/api/v1/admin/compliance-rules/custom/${customId(ruleId)}`),
};
