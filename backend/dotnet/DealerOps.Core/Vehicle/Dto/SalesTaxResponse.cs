namespace DealerOps.Core.Vehicle.Dto;

/// <summary>The sales tax the sell dialog previews (DMS-24): its name and rate, e.g. HST and 0.13.</summary>
public record SalesTaxResponse(string Name, decimal Rate);
