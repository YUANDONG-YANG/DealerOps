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
    // DMS-24 / DMS-30: HST on the taxable amount (sold price + office fee - discount) and the
    // price the buyer pays (that amount + HST). A sale recorded before HST was tracked has a null
    // HST; a sale without an office fee or discount has them null.
    decimal? SoldHst,
    decimal? SoldOfficeFee,
    decimal? SoldDiscount,
    decimal? SoldTotal,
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
