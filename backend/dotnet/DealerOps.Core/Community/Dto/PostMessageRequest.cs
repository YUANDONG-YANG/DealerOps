namespace DealerOps.Core.Community.Dto;

/// <summary>A new community message (COMM-03). The service trims the body and checks its length.</summary>
/// <param name="Body">The message text, 1–2000 characters after trimming.</param>
/// <param name="Topic">One of the channel's topics, required in a channel with topics and left out
/// in a free-text channel (COMM-10).</param>
public record PostMessageRequest(string? Body, string? Topic);
