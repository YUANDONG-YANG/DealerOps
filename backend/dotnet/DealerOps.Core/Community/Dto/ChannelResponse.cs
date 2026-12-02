using System.Text.Json.Serialization;

namespace DealerOps.Core.Community.Dto;

/// <summary>A community channel.</summary>
/// <param name="Id">The channel id.</param>
/// <param name="Name">The channel name.</param>
/// <param name="Description">The description, written as null when the channel has none.</param>
/// <param name="Topics">The topics a post must choose from, in display order; empty for a free-text
/// channel (COMM-10).</param>
public record ChannelResponse(
    long Id,
    string Name,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.Never)] string? Description,
    List<string> Topics);
