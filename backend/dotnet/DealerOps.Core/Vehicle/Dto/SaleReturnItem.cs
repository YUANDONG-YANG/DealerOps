namespace DealerOps.Core.Vehicle.Dto;

/// <summary>One undone sale of a vehicle (DMS-25), newest first in the vehicle's return history.</summary>
/// <param name="SoldToName">The buyer's name: the CRM customer's name, or the typed "Other" name.</param>
public record SaleReturnItem(
    long Id,
    SaleReturnReason Reason,
    string? Note,
    DateOnly SoldOn,
    decimal SoldPrice,
    decimal? SoldHst,
    string? SoldBy,
    long? BuyerCustomerId,
    string? SoldToName,
    string ReturnedBy,
    DateTime ReturnedAt);
