namespace DealerOps.AiService.Dto;

/// <summary>Successful community-check verdict.</summary>
/// <param name="Success">Always true for this body.</param>
/// <param name="Allowed">True when the message keeps the community rules.</param>
/// <param name="Rule">The broken rule when not allowed: CUSTOMER_INFO or PRICE_TERMS; null when allowed,
/// or when the model blocked the message without naming a known rule.</param>
public record CommunityCheckOkResponse(bool Success, bool Allowed, string? Rule);
