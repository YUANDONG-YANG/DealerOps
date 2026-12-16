namespace DealerOps.Core.Vehicle.Dto;

/// <summary>
/// The sales tax the sell dialog offers (DMS-24, DMS-32): its name, the dealership's default rate
/// (0.13 is 13%) and the rates a sale may be taxed at, one of which the dealer picks per sale.
/// </summary>
public record SalesTaxResponse(string Name, decimal Rate, IReadOnlyList<SalesTaxRate> Rates);
