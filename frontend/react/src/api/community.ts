import { http } from './http';
import { resolveGatewayUrl } from './gateway';
import type { DealerRole } from './me';

/** A community channel shared by every dealership (COMM-01); `topics` is empty for a free-text channel (COMM-10). */
export type CommunityChannel = { id: number; name: string; description: string | null; topics: string[] };

/** A message with the author's name, dealership and role as they were when it was posted. */
export type CommunityMessage = {
  id: number;
  channelId: number;
  /** The top-level message whose thread this reply is in; null for a top-level message (COMM-11). */
  parentId: number | null;
  /** The reply this one answers inside the thread; null when it answers the top-level message. */
  replyToId: number | null;
  /** The answered reply's author display name at posting time; null with `replyToId`. */
  replyToName: string | null;
  /** The channel topic the message was posted under (a reply takes its parent's); null in a free-text channel. */
  topic: string | null;
  authorUsername: string;
  authorDisplayName: string;
  dealerId: number;
  dealerName: string;
  dealerRole: DealerRole;
  /** True when the dealership is active and has a logo now (the logo is not a snapshot). */
  dealerHasLogo: boolean;
  /** Added by the client from `dealerHasLogo`: the public logo route on the gateway, or null. */
  dealerLogoUrl: string | null;
  body: string;
  createdAt: string;
  /** True when the caller wrote the message. */
  mine: boolean;
};

// Fills in each message's logo URL from its dealerHasLogo flag, as listPublicDealers does.
async function withLogoUrls(rows: CommunityMessage[]) {
  const baseURL = await resolveGatewayUrl();
  return rows.map(m => ({
    ...m, dealerLogoUrl: m.dealerHasLogo ? `${baseURL}/api/v1/public/dealers/${m.dealerId}/logo` : null,
  }));
}

/** The cross-dealership community: dealer users read and post, the platform admin reads, moderates and adds channels. */
export const communityApi = {
  channels: () => http.get<CommunityChannel[]>('/api/v1/community/channels').then(r => r.data),
  createChannel: (body: { name: string; description: string | null }) =>
    http.post<CommunityChannel>('/api/v1/community/channels', body).then(r => r.data),
  /**
   * The latest 100 top-level messages with their replies, or only the messages and replies after
   * `afterId` when it is given; ascending by id.
   * A `topic` keeps only the messages under that channel topic.
   */
  messages: (channelId: number, afterId?: number, topic?: string) =>
    http.get<CommunityMessage[]>(`/api/v1/community/channels/${channelId}/messages`,
      { params: { afterId, topic: topic || undefined } }).then(r => withLogoUrls(r.data)),
  /**
   * Posts a top-level message under `topic`, or a reply to the message `parentId` (top-level or a
   * reply); a reply joins that thread and takes its topic.
   */
  post: (channelId: number, body: string, topic: string | null, parentId?: number) =>
    http.post<CommunityMessage>(`/api/v1/community/channels/${channelId}/messages`, { body, topic, parentId })
      .then(async r => (await withLogoUrls([r.data]))[0]),
  remove: (messageId: number) => http.delete(`/api/v1/community/messages/${messageId}`),
};
