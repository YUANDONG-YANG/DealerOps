import { useEffect, useState } from 'react';
import {
  complianceRulesApi, type ComplianceRule, type CustomRuleBody, type RuleAdKind, type RuleMatchType,
} from '../api/complianceRules';
import { describeError } from '../api/errors';
import { fieldErrorsOf } from '../api/http';
import { enumLabel } from '../format';
import ConfirmDialog from './ConfirmDialog';
import FormDrawer from './FormDrawer';
import { SortableTh, useSort } from './TableSort';
import { useFormBaseline } from './unsavedChanges';

const STALE_NOTICE = 'Existing ad checks are stale and must be rerun before Ready or export.';

const EMPTY_RULE = {
  name: '', matchType: 'MUST_CONTAIN' as RuleMatchType, phrases: '', adKind: '' as RuleAdKind | '',
  severity: 'REVIEW' as ComplianceRule['severity'], message: '', enabled: true,
};

const FIELD_LABELS: Record<string, string> = {
  name: 'Name', matchType: 'Match', phrases: 'Phrases', adKind: 'Ad type', severity: 'Severity', message: 'Message',
};

/** The request body of a custom rule; phrases are typed one per line. */
function customBody(rule: typeof EMPTY_RULE): CustomRuleBody {
  return {
    name: rule.name, matchType: rule.matchType, adKind: rule.adKind || null, severity: rule.severity,
    message: rule.message, enabled: rule.enabled,
    phrases: rule.phrases.split('\n').map((p) => p.trim()).filter(Boolean),
  };
}

function toForm(rule: ComplianceRule): typeof EMPTY_RULE {
  return {
    name: rule.name ?? '', matchType: rule.matchType ?? 'MUST_CONTAIN', phrases: (rule.phrases ?? []).join('\n'),
    adKind: rule.adKind ?? '', severity: rule.severity, message: rule.message, enabled: rule.enabled,
  };
}

function summary(rule: ComplianceRule) {
  const how = rule.matchType === 'MUST_NOT_CONTAIN' ? 'Must not contain' : 'Must contain one of';
  return `${how}: ${(rule.phrases ?? []).join(', ')} · ${rule.adKind ? `${enumLabel(rule.adKind)} ads` : 'Every ad'}`;
}

/** Admin editor for the ad compliance rules: built-in rules (AD-15) and rules the admin adds (AD-18). */
export default function ComplianceRulesPanel() {
  const [rules, setRules] = useState<ComplianceRule[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');
  const [notice, setNotice] = useState('');
  // The custom rule being added (ruleId '') or edited, or null while the form is closed.
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_RULE);
  const baseline = useFormBaseline(form);
  const [formError, setFormError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ComplianceRule | null>(null);

  useEffect(() => {
    complianceRulesApi.list().then((response) => setRules(response.data))
      .catch((reason) => setError(describeError(reason, 'load compliance rules')))
      .finally(() => setLoading(false));
  }, []);

  async function save(rule: ComplianceRule) {
    setSaving(rule.ruleId); setError(''); setNotice('');
    try {
      const response = rule.custom
        ? await complianceRulesApi.updateCustom(rule.ruleId, customBody(toForm(rule)))
        : await complianceRulesApi.update(rule.ruleId, { enabled: rule.enabled, severity: rule.severity, message: rule.message });
      setRules((current) => current.map((item) => item.ruleId === rule.ruleId ? response.data : item));
      setNotice(`Rule saved. ${STALE_NOTICE}`);
    } catch (reason) { setError(describeError(reason, 'save compliance rule')); }
    finally { setSaving(''); }
  }

  function openForm(rule: ComplianceRule | null) {
    const values = rule ? toForm(rule) : EMPTY_RULE;
    setForm(values); baseline.reset(values); setFormError(''); setEditing(rule?.ruleId ?? '');
  }

  async function submitForm() {
    if (editing == null) return;
    setFormError(''); setNotice(''); setSaving('form');
    try {
      const body = customBody(form);
      if (editing) {
        const response = await complianceRulesApi.updateCustom(editing, body);
        setRules((current) => current.map((item) => item.ruleId === editing ? response.data : item));
      } else {
        const response = await complianceRulesApi.createCustom(body);
        setRules((current) => [...current, response.data]);
      }
      setEditing(null);
      setNotice(`Rule ${editing ? 'saved' : 'added'}. ${STALE_NOTICE}`);
    } catch (reason) {
      const parts = Object.entries(fieldErrorsOf(reason)).map(([field, text]) => `${FIELD_LABELS[field] ?? field}: ${text}`);
      setFormError(parts.length ? parts.join(' ') : describeError(reason, 'save compliance rule'));
    } finally { setSaving(''); }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null); setError(''); setNotice('');
    try {
      await complianceRulesApi.deleteCustom(target.ruleId);
      setRules((current) => current.filter((item) => item.ruleId !== target.ruleId));
      setNotice(`Rule deleted. ${STALE_NOTICE}`);
    } catch (reason) { setError(describeError(reason, 'delete compliance rule')); }
  }

  const ruleSort = useSort(rules);
  const setField = (ruleId: string, patch: Partial<ComplianceRule>) =>
    setRules((all) => all.map((item) => item.ruleId === ruleId ? { ...item, ...patch } : item));

  if (loading) return <p className="muted">Loading compliance rules…</p>;
  return (
    <section>
      <div className="toolbar">
        <h2>Ad compliance rules</h2>
        <button className="btn btn-primary" onClick={() => openForm(null)}>Add rule</button>
      </div>
      <p className="muted">Disabled rules are skipped. BLOCK stops Ready and export; REVIEW is advisory. Saving any rule invalidates previous checks across dealerships. A message left as shown keeps the engine’s finding-specific wording. Rules you add check the ad title and body for phrases, ignoring case.</p>
      {error && <p className="danger-text">{error}</p>}
      {notice && <p className="success-text">{notice}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Rule</th>
            <SortableTh label="Enabled" sortKey="enabled" sort={ruleSort.sort} onSort={ruleSort.toggle} />
            <SortableTh label="Severity" sortKey="severity" sort={ruleSort.sort} onSort={ruleSort.toggle} />
            <th>Message</th><th>Action</th></tr></thead>
          <tbody>{ruleSort.sorted.map((rule) => (
            <tr key={rule.ruleId}>
              <td>{rule.custom
                ? <><span className="tag tag-info">Custom</span> {rule.name}<div className="muted">{summary(rule)}</div></>
                : rule.ruleId}</td>
              <td><input aria-label={`${rule.ruleId} enabled`} type="checkbox" checked={rule.enabled}
                onChange={(event) => setField(rule.ruleId, { enabled: event.target.checked })} /></td>
              <td><select className="select" aria-label={`${rule.ruleId} severity`} value={rule.severity}
                onChange={(event) => setField(rule.ruleId, { severity: event.target.value as ComplianceRule['severity'] })}>
                <option value="BLOCK">BLOCK</option><option value="REVIEW">REVIEW</option>
              </select></td>
              <td><input className="input" aria-label={`${rule.ruleId} message`} value={rule.message}
                onChange={(event) => setField(rule.ruleId, { message: event.target.value })} /></td>
              <td>
                <button className="btn" disabled={saving === rule.ruleId} onClick={() => void save(rule)}>{saving === rule.ruleId ? 'Saving…' : 'Save'}</button>
                {rule.custom && (
                  <>
                    <button className="btn-link" onClick={() => openForm(rule)}>Edit</button>
                    <button className="btn-link danger" onClick={() => setDeleteTarget(rule)}>Delete</button>
                  </>
                )}
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>

      <FormDrawer title={editing ? 'Edit rule' : 'Add rule'} open={editing != null} dirty={baseline.dirty} onClose={() => setEditing(null)}>
        {formError && <p className="danger-text">{formError}</p>}
        <div className="form-item"><label className="form-label form-required" htmlFor="rule-name">Name</label>
          <input id="rule-name" className="input" maxLength={120} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
        </div>
        <div className="form-item"><label className="form-label form-required" htmlFor="rule-match">Match</label>
          <select id="rule-match" className="select" value={form.matchType}
            onChange={(e) => setForm((f) => ({ ...f, matchType: e.target.value as RuleMatchType }))}>
            <option value="MUST_CONTAIN">The ad must contain at least one phrase</option>
            <option value="MUST_NOT_CONTAIN">The ad must not contain any phrase</option>
          </select>
        </div>
        <div className="form-item"><label className="form-label form-required" htmlFor="rule-phrases">Phrases (one per line)</label>
          <textarea id="rule-phrases" className="input" value={form.phrases} onChange={(e) => setForm((f) => ({ ...f, phrases: e.target.value }))} />
        </div>
        <div className="form-item"><label className="form-label" htmlFor="rule-adkind">Ad type</label>
          <select id="rule-adkind" className="select" value={form.adKind}
            onChange={(e) => setForm((f) => ({ ...f, adKind: e.target.value as RuleAdKind | '' }))}>
            <option value="">Every ad</option><option value="CASH">Cash</option>
            <option value="FINANCE">Finance</option><option value="LEASE">Lease</option>
          </select>
        </div>
        <div className="form-item"><label className="form-label form-required" htmlFor="rule-severity">Severity</label>
          <select id="rule-severity" className="select" value={form.severity}
            onChange={(e) => setForm((f) => ({ ...f, severity: e.target.value as ComplianceRule['severity'] }))}>
            <option value="BLOCK">BLOCK</option><option value="REVIEW">REVIEW</option>
          </select>
        </div>
        <div className="form-item"><label className="form-label form-required" htmlFor="rule-message">Message</label>
          <input id="rule-message" className="input" maxLength={500} value={form.message} onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))} />
        </div>
        <div className="form-item">
          <label className="checkbox-label">
            <input type="checkbox" checked={form.enabled} onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))} /> Enabled
          </label>
        </div>
        <button className="btn btn-primary" disabled={saving === 'form'} onClick={() => void submitForm()}>
          {saving === 'form' ? 'Saving…' : editing ? 'Save' : 'Add rule'}
        </button>
      </FormDrawer>

      <ConfirmDialog open={deleteTarget != null} title="Delete rule"
        message={`Delete the rule "${deleteTarget?.name ?? ''}"? Existing ad checks become stale.`}
        confirmLabel="Delete" onConfirm={() => void confirmDelete()} onCancel={() => setDeleteTarget(null)} />
    </section>
  );
}
