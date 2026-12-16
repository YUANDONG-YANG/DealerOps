using System.ComponentModel.DataAnnotations;
using DealerOps.Core.Common;

namespace DealerOps.Core.Vehicle.Dto;

/// <summary>
/// One fee the dealer charges on a sale: the name they give it (extended warranty, winter tires,
/// and so on) and the amount. Fee lines are taxed with the sold price and shown on the invoice.
/// </summary>
public record SaleFeeLine(
    [NotBlank][MaxLength(SaleFeeRules.MaxNameLength)] string Name,
    [Required(ErrorMessage = "Fee amount is required.")]
    [Range(0, double.MaxValue)] decimal? Amount);
