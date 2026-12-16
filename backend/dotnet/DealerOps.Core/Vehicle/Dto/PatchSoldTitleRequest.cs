using System.ComponentModel.DataAnnotations;

namespace DealerOps.Core.Vehicle.Dto;

/// <summary>
/// Changes the title and condition a sold vehicle was sold with (DMS-31, DMS-37). They are the
/// sale fields a deal may be corrected on after the fact, because the paperwork can be reissued
/// without undoing the sale. An omitted field keeps its stored value.
/// </summary>
public record PatchSoldTitleRequest(
    [Required] int Version,
    VehicleTitleStatus? TitleStatus = null,
    ConditionCode? ConditionCode = null);
