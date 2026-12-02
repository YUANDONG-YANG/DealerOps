namespace DealerOps.Core.Community.Dto;

/// <summary>A new community channel (COMM-02). The service trims both values and checks their lengths.</summary>
/// <param name="Name">The channel name, 1–60 characters after trimming, unique ignoring case.</param>
/// <param name="Description">An optional description, at most 200 characters; blank is stored as null.</param>
public record CreateChannelRequest(string? Name, string? Description);
