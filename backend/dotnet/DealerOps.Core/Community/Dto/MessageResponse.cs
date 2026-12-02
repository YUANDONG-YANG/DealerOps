using System.Text.Json.Serialization;

namespace DealerOps.Core.Community.Dto;

/// <summary>
/// A community message with its author as they were when it was posted (COMM-03, COMM-04).
/// </summary>
/// <param name="Id">The message id.</param>
/// <param name="ChannelId">The channel the message belongs to.</param>
/// <param name="ParentId">The top-level message whose thread this reply is in, written as null for
/// a top-level message (COMM-11).</param>
/// <param name="ReplyToId">The reply this one answers inside the thread; null when it answers the
/// top-level message, and for a top-level message.</param>
/// <param name="ReplyToName">The answered reply's author display name at posting time; null with
/// <paramref name="ReplyToId"/>.</param>
/// <param name="Topic">The channel topic the message was posted under, written as null in a
/// free-text channel (COMM-10).</param>
/// <param name="AuthorUsername">The author's username.</param>
/// <param name="AuthorDisplayName">The author's display name at posting time.</param>
/// <param name="DealerId">The author's dealership id at posting time.</param>
/// <param name="DealerName">The author's dealership legal name at posting time.</param>
/// <param name="DealerRole">The author's dealership role at posting time: OWNER, MANAGER or SALES.</param>
/// <param name="DealerHasLogo">True when the author's dealership is active and has a logo now, so the
/// public logo route GET /api/v1/public/dealers/{DealerId}/logo returns it.</param>
/// <param name="Body">The message text.</param>
/// <param name="CreatedAt">When the message was posted (UTC).</param>
/// <param name="Mine">True when the caller is the author.</param>
public record MessageResponse(
    long Id,
    long ChannelId,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.Never)] long? ParentId,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.Never)] long? ReplyToId,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.Never)] string? ReplyToName,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.Never)] string? Topic,
    string AuthorUsername,
    string AuthorDisplayName,
    long DealerId,
    string DealerName,
    string DealerRole,
    bool DealerHasLogo,
    string Body,
    DateTime CreatedAt,
    bool Mine);
