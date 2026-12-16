using System.ComponentModel.DataAnnotations;
using DealerOps.Core.Common;

namespace DealerOps.Core.Vehicle.Dto;

// PATCH semantics: a null value-type field means "not supplied" and keeps the stored value.
// Supplied values are still range-checked.
public record PatchVehicleRequest(
    [Required] int Version,
    [NotBlank][MaxLength(50)] string Make,
    [NotBlank][MaxLength(50)] string Model,
    [Required][Range(1900, int.MaxValue)] int ModelYear,
    [Required]
    [RegularExpression(@"^[A-HJ-NPR-Za-hj-npr-z0-9]{17}$",
        ErrorMessage = "must be 17 characters without I, O, or Q")]
    string Vin,
    VehicleSource? Source,
    [Range(0, double.MaxValue)] decimal? PurchaseCost,
    DateOnly? AddedOn,
    ConditionCode? ConditionCode,
    VehicleTitleStatus? TitleStatus,
    VehicleBodyType? BodyType,
    [Range(0, double.MaxValue)] decimal? RepairCost,
    [MaxLength(500)]
    [RegularExpression(@"(?i)^https?://\S+$", ErrorMessage = "must be an http(s) URL")]
    string? CarfaxUrl,
    // Optional listing details; the specification's required fields do not change.
    [Range(0, 2_000_000, ErrorMessage = "Mileage must be 0 to 2,000,000 km.")] int? MileageKm = null,
    [MaxLength(40, ErrorMessage = "At most 40 characters.")] string? ExteriorColor = null,
    FuelType? FuelType = null,
    [MaxLength(20, ErrorMessage = "At most 20 characters.")] string? StockNumber = null,
    [Range(0, double.MaxValue)] decimal? ListPrice = null,
    // Required when the resulting source is OTHER, ignored otherwise (DMS-19).
    // Text fields below are trimmed before VehicleService checks their length (DMS-19, DMS-20).
    string? SourceOther = null,
    // Optional for every source; null or blank clears the stored value (DMS-20).
    string? AcquiredFromName = null,
    string? AcquiredFromAddress = null);
