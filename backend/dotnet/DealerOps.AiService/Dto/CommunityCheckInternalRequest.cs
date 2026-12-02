namespace DealerOps.AiService.Dto;

/// <summary>Community-check input from Core: one message about to be posted (COMM-12).</summary>
/// <param name="Body">The message text typed by a dealership user. Fenced before the model sees it, and never logged.</param>
public record CommunityCheckInternalRequest(string Body);
