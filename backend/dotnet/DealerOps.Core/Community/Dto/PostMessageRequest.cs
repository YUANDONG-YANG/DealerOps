namespace DealerOps.Core.Community.Dto;

/// <summary>A new community message (COMM-03). The service trims the body and checks its length.</summary>
/// <param name="Body">The message text, 1–2000 characters after trimming.</param>
/// <param name="Topic">One of the channel's topics, required in a channel with topics and left out
/// in a free-text channel (COMM-10). Ignored on a reply, which takes its parent's topic.</param>
/// <param name="ParentId">The message of the same channel to reply to, top-level or a reply; left
/// out for a top-level message. A reply always joins the top-level message's thread (COMM-11).</param>
public record PostMessageRequest(string? Body, string? Topic, long? ParentId = null);
