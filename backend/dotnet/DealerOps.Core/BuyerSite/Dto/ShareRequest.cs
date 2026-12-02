namespace DealerOps.Core.BuyerSite.Dto;

/// <summary>Records that a dealer user shared a vehicle (SHOP-10).</summary>
/// <param name="Channel">FACEBOOK, INSTAGRAM, COPY_LINK or DOWNLOAD_PHOTO, upper case.</param>
public record ShareRequest(string? Channel);
