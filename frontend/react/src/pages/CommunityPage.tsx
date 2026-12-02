import { useEffect, useRef, useState, type FormEvent } from 'react';
import AppLayout from '../layouts/AppLayout';
import PageState from '../components/PageState';
import ConfirmDialog from '../components/ConfirmDialog';
import { communityApi, type CommunityChannel, type CommunityMessage } from '../api/community';
import { fieldErrorsOf, messageOf } from '../api/http';
import { dateTimeLocal, enumLabel } from '../format';
import { useSessionStore } from '../store/session';

const POLL_MS = 10_000;

// Adds messages that are not on screen yet, keeping the list ascending by id.
function appendNew(current: CommunityMessage[], incoming: CommunityMessage[]) {
  const known = new Set(current.map(m => m.id));
  const added = incoming.filter(m => !known.has(m.id));
  return added.length ? [...current, ...added].sort((a, b) => a.id - b.id) : current;
}

/**
 * Community shared by every dealership (COMM-01–COMM-10): channels on the left, the selected
 * channel's messages on the right. Dealer users post; the platform admin moderates and adds channels.
 * New messages arrive by polling every 10 seconds.
 */
export default function CommunityPage() {
  const isAdmin = useSessionStore(s => s.role) === 'Platform.Admin';

  const [channels, setChannels] = useState<CommunityChannel[]>([]);
  const [channelsLoading, setChannelsLoading] = useState(true);
  const [channelsError, setChannelsError] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // '' shows every topic of the selected channel (COMM-10).
  const [topicFilter, setTopicFilter] = useState('');

  const [messages, setMessages] = useState<CommunityMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState('');
  const lastIdRef = useRef<number | undefined>(undefined);
  lastIdRef.current = messages.length ? messages[messages.length - 1].id : undefined;
  const listRef = useRef<HTMLDivElement>(null);

  const [draft, setDraft] = useState('');
  const [draftTopic, setDraftTopic] = useState('');
  const [sending, setSending] = useState(false);
  const [sendErrors, setSendErrors] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState('');
  const [pendingDelete, setPendingDelete] = useState<CommunityMessage | null>(null);

  const [channelName, setChannelName] = useState('');
  const [channelDescription, setChannelDescription] = useState('');
  const [channelErrors, setChannelErrors] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);
  const [channelNotice, setChannelNotice] = useState('');

  useEffect(() => {
    let active = true;
    communityApi.channels()
      .then((list) => {
        if (!active) return;
        setChannels(list);
        // Select the first channel only when the user has not already picked one.
        setSelectedId(current => current ?? list[0]?.id ?? null);
      })
      .catch(err => { if (active) setChannelsError(messageOf(err, 'Could not load channels.')); })
      .finally(() => { if (active) setChannelsLoading(false); });
    return () => { active = false; };
  }, []);

  // Load the selected channel and topic, then poll for newer messages. A response that arrives
  // after the channel or topic changed or the page closed is ignored.
  useEffect(() => {
    if (selectedId == null) return;
    let active = true;
    setMessages([]);
    setMessagesError('');
    setMessagesLoading(true);
    communityApi.messages(selectedId, undefined, topicFilter)
      .then((list) => { if (active) setMessages(list); })
      .catch((err) => { if (active) setMessagesError(messageOf(err, 'Could not load messages.')); })
      .finally(() => { if (active) setMessagesLoading(false); });
    const timer = window.setInterval(() => {
      communityApi.messages(selectedId, lastIdRef.current, topicFilter)
        .then((list) => { if (active) setMessages(current => appendNew(current, list)); })
        .catch(() => { /* The failure is logged by the http client; the next poll tries again. */ });
    }, POLL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [selectedId, topicFilter]);

  // Keep the newest message in view.
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length]);

  function selectChannel(id: number) {
    setSelectedId(id);
    setTopicFilter('');
    setDraft('');
    setDraftTopic('');
    setSendErrors({});
    setActionError('');
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    if (selectedId == null) return;
    setSending(true);
    setSendErrors({});
    setActionError('');
    try {
      const posted = await communityApi.post(selectedId, draft, draftTopic || null);
      // A message under another topic than the filter stays out of the filtered list.
      if (!topicFilter || posted.topic === topicFilter) setMessages(current => appendNew(current, [posted]));
      setDraft('');
    } catch (err) {
      const fields = fieldErrorsOf(err);
      if (Object.keys(fields).length) setSendErrors(fields);
      else setActionError(messageOf(err, 'Could not send the message.'));
    } finally {
      setSending(false);
    }
  }

  async function confirmDelete() {
    const target = pendingDelete;
    setPendingDelete(null);
    if (!target) return;
    setActionError('');
    try {
      await communityApi.remove(target.id);
      setMessages(current => current.filter(m => m.id !== target.id));
    } catch (err) {
      setActionError(messageOf(err, 'Could not delete the message.'));
    }
  }

  async function createChannel(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setChannelErrors({});
    setChannelNotice('');
    try {
      const created = await communityApi.createChannel({
        name: channelName,
        description: channelDescription.trim() || null,
      });
      setChannels(current => [...current, created]);
      setChannelName('');
      setChannelDescription('');
      setChannelNotice(`Channel ${created.name} created.`);
    } catch (err) {
      const fields = fieldErrorsOf(err);
      setChannelErrors(Object.keys(fields).length ? fields : { form: messageOf(err, 'Could not create the channel.') });
    } finally {
      setCreating(false);
    }
  }

  const selected = channels.find(c => c.id === selectedId);
  const topics = selected?.topics ?? [];

  function changeTopicFilter(value: string) {
    setTopicFilter(value);
    // A new post defaults to the topic being read.
    if (value) setDraftTopic(value);
  }

  return (
    <AppLayout>
      <section className="page">
        <header className="page-header">
          <div>
            <h1>Community</h1>
            <p className="muted">
              <strong>Community rules:</strong> Share know-how, not customers. Do not post customer personal
              information, and do not discuss prices or terms with other dealerships.
            </p>
          </div>
        </header>

        <PageState loading={channelsLoading} error={channelsError} empty={!channels.length} emptyText="No channels yet.">
          <div className="community-layout">
            <aside className="community-side">
              <nav className="card community-channels" aria-label="Channels">
                {channels.map(c => (
                  <button key={c.id} type="button" aria-pressed={c.id === selectedId}
                    className={`community-channel ${c.id === selectedId ? 'active' : ''}`}
                    onClick={() => selectChannel(c.id)}>
                    {c.name}
                  </button>
                ))}
              </nav>

              {isAdmin && (
                <form className="card" onSubmit={createChannel}>
                  <h2>New channel</h2>
                  <div className="form-item">
                    <input className="input" aria-label="Channel name" placeholder="Channel name" maxLength={60}
                      value={channelName} onChange={e => setChannelName(e.target.value)} />
                    {channelErrors.name && <div className="form-error">{channelErrors.name}</div>}
                  </div>
                  <div className="form-item">
                    <input className="input" aria-label="Channel description" placeholder="Description (optional)"
                      maxLength={200} value={channelDescription} onChange={e => setChannelDescription(e.target.value)} />
                    {channelErrors.description && <div className="form-error">{channelErrors.description}</div>}
                  </div>
                  {channelErrors.form && <div className="alert alert-error">{channelErrors.form}</div>}
                  {channelNotice && <p className="success-text" role="status">{channelNotice}</p>}
                  <button type="submit" className="btn btn-primary" disabled={creating}>
                    {creating ? 'Creating…' : 'Create channel'}
                  </button>
                </form>
              )}
            </aside>

            <div className="card community-thread">
              {selected && (
                <div className="community-thread-head">
                  <h2>{selected.name}</h2>
                  {selected.description && <p className="muted">{selected.description}</p>}
                  {topics.length > 0 && (
                    <select className="select" aria-label="Topic filter" value={topicFilter}
                      onChange={e => changeTopicFilter(e.target.value)}>
                      <option value="">All topics</option>
                      {topics.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  )}
                </div>
              )}
              {actionError && <div className="alert alert-error">{actionError}</div>}

              <div className="community-messages" aria-label="Messages" ref={listRef}>
                <PageState loading={messagesLoading} error={messagesError} empty={!messages.length}
                  emptyText="No messages yet. Start the conversation.">
                  {messages.map(m => (
                    <article key={m.id} className="community-message">
                      <div className="community-message-meta">
                        <strong>{m.authorDisplayName}</strong>
                        {m.authorUsername !== m.authorDisplayName && (
                          <span className="muted">{m.authorUsername}</span>
                        )}
                        <span>
                          {m.dealerLogoUrl && <img src={m.dealerLogoUrl} alt="" className="dealer-logo-sm" />}
                          {m.dealerName}
                        </span>
                        <span className="tag">{enumLabel(m.dealerRole)}</span>
                        {m.topic && <span className="tag">{m.topic}</span>}
                        <span className="muted">{dateTimeLocal(m.createdAt)}</span>
                        {(m.mine || isAdmin) && (
                          <button type="button" className="btn-link danger community-delete"
                            onClick={() => setPendingDelete(m)}>Delete</button>
                        )}
                      </div>
                      <p className="community-message-body">{m.body}</p>
                    </article>
                  ))}
                </PageState>
              </div>

              {isAdmin ? (
                <p className="muted">Moderators read and remove messages; only dealership members post.</p>
              ) : (
                <form className="community-composer" onSubmit={send}>
                  {topics.length > 0 && (
                    <>
                      <select className="select" aria-label="Topic" value={draftTopic}
                        onChange={e => setDraftTopic(e.target.value)}>
                        <option value="">Choose a topic</option>
                        {topics.map(t => <option key={t} value={t}>{t}</option>)}
                      </select>
                      {sendErrors.topic && <div className="form-error">{sendErrors.topic}</div>}
                    </>
                  )}
                  <textarea className="input" aria-label="Message" maxLength={2000} rows={3}
                    placeholder="Write a message" value={draft} onChange={e => setDraft(e.target.value)} />
                  {sendErrors.body && <div className="form-error">{sendErrors.body}</div>}
                  <button type="submit" className="btn btn-primary" disabled={sending || selectedId == null}>
                    {sending ? 'Sending…' : 'Send'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </PageState>

        <ConfirmDialog
          open={pendingDelete != null}
          title="Delete message"
          message={isAdmin && !pendingDelete?.mine
            ? `Remove this message by ${pendingDelete?.authorDisplayName}? It will no longer be shown.`
            : 'Delete your message? It will no longer be shown.'}
          confirmLabel="Delete"
          onConfirm={confirmDelete}
          onCancel={() => setPendingDelete(null)}
        />
      </section>
    </AppLayout>
  );
}
