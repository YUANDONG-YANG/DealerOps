using System.ComponentModel.DataAnnotations;

namespace DealerOps.Core.Vehicle.Dto;

/// <summary>Returns a sold vehicle to inventory (DMS-25). A note is required when the reason is OTHER.</summary>
public record ReturnVehicleRequest(
    [Required(ErrorMessage = "Choose a return reason.")] SaleReturnReason? Reason,
    [Required] int Version,
    [MaxLength(500, ErrorMessage = "Note must be at most 500 characters.")] string? Note = null);
