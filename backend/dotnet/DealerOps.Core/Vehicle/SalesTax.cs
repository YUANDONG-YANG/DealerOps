using System.Text.Json;

namespace DealerOps.Core.Vehicle;

/// <summary>One tax a rate is made of, such as GST 5% or PST 7%; HST is a single part.</summary>
public sealed record SalesTaxPart(string Name, decimal Rate);

/// <summary>
/// One sales-tax rate the Sell pop-up offers (DMS-32): its label and its parts. A rate made of a
/// federal and a provincial tax lists both, so the invoice shows each on its own line.
/// </summary>
public sealed record SalesTaxRate(string Label, IReadOnlyList<SalesTaxPart> Parts)
{
    /// <summary>The combined rate, as a fraction: 0.13 is 13%.</summary>
    public decimal Rate => Parts.Sum(p => p.Rate);
}

/// <summary>
/// One tax a sale charged: its name, rate and amount, as the invoice shows it. The rate is null
/// only on a sale recorded before the rate was stored.
/// </summary>
public sealed record SaleTaxLine(string Name, decimal? Rate, decimal Amount);

/// <summary>
/// The sales tax charged on a vehicle sale (DMS-24, DMS-32). A sale is taxed at one of
/// <see cref="Rates"/>, picked from a list so a mistyped rate cannot be charged; <see cref="Rate"/>
/// is the one the Sell pop-up starts on. Both come from configuration (<c>Sales:TaxRates</c>,
/// <c>Sales:HstRate</c>) and default to the Canadian provincial rates and Ontario's 13%. Each part
/// of a rate is rounded to the cent on its own, half away from zero, and the sale's tax is their sum.
/// </summary>
public sealed record SalesTax
{
    /// <summary>The sales tax on a vehicle sale in each province and territory.</summary>
    public static readonly IReadOnlyList<SalesTaxRate> CanadianRates =
    [
        new("Tax exempt", [new("Tax exempt", 0m)]),
        new("AB, NT, NU, YT — GST", [new("GST", 0.05m)]),
        new("SK — GST + PST", [new("GST", 0.05m), new("PST", 0.06m)]),
        new("BC, MB — GST + PST", [new("GST", 0.05m), new("PST", 0.07m)]),
        new("ON — HST", [new("HST", 0.13m)]),
        new("NS — HST", [new("HST", 0.14m)]),
        new("QC — GST + QST", [new("GST", 0.05m), new("QST", 0.09975m)]),
        new("NB, NL, PE — HST", [new("HST", 0.15m)]),
    ];

    private static readonly JsonSerializerOptions LineJson = new(JsonSerializerDefaults.Web);

    public decimal Rate { get; }
    public IReadOnlyList<SalesTaxRate> Rates { get; }

    public SalesTax(decimal rate, IReadOnlyList<SalesTaxRate> rates)
    {
        // The sell request names a rate by its combined value, so no two may share one.
        if (rates.Count == 0 || rates.Any(r => r.Parts.Count == 0)
            || rates.Select(r => r.Rate).Distinct().Count() != rates.Count)
            throw new InvalidOperationException("Sales:TaxRates needs at least one rate, each with parts and a distinct total.");
        if (!rates.Any(r => r.Rate == rate))
            throw new InvalidOperationException($"Sales:HstRate {rate} is not one of Sales:TaxRates.");
        Rate = rate;
        Rates = rates;
    }

    /// <summary>The offered rate with this combined value, or null when none is offered.</summary>
    public SalesTaxRate? Find(decimal rate) => Rates.FirstOrDefault(r => r.Rate == rate);

    /// <summary>The tax on a pre-tax amount at the given rate.</summary>
    public static decimal At(decimal amount, decimal rate) =>
        Math.Round(amount * rate, 2, MidpointRounding.AwayFromZero);

    /// <summary>The lines a sale at this rate charges, each part rounded on its own.</summary>
    public static IReadOnlyList<SaleTaxLine> LinesFor(decimal amount, SalesTaxRate rate) =>
        rate.Parts.Select(p => new SaleTaxLine(p.Name, p.Rate, At(amount, p.Rate))).ToList();

    /// <summary>Tax lines as stored with a sale.</summary>
    public static string Serialize(IReadOnlyList<SaleTaxLine> lines) => JsonSerializer.Serialize(lines, LineJson);

    /// <summary>
    /// The lines a sale charged. A sale recorded before the lines were stored reads back as one
    /// HST line with its total tax and rate (no rate when that was not stored either); a sale
    /// recorded before HST was tracked has none.
    /// </summary>
    public static IReadOnlyList<SaleTaxLine> LinesOf(string? json, decimal? tax, decimal? rate)
    {
        if (!string.IsNullOrWhiteSpace(json))
            return JsonSerializer.Deserialize<List<SaleTaxLine>>(json, LineJson) ?? [];
        return tax is { } amount ? [new SaleTaxLine("HST", rate, amount)] : [];
    }
}
