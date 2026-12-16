namespace DealerOps.Core.Vehicle;

/// <summary>One sales-tax rate the Sell pop-up offers (DMS-32): its label and the rate as a fraction.</summary>
public sealed record SalesTaxRate(string Label, decimal Rate);

/// <summary>
/// The sales tax charged on a vehicle sale (DMS-24, DMS-32). A sale is taxed at one of
/// <see cref="Rates"/>, picked from a list so a mistyped rate cannot be charged; <see cref="Rate"/>
/// is the one the Sell pop-up starts on. Both come from configuration (<c>Sales:TaxRates</c>,
/// <c>Sales:HstRate</c>) and default to the Canadian provincial rates and Ontario's 13%. The tax
/// is rounded to the cent, half away from zero.
/// </summary>
public sealed record SalesTax
{
    /// <summary>The combined sales tax on a vehicle sale in each province and territory.</summary>
    public static readonly IReadOnlyList<SalesTaxRate> CanadianRates =
    [
        new("Tax exempt", 0m),
        new("AB, NT, NU, YT — GST", 0.05m),
        new("SK — GST + PST", 0.11m),
        new("BC, MB — GST + PST", 0.12m),
        new("ON — HST", 0.13m),
        new("NS — HST", 0.14m),
        new("QC — GST + QST", 0.14975m),
        new("NB, NL, PE — HST", 0.15m),
    ];

    public decimal Rate { get; }
    public IReadOnlyList<SalesTaxRate> Rates { get; }

    public SalesTax(decimal rate, IReadOnlyList<SalesTaxRate> rates)
    {
        if (!rates.Any(r => r.Rate == rate))
            throw new InvalidOperationException($"Sales:HstRate {rate} is not one of Sales:TaxRates.");
        Rate = rate;
        Rates = rates;
    }

    /// <summary>Whether a sale may be taxed at this rate.</summary>
    public bool Offers(decimal rate) => Rates.Any(r => r.Rate == rate);

    /// <summary>The tax on a pre-tax amount at the given rate.</summary>
    public static decimal At(decimal amount, decimal rate) =>
        Math.Round(amount * rate, 2, MidpointRounding.AwayFromZero);
}
