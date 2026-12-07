import { useCallback, useEffect, useRef, useState } from 'react';
import AppLayout from '../layouts/AppLayout';
import DataTable from '../components/DataTable';
import { useSort } from '../components/TableSort';
import FormDrawer from '../components/FormDrawer';
import { useFormBaseline } from '../components/unsavedChanges';
import ConfirmDialog from '../components/ConfirmDialog';
import PageState from '../components/PageState';
import PendingAccounts from '../components/PendingAccounts';
import ComplianceRulesPanel from '../components/ComplianceRulesPanel';
import AuditLogPanel from '../components/AuditLogPanel';
import DealerAttachmentsField from '../components/DealerAttachmentsField';
import { adminApi, isJoinRequestSent, type Dealer, type Member } from '../api/admin';
import { auditApi } from '../api/audit';
import { apiError, codeOf, collectAllPages, fieldErrorsOf, statusOf } from '../api/http';
import { describeError, errorReason } from '../api/errors';
import { enumLabel } from '../format';
import SearchSuggest, { SUGGEST_LIMIT, matchesAny, uniqueSuggestions, type Suggestion } from '../components/SearchSuggest';
import { useSessionStore } from '../store/session';

type FlatMember = Member & { dealerId: number; legalName: string };

const memberContact = (m: Member) => [m.email, m.phone].filter(Boolean).join(' / ') || 'No contact provided';

function isForbidden(e: unknown) {
  return codeOf(e) === 'FORBIDDEN' || statusOf(e) === 403;
}

const DEALER_FIELDS = [
  ['legalName', 'Legal name'], ['contactPhone', 'Contact phone'],
  ['contactEmail', 'Contact email'], ['contactAddress', 'Contact address'],
] as const;
// Required on create; on edit only once stored, so an older dealership can be saved before they are filled in.
const REGISTRATION_FIELDS = [
  ['dealerNumber', 'Dealer number'], ['hstNumber', 'HST number'], ['mailingAddress', 'Mailing address'],
] as const;
const DEALER_LABELS: Record<string, string> = Object.fromEntries([
  ...DEALER_FIELDS, ...REGISTRATION_FIELDS, ['employeeCount', 'Number of staff'], ['adminNotes', 'Notes'],
]);

const EMPTY_DEALER_FORM = {
  legalName: '', contactPhone: '', contactEmail: '', contactAddress: '',
  dealerNumber: '', hstNumber: '', mailingAddress: '', employeeCount: '', adminNotes: '',
};

// Field errors name what to fix; the generic "Validation failed." message is shown only without them.
function serverDetail(error: unknown): string | undefined {
  const parts = Object.entries(fieldErrorsOf(error)).map(([field, text]) => `${DEALER_LABELS[field] ?? field}: ${text}`);
  const message = apiError(error).message?.trim();
  if (!parts.length && message) parts.push(message);
  return parts.length ? parts.join(' ') : undefined;
}

const LOGO_MAX_PX = 160;

const PROVIDER_NAMES: Record<string, string> = { google: 'Google', firebase: 'Firebase' };

function SignInTag({ method }: { method: Member['signInMethod'] }) {
  return method === 'password'
    ? <span className="tag">Password</span>
    : <span className="tag tag-info">{PROVIDER_NAMES[method]} sign-in</span>;
}

// What to do when a new staff account collides with an existing one (409 *_TAKEN, per field).
const FIELD_LABELS: Record<string, string> = {
  username: 'Username', displayName: 'Full name', password: 'Temporary password', email: 'Login email', phone: 'Login phone',
};

const TAKEN_HINTS: Record<string, string> = {
  username: 'Pick another username, e.g. add a number or the dealership name (kevin.ng2, kevin.parkway).',
  email: 'Use a different email, or leave this blank and enter a phone number instead.',
  phone: 'Use a different number, or leave this blank and enter an email instead.',
};

// The three dealership tiers. The platform admin may set any of them, including a replacement owner.
const DEALER_ROLES: Member['dealerRole'][] = ['OWNER', 'MANAGER', 'SALES'];

const ROLE_TAG_CLASS: Record<string, string> = { OWNER: 'tag tag-success', MANAGER: 'tag tag-info', SALES: 'tag' };

function RoleTag({ role }: { role: Member['dealerRole'] }) {
  return <span className={ROLE_TAG_CLASS[role] ?? 'tag'}>{enumLabel(role)}</span>;
}

const hasActiveOwner = (members: Member[]) => members.some((m) => m.active && m.dealerRole === 'OWNER');

/** Platform admin console: dealerships, their staff, pending accounts, ad rules and the platform audit log. */
export default function AdminPage() {
  const [tab, setTab] = useState<'dealers' | 'members' | 'pending' | 'rules' | 'audit'>('dealers');
  const [rows, setRows] = useState<Dealer[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);
  // Ids of the listed dealerships that have no active owner yet.
  const [ownerlessDealers, setOwnerlessDealers] = useState<Set<number>>(new Set());

  const [memberQ, setMemberQ] = useState('');
  const [flatMembers, setFlatMembers] = useState<FlatMember[]>([]);
  const [memberPage, setMemberPage] = useState(0);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState('');
  const [membersForbidden, setMembersForbidden] = useState(false);

  const [drawer, setDrawer] = useState(false);
  const [form, setForm] = useState(EMPTY_DEALER_FORM);
  // Files picked on the create form; they are uploaded once the dealership exists.
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [formError, setFormError] = useState('');
  const [creating, setCreating] = useState(false);
  const [editingDealer, setEditingDealer] = useState<Dealer | null>(null);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const dealerBaseline = useFormBaseline({ ...form, logoDataUrl, pendingFiles: pendingFiles.length });

  const [staffDealer, setStaffDealer] = useState<Dealer | null>(null);
  // One table at a time in the staff drawer: its members or the accounts waiting to be bound.
  const [staffTab, setStaffTab] = useState<'staff' | 'pending'>('staff');
  const [memberDrawer, setMemberDrawer] = useState(false);
  const [drawerMembers, setDrawerMembers] = useState<Member[]>([]);
  // False while the drawer's member list is still loading, or if that load failed: the owner line
  // must not state an outcome we do not know yet.
  const [drawerMembersLoaded, setDrawerMembersLoaded] = useState(false);
  const [drawerError, setDrawerError] = useState('');
  const [member, setMember] = useState({ username: '', displayName: '', password: '', email: '', phone: '' });
  const memberBaseline = useFormBaseline(member);
  const [bindError, setBindError] = useState('');
  // Success line after a create or bind: the member was bound, or a join request was sent (AUTH-28).
  const [bindNotice, setBindNotice] = useState('');
  const [memberErrors, setMemberErrors] = useState<Record<string, string>>({});
  const [memberHints, setMemberHints] = useState<Record<string, string>>({});
  const [binding, setBinding] = useState(false);
  const [statusBusy, setStatusBusy] = useState('');

  const [confirm, setConfirm] = useState(false);
  const [pendingUnbind, setPendingUnbind] = useState<{ dealerId: number; username: string } | null>(null);
  const [unbindError, setUnbindError] = useState('');
  const [resetTarget, setResetTarget] = useState<{ dealerId: number; username: string } | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirm, setResetConfirm] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetNotice, setResetNotice] = useState('');
  const [resetting, setResetting] = useState(false);
  // Delete a dealership (A5) or a member account (A6): both confirm by typing its name.
  const [deleteDealerTarget, setDeleteDealerTarget] = useState<Dealer | null>(null);
  const [deleteAccountTarget, setDeleteAccountTarget] = useState<FlatMember | null>(null);
  const [typedName, setTypedName] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [contactTarget, setContactTarget] = useState<FlatMember | null>(null);
  const [contactForm, setContactForm] = useState({ email: '', phone: '' });
  const [contactErrors, setContactErrors] = useState<Record<string, string>>({});
  const [contactError, setContactError] = useState('');
  const [contactSaving, setContactSaving] = useState(false);
  const [accountNotice, setAccountNotice] = useState('');
  // Bumped to remount the status checkboxes so a cancelled confirm snaps back to the stored state.
  const [statusRevert, setStatusRevert] = useState(0);
  // Bumped to refetch the pending lists after a membership change adds or removes a pending account.
  const [pendingReload, setPendingReload] = useState(0);

  const dealersLoadSeq = useRef(0);
  const membersLoadSeq = useRef(0);
  const drawerMembersLoadSeq = useRef(0);

  // Every member of every dealership, loaded once for the member and actor suggestions; a member
  // list reload drops it so a bind or unbind shows up in the next suggestions.
  const memberPool = useRef<Promise<FlatMember[]> | null>(null);
  const signedInUser = useSessionStore((s) => s.username);

  // The staff drawer tells the admin whether the next account is bound as the owner or filed as a
  // request. Null until the member list is loaded, because neither answer is known before that.
  const drawerHasOwner = drawerMembersLoaded ? hasActiveOwner(drawerMembers) : null;

  // The member list is paged here, so it is sorted in full before the page is cut.
  const memberSort = useSort(flatMembers);
  const pagedMembers = memberSort.sorted.slice(memberPage * 10, memberPage * 10 + 10);

  const loadDealers = useCallback(async () => {
    const seq = ++dealersLoadSeq.current;
    setLoading(true); setError(''); setForbidden(false);
    try {
      const r = await adminApi.dealers({ q, page, size: 10 });
      if (seq !== dealersLoadSeq.current) return;
      setRows(r.data.items || []); setTotal(r.data.totalElements || 0);
    } catch (e) {
      if (seq !== dealersLoadSeq.current) return;
      setRows([]); setTotal(0);
      setForbidden(isForbidden(e));
      if (!isForbidden(e)) setError(describeError(e, 'load dealerships'));
    } finally {
      if (seq === dealersLoadSeq.current) setLoading(false);
    }
  }, [q, page]);

  useEffect(() => { void loadDealers(); }, [loadDealers]);

  const fetchAllDealers = () => collectAllPages<Dealer>((p) => adminApi.dealers({ page: p, size: 10 }));

  // Members are keyed by username, not id, so collectAllPages does not apply here.
  const fetchDealerMembers = async (dealerId: number, filterQ: string) => {
    const items: Member[] = [];
    let p = 0, n = 0;
    do {
      const r = await adminApi.members(dealerId, { q: filterQ, page: p, size: 10 });
      items.push(...(r.data.items || [])); n = r.data.totalElements || 0; p++;
    } while (items.length < n);
    return items;
  };

  const allMembers = () => {
    memberPool.current ??= (async () => {
      const flat: FlatMember[] = [];
      for (const d of await fetchAllDealers()) {
        for (const m of await fetchDealerMembers(d.id, '')) flat.push({ ...m, dealerId: d.id, legalName: d.legalName });
      }
      return flat;
    })().catch((e) => { memberPool.current = null; throw e; });
    return memberPool.current;
  };

  const suggestMembers = async (q: string): Promise<Suggestion[]> => {
    const matches = (await allMembers()).filter((m) => matchesAny(q, m.username, m.displayName, m.email, m.phone));
    return uniqueSuggestions(matches.map((m) => ({
      value: m.username,
      label: m.displayName && m.displayName !== m.username ? `${m.displayName} (${m.username})` : m.username,
      hint: [m.legalName, m.email, m.phone].filter(Boolean).join(' · '),
    }))).slice(0, SUGGEST_LIMIT);
  };

  // A dealership with no active owner still needs its first owner bound here, because nobody inside
  // it can approve a join request. Rechecked for the listed page after every dealership reload.
  useEffect(() => {
    if (!rows.length) { setOwnerlessDealers(new Set()); return; }
    const seq = dealersLoadSeq.current;
    let cancelled = false;
    void (async () => {
      try {
        const staff = await Promise.all(rows.map((d) => fetchDealerMembers(d.id, '')));
        if (cancelled || seq !== dealersLoadSeq.current) return;
        setOwnerlessDealers(new Set(rows.filter((_, i) => !hasActiveOwner(staff[i])).map((d) => d.id)));
      } catch { /* the marker is a hint; the dealership list itself is already on screen */ }
    })();
    return () => { cancelled = true; };
  }, [rows]);

  // The platform admin acts without a membership, so the signed-in username joins the actor list.
  const suggestActors = async (q: string): Promise<Suggestion[]> => {
    const own = signedInUser && matchesAny(q, signedInUser) ? [{ value: signedInUser, label: signedInUser }] : [];
    return uniqueSuggestions([...own, ...await suggestMembers(q)]).slice(0, SUGGEST_LIMIT);
  };

  // The Members tab lists every dealership's staff in one table, paged on the client.
  const loadFlatMembers = async (filterQ = memberQ) => {
    const seq = ++membersLoadSeq.current;
    memberPool.current = null;
    setMembersLoading(true); setMembersError(''); setMembersForbidden(false);
    try {
      const dealers = await fetchAllDealers();
      if (seq !== membersLoadSeq.current) return;
      const flat: FlatMember[] = [];
      for (const d of dealers) {
        const items = await fetchDealerMembers(d.id, filterQ);
        if (seq !== membersLoadSeq.current) return;
        for (const m of items) flat.push({ ...m, dealerId: d.id, legalName: d.legalName });
      }
      setFlatMembers(flat);
      if (memberPage * 10 >= flat.length) setMemberPage(0);
    } catch (e) {
      if (seq !== membersLoadSeq.current) return;
      setFlatMembers([]);
      setMembersForbidden(isForbidden(e));
      if (!isForbidden(e)) setMembersError(describeError(e, 'load members'));
    } finally {
      if (seq === membersLoadSeq.current) setMembersLoading(false);
    }
  };

  const openMembers = async (row: Dealer) => {
    const seq = ++drawerMembersLoadSeq.current;
    setStaffDealer(row); setStaffTab('staff'); setMemberDrawer(true); setBindError(''); setBindNotice('');
    setMemberErrors({}); setDrawerError(''); setDrawerMembers([]); setDrawerMembersLoaded(false);
    const emptyMember = { username: '', displayName: '', password: '', email: '', phone: '' };
    setMember(emptyMember); memberBaseline.reset(emptyMember);
    try {
      const items = await fetchDealerMembers(row.id, '');
      if (seq !== drawerMembersLoadSeq.current) return;
      setDrawerMembers(items); setDrawerMembersLoaded(true);
    } catch (e) {
      if (seq !== drawerMembersLoadSeq.current) return;
      if (isForbidden(e)) setDrawerError('You do not have access to Admin.');
      else setDrawerError(describeError(e, 'load this dealership\'s staff'));
    }
  };

  const refreshDrawerMembers = async () => {
    if (!staffDealer) return;
    const seq = ++drawerMembersLoadSeq.current;
    try {
      const items = await fetchDealerMembers(staffDealer.id, '');
      if (seq !== drawerMembersLoadSeq.current) return;
      setDrawerMembers(items); setDrawerMembersLoaded(true);
      setDrawerError('');
    } catch (e) {
      if (seq !== drawerMembersLoadSeq.current) return;
      setDrawerError(describeError(e, 'load this dealership\'s staff'));
    }
  };

  const refreshMemberships = async (dealerId: number) => {
    if (staffDealer?.id === dealerId) await refreshDrawerMembers();
    await loadDealers();
    if (tab === 'members') await loadFlatMembers();
    setPendingReload((n) => n + 1);
  };

  const openDealer = () => {
    setEditingDealer(null);
    setForm(EMPTY_DEALER_FORM); setPendingFiles([]);
    dealerBaseline.reset({ ...EMPTY_DEALER_FORM, logoDataUrl: null, pendingFiles: 0 });
    setFormError(''); setLogoDataUrl(null); setDrawer(true);
  };

  const openEdit = (row: Dealer) => {
    setEditingDealer(row);
    const values = {
      legalName: row.legalName, contactPhone: row.contactPhone, contactEmail: row.contactEmail, contactAddress: row.contactAddress,
      dealerNumber: row.dealerNumber ?? '', hstNumber: row.hstNumber ?? '', mailingAddress: row.mailingAddress ?? '',
      employeeCount: row.employeeCount == null ? '' : String(row.employeeCount), adminNotes: row.adminNotes ?? '',
    };
    setForm(values); setPendingFiles([]); dealerBaseline.reset({ ...values, logoDataUrl: row.logoDataUrl, pendingFiles: 0 });
    setLogoDataUrl(row.logoDataUrl); setFormError(''); setDrawer(true);
  };

  const pickLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { setFormError('Logo must be an image file'); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, LOGO_MAX_PX / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      setLogoDataUrl(canvas.toDataURL('image/png'));
      URL.revokeObjectURL(url);
    };
    img.onerror = () => { setFormError('Could not read that image'); URL.revokeObjectURL(url); };
    img.src = url;
  };

  const createDealer = async () => {
    setFormError('');
    const required = [...DEALER_FIELDS, ...REGISTRATION_FIELDS.filter(([key]) => !editingDealer || editingDealer[key] != null)];
    const empty = required.filter(([key]) => !form[key].trim()).map(([, label]) => label);
    if (empty.length) {
      setFormError(`Check required fields: ${empty.join(', ')} ${empty.length > 1 ? 'are' : 'is'} empty.`); return;
    }
    const staff = form.employeeCount.trim();
    if (staff && !/^\d{1,4}$/.test(staff)) { setFormError('Number of staff: Enter a number from 0 to 9999.'); return; }
    const body = {
      ...form,
      dealerNumber: form.dealerNumber.trim() || null, hstNumber: form.hstNumber.trim() || null,
      mailingAddress: form.mailingAddress.trim() || null, adminNotes: form.adminNotes.trim() || null,
      employeeCount: staff ? Number(staff) : null,
    };
    if (creating) return; setCreating(true);
    try {
      let attachNotice = '';
      if (editingDealer) {
        await adminApi.patchDealer(editingDealer.id, {
          ...body, version: editingDealer.version, active: editingDealer.active, logoDataUrl,
        });
      } else {
        const created = await adminApi.createDealer(body);
        const failed: string[] = [];
        for (const file of pendingFiles) {
          try { await adminApi.uploadAttachment(created.data.id, file); }
          catch (e) { failed.push(`${file.name} (${errorReason(e)})`); }
        }
        if (failed.length) attachNotice = ` These files were not attached: ${failed.join(', ')}. Click Edit to try again.`;
      }
      setDrawer(false); setEditingDealer(null); setTab('dealers'); setPendingFiles([]);
      setAccountNotice(`${form.legalName.trim()} was ${editingDealer ? 'saved' : 'created'}.${attachNotice}`);
      if (!editingDealer) setPage(0);
      await loadDealers();
    } catch (e) {
      const code = codeOf(e);
      if (code === 'VALIDATION' || statusOf(e) === 400 || code === 'DUP_DEALER_NUMBER')
        setFormError(serverDetail(e) || errorReason(e));
      else if (code === 'VERSION_CONFLICT' || statusOf(e) === 409) {
        setFormError('This dealership was changed by someone else after you opened it. Close this form and click Edit again to load the latest details.');
        await loadDealers();
      } else if (isForbidden(e)) setFormError('You do not have access to Admin.');
      else setFormError(describeError(e, editingDealer ? 'save the dealership' : 'create the dealership'));
    } finally { setCreating(false); }
  };

  const bind = async () => {
    setBindError(''); setBindNotice(''); setMemberErrors({}); setMemberHints({});
    if (!staffDealer) return;
    const missing: Record<string, string> = {};
    if (!member.username.trim()) missing.username = 'Enter a username.';
    if (!member.displayName.trim()) missing.displayName = 'Enter the full name.';
    if (!member.password) missing.password = 'Enter a temporary password.';
    if (!member.email.trim() && !member.phone.trim()) {
      missing.email = 'Enter an email address or a phone number.';
      missing.phone = 'Enter an email address or a phone number.';
    }
    if (Object.keys(missing).length) {
      setMemberErrors(missing);
      setBindError(`Fill in: ${Object.keys(missing).map((f) => FIELD_LABELS[f]).join(', ')}.`);
      return;
    }
    if (binding) return; setBinding(true);
    try {
      const r = await adminApi.bind(staffDealer.id, {
        ...member,
        username: member.username.trim(),
        displayName: member.displayName.trim(),
        email: member.email.trim() || undefined,
        phone: member.phone.trim() || undefined,
      });
      setBindNotice(isJoinRequestSent(r.data) ? r.data.message : `${r.data.username} is bound as the dealership's owner.`);
      const emptyMember = { username: '', displayName: '', password: '', email: '', phone: '' };
      setMember(emptyMember); memberBaseline.reset(emptyMember);
      await refreshMemberships(staffDealer.id);
    } catch (e) {
      const code = codeOf(e);
      const fields = fieldErrorsOf(e);
      setMemberErrors(fields);
      if (code === 'DUP_MEMBER') {
        // The server names the dealership that already owns this login (AUTH-03).
        setBindError(apiError(e).message || 'Staff already bound');
      } else if (Object.keys(fields).length) {
        if (statusOf(e) === 409) {
          setMemberHints(Object.fromEntries(Object.keys(fields).filter((f) => TAKEN_HINTS[f]).map((f) => [f, TAKEN_HINTS[f]])));
        }
        // The drawer is usually scrolled to the button, so name the fields here as well.
        setBindError(`Fix: ${Object.keys(fields).map((f) => FIELD_LABELS[f] ?? f).join(', ')} — see the messages under each field.`);
      }
      else if (isForbidden(e)) setBindError('You do not have access to Admin.');
      else setBindError(describeError(e, 'create the staff account'));
    } finally { setBinding(false); }
  };

  const setStatus = async (dealerId: number, username: string, active: boolean) => {
    if (!active) { setPendingUnbind({ dealerId, username }); setUnbindError(''); setConfirm(true); return; }
    setStatusBusy(`${dealerId}:${username}`); setBindNotice('');
    try {
      const r = await adminApi.bind(dealerId, { username });
      if (isJoinRequestSent(r.data)) setBindNotice(r.data.message);
      await refreshMemberships(dealerId);
    } catch (e) {
      setStatusRevert((n) => n + 1);
      if (codeOf(e) === 'DUP_MEMBER') alert(apiError(e).message || 'This login is already active at another dealership. Unbind it there first.');
      else if (isForbidden(e)) alert('You do not have access to Admin.');
      else alert(describeError(e, `reactivate ${username}`));
    } finally { setStatusBusy(''); }
  };

  const unbind = async () => {
    if (!pendingUnbind) return;
    const { dealerId, username } = pendingUnbind;
    try {
      await adminApi.unbind(dealerId, username);
      setConfirm(false); setPendingUnbind(null);
      await refreshMemberships(dealerId);
    } catch (e) {
      if (codeOf(e) === 'NOT_FOUND') setUnbindError(`Member not found: ${username} is no longer on this dealership's staff. Refresh the list.`);
      else if (isForbidden(e)) setUnbindError('You do not have access to Admin.');
      else setUnbindError(describeError(e, `unbind ${username}`));
    }
  };

  const openReset = (dealerId: number, username: string) => {
    setResetTarget({ dealerId, username }); setResetPassword(''); setResetConfirm(''); setResetError(''); setResetNotice('');
  };

  const submitReset = async () => {
    if (!resetTarget || resetting) return;
    const { dealerId, username } = resetTarget;
    if (resetPassword.length < 8 || resetPassword.length > 72) {
      setResetError('Use 8-72 characters for the new password.'); return;
    }
    if (resetPassword !== resetConfirm) {
      setResetError('The two passwords do not match. Type the same password in both fields.'); return;
    }
    setResetting(true); setResetError('');
    try {
      await adminApi.resetPassword(dealerId, username, resetPassword);
      setResetTarget(null); setResetPassword(''); setResetConfirm('');
      setResetNotice(`Password for ${username} was reset. Give the new password to them directly; it is not emailed.`);
    } catch (e) {
      if (codeOf(e) === 'NOT_FOUND') setResetError(`${username} is no longer active staff at this dealership. Refresh the list.`);
      else setResetError(describeError(e, `reset the password for ${username}`));
    } finally { setResetting(false); }
  };

  // Google and Firebase accounts sign in with a password held by that provider, so there is
  // nothing for the admin to reset here.
  const passwordAction = (dealerId: number, m: Member) => {
    if (!m.active) return null;
    if (m.signInMethod === 'password')
      return <button className="btn-link" onClick={() => openReset(dealerId, m.username)}>Reset password</button>;
    const provider = PROVIDER_NAMES[m.signInMethod];
    return (
      <span className="muted" title={`${m.username} signs in with ${provider}. Ask them to use ${provider}'s password recovery.`}>
        Password managed by {provider}
      </span>
    );
  };

  // The platform admin sets any of the three tiers in any dealership, owner included (AUTH-26).
  const roleAction = (dealerId: number, m: Member) => {
    if (!m.active) return null;
    return (
      <select className="select" aria-label={`Dealership role for ${m.username}`}
        value={m.dealerRole} disabled={statusBusy === `${dealerId}:${m.username}`}
        onChange={(e) => void changeRole(dealerId, m.username, e.target.value as Member['dealerRole'])}>
        {DEALER_ROLES.map((role) => <option key={role} value={role}>{enumLabel(role)}</option>)}
      </select>
    );
  };

  const changeRole = async (dealerId: number, username: string, dealerRole: Member['dealerRole']) => {
    setStatusBusy(`${dealerId}:${username}`);
    try {
      await adminApi.setRole(dealerId, username, dealerRole);
      await refreshMemberships(dealerId);
    } catch (e) {
      alert(describeError(e, `change the role of ${username}`));
    } finally { setStatusBusy(''); }
  };

  const openDeleteDealer = (row: Dealer) => {
    setDeleteDealerTarget(row); setTypedName(''); setDeleteError('');
  };

  const deleteDealer = async () => {
    if (!deleteDealerTarget || deleting || typedName.trim() !== deleteDealerTarget.legalName) return;
    const { id, legalName } = deleteDealerTarget;
    setDeleting(true); setDeleteError('');
    try {
      await adminApi.deleteDealer(id);
      setDeleteDealerTarget(null);
      if (staffDealer?.id === id) setMemberDrawer(false);
      setAccountNotice(`${legalName} was deleted. Its members were unbound and can be bound to another dealership.`);
      await loadDealers();
      setPendingReload((n) => n + 1);
    } catch (e) {
      if (codeOf(e) === 'NOT_FOUND') setDeleteError(`${legalName} no longer exists. Close this dialog and refresh the list.`);
      else if (isForbidden(e)) setDeleteError('You do not have access to Admin.');
      else setDeleteError(describeError(e, `delete ${legalName}`));
    } finally { setDeleting(false); }
  };

  const openDeleteAccount = (m: FlatMember) => {
    setDeleteAccountTarget(m); setTypedName(''); setDeleteError('');
  };

  const deleteAccount = async () => {
    if (!deleteAccountTarget || deleting || typedName.trim() !== deleteAccountTarget.username) return;
    const { dealerId, username } = deleteAccountTarget;
    setDeleting(true); setDeleteError('');
    try {
      await adminApi.deleteMemberAccount(dealerId, username);
      setDeleteAccountTarget(null);
      setAccountNotice(`The account ${username} was deleted.`);
      await refreshMemberships(dealerId);
    } catch (e) {
      if (codeOf(e) === 'NOT_FOUND') setDeleteError(`${username} no longer exists. Close this dialog and refresh the list.`);
      else if (isForbidden(e)) setDeleteError(apiError(e).message || 'You do not have access to Admin.');
      else setDeleteError(describeError(e, `delete ${username}`));
    } finally { setDeleting(false); }
  };

  const openContact = (m: FlatMember) => {
    setContactTarget(m); setContactForm({ email: m.email ?? '', phone: m.phone ?? '' });
    setContactErrors({}); setContactError('');
  };

  const saveContact = async () => {
    if (!contactTarget || contactSaving) return;
    const email = contactForm.email.trim(), phone = contactForm.phone.trim();
    if (!email && !phone) {
      const msg = 'Enter an email address or a phone number.';
      setContactErrors({ email: msg, phone: msg }); setContactError(msg); return;
    }
    const { dealerId, username } = contactTarget;
    setContactSaving(true); setContactErrors({}); setContactError('');
    try {
      await adminApi.updateMemberContact(dealerId, username, { email: email || null, phone: phone || null });
      setContactTarget(null);
      setAccountNotice(`Contact details for ${username} were saved.`);
      await refreshMemberships(dealerId);
    } catch (e) {
      const fields = fieldErrorsOf(e);
      setContactErrors(fields);
      if (Object.keys(fields).length) setContactError(`Fix: ${Object.keys(fields).map((f) => FIELD_LABELS[f] ?? f).join(', ')}.`);
      else if (codeOf(e) === 'NOT_FOUND') setContactError(`${username} no longer exists. Close this dialog and refresh the list.`);
      else if (isForbidden(e)) setContactError('You do not have access to Admin.');
      else setContactError(describeError(e, `save the contact details for ${username}`));
    } finally { setContactSaving(false); }
  };

  return (
    <AppLayout>
      <div className="page">
        <div className="page-header">
          <div><h1>Admin</h1><span className="muted">Dealerships and members</span></div>
          <button className="btn btn-primary" onClick={openDealer}>New dealership</button>
        </div>
        <div className="tab-bar">
          <button className={`tab-btn ${tab === 'dealers' ? 'active' : ''}`} onClick={() => setTab('dealers')}>Dealerships</button>
          <button className={`tab-btn ${tab === 'members' ? 'active' : ''}`} onClick={() => { setTab('members'); loadFlatMembers(); }}>Members</button>
          <button className={`tab-btn ${tab === 'pending' ? 'active' : ''}`} onClick={() => setTab('pending')}>Pending accounts</button>
          <button className={`tab-btn ${tab === 'rules' ? 'active' : ''}`} onClick={() => setTab('rules')}>Ad rules</button>
          <button className={`tab-btn ${tab === 'audit' ? 'active' : ''}`} onClick={() => setTab('audit')}>Audit log</button>
        </div>

        {tab === 'dealers' && (
          <>
            <div className="filters">
              <SearchSuggest value={q} placeholder="Dealership name or phone" ariaLabel="Dealership name or phone"
                onChange={(v) => setQ(v)}
                suggest={async (text) => {
                  const r = await adminApi.dealers({ q: text, size: SUGGEST_LIMIT });
                  return (r.data.items || []).map((d) => ({ value: d.legalName, label: d.legalName, hint: d.contactPhone }));
                }}
                onPick={(s) => { setQ(s.value); setPage(0); }}
                onEnter={() => { setPage(0); loadDealers(); }} />
              <button className="btn" onClick={() => { setPage(0); loadDealers(); }}>Search</button>
              <button className="btn" onClick={() => { setQ(''); setPage(0); }}>Reset</button>
            </div>
            {accountNotice && <p className="success-text">{accountNotice}</p>}
            <PageState loading={loading} error={error} forbidden={forbidden}
              empty={!loading && !error && !forbidden && !rows.length}
              emptyText="No dealerships yet." loadingText="Loading dealerships…"
              forbiddenText="You do not have access to Admin.">
              <DataTable rows={rows} total={total} page={page} onPage={setPage}
                columns={[
                  { label: 'Name', render: (r) => (
                    <>{r.logoDataUrl && <img src={r.logoDataUrl} alt="" className="dealer-logo-sm" />}{r.legalName}</>
                  )},
                  { label: 'Dealer no.', render: (r) => r.dealerNumber ?? '—' },
                  { label: 'Contact', render: (r) => `${r.contactPhone} / ${r.contactEmail}` },
                  { label: 'Logins', render: (r) => String(r.staffCount ?? 0) },
                  { label: 'Owner', render: (r) => (ownerlessDealers.has(r.id)
                    ? <span className="tag" title="Bind the first owner from the Staff drawer; nobody inside the dealership can approve a join request yet.">No owner</span>
                    : <span className="tag tag-success">Owner set</span>) },
                ]}
                actions={(r) => (
                  <>
                    <button className="btn-link" onClick={() => openEdit(r)}>Edit</button>
                    <button className="btn-link" onClick={() => openMembers(r)}>Staff</button>
                    <button className="btn-link danger" onClick={() => openDeleteDealer(r)}>Delete</button>
                  </>
                )}
              />
            </PageState>
          </>
        )}

        {tab === 'members' && (
          <>
            <div className="filters">
              <SearchSuggest value={memberQ} placeholder="Username, name, email or phone" ariaLabel="Search members"
                onChange={(v) => setMemberQ(v)}
                suggest={suggestMembers}
                onPick={(s) => { setMemberQ(s.value); setMemberPage(0); loadFlatMembers(s.value); }}
                onEnter={() => { setMemberPage(0); loadFlatMembers(); }} />
              <button className="btn" onClick={() => { setMemberPage(0); loadFlatMembers(); }}>Search</button>
              <button className="btn" onClick={() => { setMemberQ(''); setMemberPage(0); loadFlatMembers(''); }}>Reset</button>
            </div>
            {resetNotice && !memberDrawer && <p className="success-text">{resetNotice}</p>}
            {bindNotice && !memberDrawer && <p className="success-text">{bindNotice}</p>}
            {accountNotice && <p className="success-text">{accountNotice}</p>}
            <PageState loading={membersLoading} error={membersError} forbidden={membersForbidden}
              empty={!membersLoading && !membersError && !membersForbidden && !flatMembers.length}
              emptyText="No members yet." loadingText="Loading members…"
              forbiddenText="You do not have access to Admin.">
              <DataTable rows={pagedMembers} total={flatMembers.length} page={memberPage} onPage={setMemberPage}
                sort={memberSort.sort} onSort={(key) => { memberSort.toggle(key); setMemberPage(0); }}
                columns={[
                  { label: 'Username', render: (r) => r.username },
                  { key: 'legalName', label: 'Dealership', sortable: true },
                  { key: 'dealerRole', label: 'Role', sortable: true, render: (r) => <RoleTag role={r.dealerRole} /> },
                  { label: 'Contact', render: (r) => memberContact(r) },
                  { key: 'signInMethod', label: 'Sign-in', sortable: true, render: (r) => <SignInTag method={r.signInMethod} /> },
                  { key: 'active', label: 'Status', sortable: true, render: (r) => (
                    <label className="checkbox-label">
                      <input type="checkbox" key={`${r.dealerId}:${r.username}:${statusRevert}`}
                        checked={r.active}
                        disabled={statusBusy === `${r.dealerId}:${r.username}`}
                        onChange={(e) => setStatus(r.dealerId, r.username, e.target.checked)} />
                      {r.active ? 'Active' : 'Inactive'}
                    </label>
                  )},
                  { label: 'Password', render: (r) => passwordAction(r.dealerId, r) },
                  { label: 'Change role', render: (r) => roleAction(r.dealerId, r) },
                  { label: 'Account', render: (r) => (
                    <>
                      <button className="btn-link" onClick={() => openContact(r)}>Edit contact</button>
                      <button className="btn-link danger" onClick={() => openDeleteAccount(r)}>Delete account</button>
                    </>
                  )},
                ]}
              />
            </PageState>
          </>
        )}
        {tab === 'pending' && (
          <PendingAccounts refresh={pendingReload} onBound={() => { void loadFlatMembers(); void loadDealers(); }} />
        )}
        {tab === 'rules' && <ComplianceRulesPanel />}
        {tab === 'audit' && <AuditLogPanel load={auditApi.platformLog} showDealer suggestActors={suggestActors} />}
      </div>

      <FormDrawer title={editingDealer ? 'Edit dealership' : 'New dealership'} open={drawer} dirty={dealerBaseline.dirty} onClose={() => setDrawer(false)}>
        {formError && <p className="danger-text">{formError}</p>}
        <div className="form-item"><label className="form-label form-required">Legal name</label>
          <input className="input" value={form.legalName} onChange={(e) => setForm((f) => ({ ...f, legalName: e.target.value }))} />
        </div>
        <div className="form-item"><label className="form-label form-required">Contact phone</label>
          <input className="input" value={form.contactPhone} onChange={(e) => setForm((f) => ({ ...f, contactPhone: e.target.value }))} />
        </div>
        <div className="form-item"><label className="form-label form-required">Contact email</label>
          <input className="input" value={form.contactEmail} onChange={(e) => setForm((f) => ({ ...f, contactEmail: e.target.value }))} />
        </div>
        <div className="form-item"><label className="form-label form-required">Contact address</label>
          <input className="input" value={form.contactAddress} onChange={(e) => setForm((f) => ({ ...f, contactAddress: e.target.value }))} />
        </div>
        {REGISTRATION_FIELDS.map(([key, label]) => (
          <div className="form-item" key={key}>
            <label className={`form-label${!editingDealer || editingDealer[key] != null ? ' form-required' : ''}`} htmlFor={`dealer-${key}`}>{label}</label>
            <input id={`dealer-${key}`} className="input" value={form[key]}
              placeholder={key === 'hstNumber' ? '123456789 RT 0001' : undefined}
              onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
            {key === 'mailingAddress' && (
              <button className="btn-link" type="button" onClick={() => setForm((f) => ({ ...f, mailingAddress: f.contactAddress }))}>
                Same as contact address
              </button>
            )}
          </div>
        ))}
        <div className="form-item"><label className="form-label" htmlFor="dealer-employeeCount">Number of staff</label>
          <input id="dealer-employeeCount" className="input" inputMode="numeric" value={form.employeeCount}
            onChange={(e) => setForm((f) => ({ ...f, employeeCount: e.target.value }))} />
        </div>
        <div className="form-item"><label className="form-label" htmlFor="dealer-adminNotes">Notes</label>
          <textarea id="dealer-adminNotes" className="input" maxLength={2000} value={form.adminNotes}
            onChange={(e) => setForm((f) => ({ ...f, adminNotes: e.target.value }))} />
          <p className="muted">Only platform admins see the dealer number, HST number, mailing address, staff number, notes and attachments.</p>
        </div>
        <DealerAttachmentsField dealerId={editingDealer?.id ?? null} pending={pendingFiles} onPending={setPendingFiles} />
        {editingDealer && (
          <div className="form-item"><label className="form-label">Logo</label>
            <div className="logo-field">
              {logoDataUrl && <img src={logoDataUrl} alt="Dealership logo" className="dealer-logo" />}
              <label className="btn btn-sm upload-btn">
                {logoDataUrl ? 'Replace logo' : 'Upload logo'}
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={pickLogo} />
              </label>
              {logoDataUrl && <button className="btn-link danger" onClick={() => setLogoDataUrl(null)}>Remove</button>}
            </div>
          </div>
        )}
        <button className="btn btn-primary" disabled={creating} onClick={createDealer}>
          {creating ? 'Saving…' : editingDealer ? 'Save' : 'Create'}
        </button>
      </FormDrawer>

      <FormDrawer modal title={staffDealer ? `Staff · ${staffDealer.legalName}` : 'Staff'}
        open={memberDrawer} dirty={memberBaseline.dirty} onClose={() => setMemberDrawer(false)}>
        {drawerError && <p className="danger-text">{drawerError}</p>}
        <div className="muted" style={{ marginBottom: 8 }}>
          Create a new staff account — a temporary password is required. An account that registered itself is added
          from the Pending accounts tab below, without one. While the dealership has no owner, the account is bound as
          its owner; otherwise a join request is sent for the dealership owner to approve in Team &gt; Join Requests.
        </div>
        {drawerHasOwner !== null && (
          <p className={drawerHasOwner ? 'muted' : 'danger-text'}>
            {drawerHasOwner
              ? 'This dealership has an owner, so the next account you add here is filed as a join request.'
              : 'This dealership has no owner yet. The next account you add here is bound directly as its owner.'}
          </p>
        )}
        <div className="form-item"><label className="form-label form-required">Username</label>
          <input className="input" value={member.username}
            onChange={(e) => setMember((m) => ({ ...m, username: e.target.value }))} />
          {memberErrors.username && <div className="form-error">{memberErrors.username}</div>}
          {memberHints.username && <div className="muted form-hint">{memberHints.username}</div>}
        </div>
        <div className="form-item"><label className="form-label form-required">Full name</label>
          <input className="input" value={member.displayName}
            onChange={(e) => setMember((m) => ({ ...m, displayName: e.target.value }))} />
          {memberErrors.displayName && <div className="form-error">{memberErrors.displayName}</div>}
        </div>
        <div className="form-item"><label className="form-label form-required">Temporary password</label>
          <input className="input" type="password" value={member.password}
            onChange={(e) => setMember((m) => ({ ...m, password: e.target.value }))} />
          {memberErrors.password && <div className="form-error">{memberErrors.password}</div>}
        </div>
        <div className="form-item"><label className="form-label">Login email</label>
          <input className="input" type="email" value={member.email}
            onChange={(e) => setMember((m) => ({ ...m, email: e.target.value }))} />
          {memberErrors.email && <div className="form-error">{memberErrors.email}</div>}
          <div className="muted form-hint">{memberHints.email
            ?? 'Used to sign in. Each email address can belong to only one account.'}</div>
        </div>
        <div className="form-item"><label className="form-label">Login phone (email, phone, or both)</label>
          <input className="input" type="tel" value={member.phone}
            onChange={(e) => setMember((m) => ({ ...m, phone: e.target.value }))} />
          {memberErrors.phone && <div className="form-error">{memberErrors.phone}</div>}
          <div className="muted form-hint">{memberHints.phone
            ?? 'Include the country code, e.g. +1 416 555 0123. Each number can belong to only one account.'}</div>
        </div>
        {/* Shown next to the button: the drawer is usually scrolled down when the error arrives. */}
        {bindError && <p className="danger-text">{bindError}</p>}
        {bindNotice && <p className="success-text">{bindNotice}</p>}
        <button className="btn btn-primary" disabled={binding} onClick={bind}>
          {binding ? 'Binding…' : 'Create and bind'}
        </button>
        <div className="tab-bar" style={{ marginTop: 20 }}>
          <button className={`tab-btn ${staffTab === 'staff' ? 'active' : ''}`} onClick={() => setStaffTab('staff')}>Staff</button>
          <button className={`tab-btn ${staffTab === 'pending' ? 'active' : ''}`} onClick={() => setStaffTab('pending')}>Pending accounts</button>
        </div>
        {staffTab === 'staff' && <div>
          {resetNotice && <p className="success-text">{resetNotice}</p>}
          {/* One line per member in the wide modal; the wrapper scrolls sideways on small screens. */}
          <div className="table-wrap">
          <table className="table staff-table">
            <thead><tr><th>Username</th><th>Name</th><th>Contact</th><th>Role</th><th>Sign-in</th><th>Status</th><th>Password</th><th>Change role</th><th>Membership</th></tr></thead>
            <tbody>
              {drawerMembers.map((m) => (
                <tr key={m.username}>
                  <td className="staff-username">{m.username}</td>
                  <td>{m.displayName}</td>
                  <td className="muted">{memberContact(m)}</td>
                  <td><RoleTag role={m.dealerRole} /></td>
                  <td><SignInTag method={m.signInMethod} /></td>
                  <td><span className={`tag ${m.active ? 'tag-success' : ''}`}>{m.active ? 'Active' : 'Inactive'}</span></td>
                  {/* Each action has its own cell so the same action lines up on every row. */}
                  <td className="staff-action">{staffDealer && passwordAction(staffDealer.id, m)}</td>
                  <td className="staff-action">{staffDealer && roleAction(staffDealer.id, m)}</td>
                  <td className="staff-action">
                    {staffDealer && m.active && (
                      <button className="btn-link danger" onClick={() => setStatus(staffDealer.id, m.username, false)}>Unbind</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>}
        {staffTab === 'pending' && staffDealer && (
          <PendingAccounts refresh={pendingReload} dealerId={staffDealer.id}
            onBound={() => { void refreshDrawerMembers(); void loadDealers(); }} />
        )}
      </FormDrawer>

      <ConfirmDialog open={confirm} title="Unbind staff" confirmLabel="Unbind"
        message={unbindError || 'Unbind this staff member from the dealership? They lose access to its data right away. The account and its audit history are kept, and you can bind it again later.'}
        onCancel={() => { setConfirm(false); setPendingUnbind(null); setStatusRevert((n) => n + 1); }}
        onConfirm={unbind}
      />

      <ConfirmDialog open={resetTarget != null} title={`Reset password for ${resetTarget?.username ?? ''}`}
        confirmLabel={resetting ? 'Saving…' : 'Set password'}
        onCancel={() => { if (!resetting) setResetTarget(null); }}
        onConfirm={submitReset}>
        <label className="form-label" htmlFor="reset-password">New password</label>
        {/* Plain text with autofill off: the admin must see exactly what they typed, and the
            browser must not drop the admin's own saved password into this field. */}
        <input id="reset-password" className="input" type="text" autoComplete="off" autoFocus
          data-lpignore="true" spellCheck={false}
          value={resetPassword} onChange={(e) => setResetPassword(e.target.value)} />
        <label className="form-label" htmlFor="reset-password-confirm" style={{ marginTop: 12 }}>Type it again</label>
        <input id="reset-password-confirm" className="input" type="text" autoComplete="off"
          data-lpignore="true" spellCheck={false}
          value={resetConfirm} onChange={(e) => setResetConfirm(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void submitReset(); }} />
        <p className="muted form-hint">
          8-72 characters. Their old password stops working right away. Give the new one to them directly; DealerOps does not email it.
        </p>
        {resetError && <p className="danger-text">{resetError}</p>}
      </ConfirmDialog>

      <ConfirmDialog open={deleteDealerTarget != null} title={`Delete dealership ${deleteDealerTarget?.legalName ?? ''}`}
        confirmLabel={deleting ? 'Deleting…' : 'Delete dealership'}
        confirmDisabled={deleting || typedName.trim() !== deleteDealerTarget?.legalName}
        onCancel={() => { if (!deleting) setDeleteDealerTarget(null); }}
        onConfirm={deleteDealer}>
        <p>
          The dealership leaves the admin list, the public shop and sign-in. Every member is unbound and
          pending join requests to it are cancelled. Vehicles, sales and the audit history are kept.
        </p>
        <label className="form-label" htmlFor="delete-dealer-name">Type the dealership name to confirm</label>
        <input id="delete-dealer-name" className="input" autoComplete="off" autoFocus spellCheck={false}
          placeholder={deleteDealerTarget?.legalName}
          value={typedName} onChange={(e) => setTypedName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void deleteDealer(); }} />
        {deleteError && <p className="danger-text">{deleteError}</p>}
      </ConfirmDialog>

      <ConfirmDialog open={deleteAccountTarget != null} title={`Delete account ${deleteAccountTarget?.username ?? ''}`}
        confirmLabel={deleting ? 'Deleting…' : 'Delete account'}
        confirmDisabled={deleting || typedName.trim() !== deleteAccountTarget?.username}
        onCancel={() => { if (!deleting) setDeleteAccountTarget(null); }}
        onConfirm={deleteAccount}>
        <p>
          The account is unbound and can no longer sign in. Its email and phone are released for a new account.
          The username and audit history are kept.
        </p>
        <label className="form-label" htmlFor="delete-account-username">Type the username to confirm</label>
        <input id="delete-account-username" className="input" autoComplete="off" autoFocus spellCheck={false}
          placeholder={deleteAccountTarget?.username}
          value={typedName} onChange={(e) => setTypedName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void deleteAccount(); }} />
        {deleteError && <p className="danger-text">{deleteError}</p>}
      </ConfirmDialog>

      <ConfirmDialog open={contactTarget != null} title={`Edit contact for ${contactTarget?.username ?? ''}`}
        confirmLabel={contactSaving ? 'Saving…' : 'Save'}
        confirmDisabled={contactSaving}
        onCancel={() => { if (!contactSaving) setContactTarget(null); }}
        onConfirm={saveContact}>
        <label className="form-label" htmlFor="contact-email">Login email</label>
        <input id="contact-email" className="input" type="email" autoComplete="off"
          value={contactForm.email} onChange={(e) => setContactForm((f) => ({ ...f, email: e.target.value }))} />
        {contactErrors.email && <div className="form-error">{contactErrors.email}</div>}
        <label className="form-label" htmlFor="contact-phone" style={{ marginTop: 12 }}>Login phone</label>
        <input id="contact-phone" className="input" type="tel" autoComplete="off"
          value={contactForm.phone} onChange={(e) => setContactForm((f) => ({ ...f, phone: e.target.value }))} />
        {contactErrors.phone && <div className="form-error">{contactErrors.phone}</div>}
        <p className="muted form-hint">
          Email, phone, or both. Include the country code, e.g. +1 416 555 0123. Each email and number can belong to only one account.
        </p>
        {contactError && <p className="danger-text">{contactError}</p>}
      </ConfirmDialog>
    </AppLayout>
  );
}
