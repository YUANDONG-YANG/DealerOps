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
    // DMS-24: HST on the sold price and the price the buyer pays (sold price + HST). A sale
    // recorded before HST was tracked has a null HST and a total equal to the sold price.
    decimal? SoldHst,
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
