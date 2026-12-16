namespace DealerOps.Core.Vehicle.Dto;

/// <summary>
/// The sales tax the sell dialog offers (DMS-24): its name, the dealership's default rate (0.13 is
/// 13%) and the highest rate a sale may carry. The dealer may charge another rate on any one sale.
/// </summary>
public record SalesTaxResponse(string Name, decimal Rate, decimal MaxRate);
