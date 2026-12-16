namespace DealerOps.Core.Vehicle.Dto;

/// <summary>One undone sale of a vehicle (DMS-25), newest first in the vehicle's return history.</summary>
/// <param name="SoldToName">The buyer's name: the CRM customer's name, or the typed "Other" name.</param>
/// <param name="SoldFees">
/// The fee lines the sale charged, in the dealer's order (DMS-33). The live lines go with the
/// sale, so this is the undone sale's own copy; it is empty for a sale that carried no fee and
/// for one recorded before the snapshot was kept.
/// </param>
public record SaleReturnItem(
    long Id,
    SaleReturnReason Reason,
    string? Note,
    DateOnly SoldOn,
    decimal SoldPrice,
    decimal? SoldHst,
    decimal? SoldHstRate,
    // The taxes the sale charged, GST and the provincial tax apart (DMS-32).
    IReadOnlyList<SaleTaxLine> SoldTaxLines,
    decimal? SoldFeeTotal,
    IReadOnlyList<SaleFeeLine> SoldFees,
    decimal? SoldDiscount,
    decimal? SoldTotal,
    VehicleTitleStatus? SoldTitleStatus,
    ConditionCode? SoldConditionCode,
    string? SoldBy,
    long? BuyerCustomerId,
    string? SoldToName,
    string ReturnedBy,
    DateTime ReturnedAt);
