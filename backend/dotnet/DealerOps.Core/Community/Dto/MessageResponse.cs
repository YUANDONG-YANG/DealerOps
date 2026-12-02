using System.Text.Json.Serialization;

namespace DealerOps.Core.Community.Dto;

/// <summary>
/// A community message with its author as they were when it was posted (COMM-03, COMM-04).
/// </summary>
/// <param name="Id">The message id.</param>
/// <param name="ChannelId">The channel the message belongs to.</param>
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
