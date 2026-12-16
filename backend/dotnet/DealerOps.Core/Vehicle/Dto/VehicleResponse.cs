namespace DealerOps.Core.Vehicle.Dto;

public record VehicleResponse(
    long Id,
    string Vin,
    string Make,
    string Model,
    int ModelYear,
    VehicleSource Source,
    string? SourceOther,
    string? AcquiredFromName,
    string? AcquiredFromAddress,
    decimal PurchaseCost,
    DateOnly AddedOn,
    ConditionCode ConditionCode,
    // The purchase title (null on a record saved before it was tracked) and the sell title,
    // which the deal carries because a vehicle bought AS_IS can be sold CLEAN.
    VehicleTitleStatus? TitleStatus,
    VehicleBodyType BodyType,
    decimal? RepairCost,
    string? CarfaxUrl,
    int? MileageKm,
    string? ExteriorColor,
    FuelType? FuelType,
    string? StockNumber,
    decimal? ListPrice,
    DateOnly? SoldOn,
    decimal? SoldPrice,
    // DMS-24 / DMS-30: HST on the taxable amount (sold price + fees - discount) and the price the
    // buyer pays (that amount + HST). A sale recorded before HST was tracked has a null HST; a
    // sale without fees or a discount has them null. SoldHstRate is the rate charged on the sale,
    // null on a sale recorded before the rate was user-defined. SoldTaxLines are the taxes that add
    // up to SoldHst, GST and the provincial tax apart (DMS-32). SoldFees are the named fee lines
    // that add up to SoldFeeTotal.
    decimal? SoldHst,
    decimal? SoldHstRate,
    IReadOnlyList<SaleTaxLine> SoldTaxLines,
    decimal? SoldFeeTotal,
    IReadOnlyList<SaleFeeLine> SoldFees,
    decimal? SoldDiscount,
    decimal? SoldTotal,
    VehicleTitleStatus? SoldTitleStatus,
    // The condition it was sold in (DMS-37); the purchase condition stays in conditionCode.
    ConditionCode? SoldConditionCode,
    string? SoldBy,
    string? SoldToName,
    VehicleStatus Status,
    LinkedCustomerBrief? LinkedCustomer,
    long OpenWorkOrders,
    int LeadCount,
    // SHOP-08: true while the buyer site shows the vehicle; the DMS offers Share only then.
    bool ListedOnBuyerSite,
    // DMS-23: the first photo in gallery order, for the row thumbnail; null without photos.
    long? CoverPhotoId,
    int Version);
