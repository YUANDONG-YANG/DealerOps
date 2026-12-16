namespace DealerOps.Core.Vehicle;

/// <summary>
/// The sales tax charged on a vehicle sale (DMS-24). <see cref="Rate"/> comes from
/// <c>Sales:HstRate</c> and defaults to Ontario's 13%; it is what the sell dialog offers, and the
/// dealer may charge another rate on any one sale. The tax is rounded to the cent, half away
/// from zero.
/// </summary>
public sealed record SalesTax(decimal Rate)
{
    /// <summary>The highest rate a sale may carry, as a fraction; 0.5 is 50%.</summary>
    public const decimal MaxRate = 0.5m;

    /// <summary>The tax on a pre-tax amount at the given rate.</summary>
    public static decimal At(decimal amount, decimal rate) =>
        Math.Round(amount * rate, 2, MidpointRounding.AwayFromZero);
}
