using System.Text.Json.Serialization;

namespace DealerOps.Core.BuyerSite.Dto;

/// <summary>
/// What a dealer user needs to share a listed vehicle on social media (SHOP-06). Public ad
/// content only: no price, VIN, cost, or customer data (SHOP-02).
/// </summary>
/// <param name="Title">"{modelYear} {make} {model}".</param>
/// <param name="Caption">The ad title, the vehicle title with the dealership name, and the page URL, one per line.</param>
/// <param name="PageUrl">The vehicle's buyer-site page (<c>/shop/{slug}/vehicles/{id}</c>).</param>
/// <param name="ShareUrl">The gateway page that carries the Open Graph tags crawlers read and sends browsers to <paramref name="PageUrl"/>.</param>
/// <param name="PhotoUrl">The vehicle's public photo, or null when it has none.</param>
public record VehicleShareResponse(
    long VehicleId,
    long DealerId,
    string Title,
    string Caption,
    string PageUrl,
    string ShareUrl,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.Never)] string? PhotoUrl);
