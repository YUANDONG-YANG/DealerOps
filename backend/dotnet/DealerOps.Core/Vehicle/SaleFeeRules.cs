namespace DealerOps.Core.Vehicle;

/// <summary>
/// Limits on the fee lines a dealer may add to a sale (extended warranty, winter tires, and so on).
/// The dealer names each line, so the set is not an enum.
/// </summary>
public static class SaleFeeRules
{
    /// <summary>Most fee lines one sale may carry.</summary>
    public const int MaxLines = 20;

    /// <summary>Longest fee name.</summary>
    public const int MaxNameLength = 60;
}
