namespace DealerOps.Core.Vehicle.Dto;

/// <summary>
/// A vehicle of another dealership in the shared inventory (DMS-21, DMS-22), read only. It carries
/// the owning dealership's name and public contact card and leaves out everything §2 of the
/// 2026-12-07 change request hides: purchase and repair cost, source and custom source, acquired-from
/// name and address, sold price, sold-to name, sold-by, and any customer, lead, payment, work-order or
/// audit data.
/// </summary>
public record SharedVehicleResponse(
    long Id,
    long DealerId,
    string DealerName,
    string DealerContactPhone,
    string DealerContactEmail,
    string DealerContactAddress,
    string Vin,
    string Make,
    string Model,
    int ModelYear,
    DateOnly AddedOn,
    ConditionCode ConditionCode,
    VehicleBodyType BodyType,
    string? CarfaxUrl,
    int? MileageKm,
    string? ExteriorColor,
    FuelType? FuelType,
    string? StockNumber,
    decimal? ListPrice,
    DateOnly? SoldOn,
    VehicleStatus Status,
    // DMS-23: the first photo in gallery order, for the row thumbnail; null without photos.
    long? CoverPhotoId);
