using DealerOps.Core.Audit;
using DealerOps.Core.Common;
using DealerOps.Core.Common.Exceptions;
using DealerOps.Core.Common.Tenant;
using DealerOps.Core.Community.Dto;
using DealerOps.Core.Data;
using DealerOps.Core.Dealer;

namespace DealerOps.Core.Community;

/// <summary>
/// The platform-wide dealer community (COMM-01–COMM-10): topic channels and their messages. Any
/// bound dealer user and the platform admin read; only dealership members post; the platform admin
/// creates channels and moderates. Every write records an audit row in the same unit of work.
/// Message text is never logged or audited.
/// </summary>
public class CommunityService
{
    private const int NameMax = 60;
    private const int DescriptionMax = 200;
    private const int BodyMax = 2000;
    private const int PageMax = 100;

    private readonly AppDbContext _db;
    private readonly IAuditService _audit;
    private readonly ILogger<CommunityService> _logger;

    public CommunityService(AppDbContext db, IAuditService audit, ILogger<CommunityService> logger)
    {
        _db = db;
        _audit = audit;
        _logger = logger;
    }

    /// <summary>All channels ordered by id.</summary>
    public List<ChannelResponse> Channels()
    {
        var caller = RequireReader();
        var channels = _db.CommunityChannels
            .OrderBy(c => c.Id)
            .AsEnumerable()
            .Select(ToResponse)
            .ToList();
        _logger.LogDebug("Community channels listed count={Count} dealerId={DealerId} by {Actor}",
            channels.Count, caller.TenantDealerId, caller.Username);
        return channels;
    }

    /// <summary>Creates a channel; platform admin only (COMM-02).</summary>
    public ChannelResponse CreateChannel(CreateChannelRequest body)
    {
        var admin = TenantGuard.RequireAdmin();
        var name = TrimToNull(body.Name);
        if (name == null)
            throw Invalid("name", "Name is required.", "channel_name_missing");
        if (name.Length > NameMax)
            throw Invalid("name", $"At most {NameMax} characters.", "channel_name_too_long");
        var description = TrimToNull(body.Description);
        if (description != null && description.Length > DescriptionMax)
            throw Invalid("description", $"At most {DescriptionMax} characters.", "channel_description_too_long");
        var lowered = name.ToLower();
        if (_db.CommunityChannels.Any(c => c.Name.ToLower() == lowered))
            throw Invalid("name", "A channel with this name already exists.", "channel_name_duplicate");

        var channel = new CommunityChannelEntity
        {
            Name = name,
            Description = description,
            CreatedBy = admin.Username,
            CreatedAt = DateTime.UtcNow
        };
        using var tx = _db.Database.BeginTransaction();
        _db.CommunityChannels.Add(channel);
        _db.SaveChanges();
        _audit.Record("COMMUNITY_CHANNEL", channel.Id, "CREATE", null, admin.Username,
            new Dictionary<string, object> { ["name"] = name });
        _db.SaveChanges();
        tx.Commit();
        _logger.LogInformation("Community channel created channelId={ChannelId} by {Actor}",
            channel.Id, admin.Username);
        return ToResponse(channel);
    }

    /// <summary>
    /// Messages of a channel in ascending id order, deleted ones left out. Without
    /// <paramref name="afterId"/> the latest 100; with it the next 100 after that id (COMM-05).
    /// A <paramref name="topic"/> keeps only the messages under that channel topic (COMM-10).
    /// </summary>
    public List<MessageResponse> Messages(long channelId, long? afterId, string? topic)
    {
        var caller = RequireReader();
        var channel = RequireChannel(channelId, caller);
        var query = _db.CommunityMessages.Where(m => m.ChannelId == channelId && m.DeletedAt == null);
        var filter = TrimToNull(topic);
        if (filter != null)
        {
            var chosen = ChannelTopic(channel, filter);
            query = query.Where(m => m.Topic == chosen);
        }
        List<CommunityMessageEntity> rows;
        if (afterId is { } after)
        {
            rows = query.Where(m => m.Id > after).OrderBy(m => m.Id).Take(PageMax).ToList();
        }
        else
        {
            rows = query.OrderByDescending(m => m.Id).Take(PageMax).ToList();
            rows.Reverse();
        }
        _logger.LogDebug(
            "Community messages listed channelId={ChannelId} afterId={AfterId} topic={Topic} count={Count} dealerId={DealerId} by {Actor}",
            channelId, afterId, filter, rows.Count, caller.TenantDealerId, caller.Username);
        var withLogo = DealersWithLogo(rows.Select(m => m.DealerId));
        return rows.Select(m => ToResponse(m, caller.Username, withLogo)).ToList();
    }

    /// <summary>
    /// Posts a message as a bound dealer user, storing the author's display name, dealership name and
    /// dealership role as they are now (COMM-03).
    /// </summary>
    public MessageResponse PostMessage(long channelId, PostMessageRequest body)
    {
        var current = TenantContext.Get();
        if (current?.Role == AppRole.PlatformAdmin)
        {
            _logger.LogWarning(
                "Community post rejected channelId={ChannelId} reason={Reason} by {Actor}",
                channelId, "admin_cannot_post", current.Username);
            throw new ApiException(ErrorCode.Forbidden, "Only dealership members can post in the community.");
        }
        var caller = TenantGuard.RequireDealerUser();
        var dealerId = caller.TenantDealerId!.Value;
        var channel = RequireChannel(channelId, caller);
        var text = TrimToNull(body.Body);
        if (text == null)
            throw Invalid("body", "Message is required.", "message_body_missing");
        if (text.Length > BodyMax)
            throw Invalid("body", $"At most {BodyMax} characters.", "message_body_too_long");
        var requested = TrimToNull(body.Topic);
        if (requested == null && channel.TopicList().Count > 0)
            throw Invalid("topic", "Choose a topic.", "message_topic_missing");
        var topic = requested == null ? null : ChannelTopic(channel, requested);

        var displayName = _db.AppUsers
            .Where(u => u.Username == caller.Username)
            .Select(u => u.DisplayName)
            .FirstOrDefault();
        var dealerName = _db.Dealers
            .Where(d => d.Id == dealerId)
            .Select(d => d.LegalName)
            .First();
        var message = new CommunityMessageEntity
        {
            ChannelId = channelId,
            AuthorUsername = caller.Username,
            AuthorDisplayName = string.IsNullOrWhiteSpace(displayName) ? caller.Username : displayName,
            DealerId = dealerId,
            DealerName = dealerName,
            DealerRole = EnumWireName.Of(caller.DealerRole!.Value),
            Topic = topic,
            Body = text,
            CreatedAt = DateTime.UtcNow
        };
        using var tx = _db.Database.BeginTransaction();
        _db.CommunityMessages.Add(message);
        _db.SaveChanges();
        var summary = new Dictionary<string, object> { ["channelId"] = channelId };
        if (topic != null) summary["topic"] = topic;
        _audit.Record("COMMUNITY_MESSAGE", message.Id, "CREATE", dealerId, caller.Username, summary);
        _db.SaveChanges();
        tx.Commit();
        _logger.LogInformation(
            "Community message posted messageId={MessageId} channelId={ChannelId} topic={Topic} dealerId={DealerId} by {Actor}",
            message.Id, channelId, topic, dealerId, caller.Username);
        return ToResponse(message, caller.Username, DealersWithLogo([dealerId]));
    }

    /// <summary>
    /// Deletes a message as its author or as the platform admin (moderator); the row is kept with
    /// deleted_at and deleted_by set (COMM-06, COMM-07).
    /// </summary>
    public void DeleteMessage(long messageId)
    {
        var caller = RequireReader();
        var message = _db.CommunityMessages.FirstOrDefault(m => m.Id == messageId && m.DeletedAt == null);
        if (message == null)
        {
            _logger.LogWarning(
                "Community message delete rejected messageId={MessageId} reason={Reason} dealerId={DealerId} by {Actor}",
                messageId, "not_found", caller.TenantDealerId, caller.Username);
            throw new ApiException(ErrorCode.NotFound, "Not found");
        }
        var moderator = caller.Role == AppRole.PlatformAdmin;
        if (!moderator && message.AuthorUsername != caller.Username)
        {
            _logger.LogWarning(
                "Community message delete rejected messageId={MessageId} reason={Reason} dealerId={DealerId} by {Actor}",
                messageId, "not_author", caller.TenantDealerId, caller.Username);
            throw new ApiException(ErrorCode.Forbidden, "Only the author or a moderator can delete this message.");
        }

        message.DeletedAt = DateTime.UtcNow;
        message.DeletedBy = caller.Username;
        _audit.Record("COMMUNITY_MESSAGE", message.Id, "DELETE", message.DealerId, caller.Username,
            new Dictionary<string, object> { ["channelId"] = message.ChannelId, ["moderator"] = moderator });
        _db.SaveChanges();
        _logger.LogInformation(
            "Community message deleted messageId={MessageId} channelId={ChannelId} dealerId={DealerId} moderator={Moderator} by {Actor}",
            message.Id, message.ChannelId, message.DealerId, moderator, caller.Username);
    }

    /// <summary>A community reader: the platform admin or a bound dealer user (COMM-01).</summary>
    private static CurrentUser RequireReader()
    {
        var current = TenantContext.Get();
        return current?.Role == AppRole.PlatformAdmin ? current : TenantGuard.RequireDealerUser();
    }

    private CommunityChannelEntity RequireChannel(long channelId, CurrentUser caller)
    {
        var channel = _db.CommunityChannels.FirstOrDefault(c => c.Id == channelId);
        if (channel != null) return channel;
        _logger.LogWarning(
            "Community channel not found channelId={ChannelId} dealerId={DealerId} by {Actor}",
            channelId, caller.TenantDealerId, caller.Username);
        throw new ApiException(ErrorCode.NotFound, "Not found");
    }

    /// <summary>The channel's topic matching <paramref name="value"/> ignoring case, spelled as the channel lists it (COMM-10).</summary>
    private string ChannelTopic(CommunityChannelEntity channel, string value) =>
        channel.TopicList().FirstOrDefault(t => string.Equals(t, value, StringComparison.OrdinalIgnoreCase))
        ?? throw Invalid("topic", "Choose one of this channel's topics.", "message_topic_unknown");

    private static ChannelResponse ToResponse(CommunityChannelEntity c) =>
        new(c.Id, c.Name, c.Description, c.TopicList());

    private ApiException Invalid(string field, string message, string reason)
    {
        _logger.LogWarning("Community write rejected field={Field} reason={Reason} dealerId={DealerId} by {Actor}",
            field, reason, TenantContext.Get()?.TenantDealerId, TenantContext.ActorUsername());
        return new ApiException(ErrorCode.Validation, message, new Dictionary<string, string> { [field] = message });
    }

    private static string? TrimToNull(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    /// <summary>
    /// The given dealerships that are active and have a logo now: the ones the public logo route
    /// serves. Unlike the name and role, the logo is not a snapshot.
    /// </summary>
    private HashSet<long> DealersWithLogo(IEnumerable<long> dealerIds)
    {
        var ids = dealerIds.Distinct().ToList();
        return _db.Dealers
            .Where(d => ids.Contains(d.Id) && d.Active && d.LogoDataUrl != null)
            .Select(d => d.Id)
            .ToHashSet();
    }

    private static MessageResponse ToResponse(CommunityMessageEntity m, string callerUsername,
        HashSet<long> dealersWithLogo) =>
        new(m.Id, m.ChannelId, m.Topic, m.AuthorUsername, m.AuthorDisplayName, m.DealerId, m.DealerName,
            m.DealerRole, dealersWithLogo.Contains(m.DealerId), m.Body,
            DateTime.SpecifyKind(m.CreatedAt, DateTimeKind.Utc), m.AuthorUsername == callerUsername);
}
