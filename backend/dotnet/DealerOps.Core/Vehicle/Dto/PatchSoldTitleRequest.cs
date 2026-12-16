using System.ComponentModel.DataAnnotations;

namespace DealerOps.Core.Vehicle.Dto;

/// <summary>
/// Changes the title a sold vehicle was sold with (DMS-31). It is the one sale field a deal may be
/// corrected on after the fact, because the paperwork can be reissued without undoing the sale.
/// </summary>
public record PatchSoldTitleRequest(
    [Required(ErrorMessage = "Sell title is required.")] VehicleTitleStatus? TitleStatus,
    [Required] int Version);
