namespace DealerOps.Core.Vehicle;

/// <summary>
/// The HST charged on a vehicle sale (DMS-24). The rate comes from <c>Sales:HstRate</c> and
/// defaults to Ontario's 13%. The tax is rounded to the cent, half away from zero.
/// </summary>
public sealed record SalesTax(decimal Rate)
{
    /// <summary>The HST on a pre-tax sold price.</summary>
    public decimal On(decimal price) => Math.Round(price * Rate, 2, MidpointRounding.AwayFromZero);
}
