namespace DealerOps.Core.Payment.Dto;

/// <summary>Payments received for one sold vehicle. Balance due is the sale total minus paid total.</summary>
/// <param name="SoldPrice">The vehicle's sold price before HST; null while the vehicle is not sold.</param>
/// <param name="SoldHst">HST on the sold price (DMS-24); null for a sale recorded before HST was tracked.</param>
/// <param name="SoldTotal">What the buyer pays: sold price plus the sale's fees minus discount (DMS-30), plus HST; null while the vehicle is not sold.</param>
/// <param name="PaidTotal">Sum of all recorded payments.</param>
/// <param name="BalanceDue">Sale total minus paid total; null while the vehicle is not sold.</param>
/// <param name="Items">The payments, newest paid date first (then newest id).</param>
public record PaymentLedger(decimal? SoldPrice, decimal? SoldHst, decimal? SoldTotal, decimal PaidTotal,
    decimal? BalanceDue, List<PaymentItem> Items);

/// <summary>One recorded payment.</summary>
/// <param name="RecordedBy">Username of the dealer user who recorded the payment.</param>
/// <param name="CreatedAt">When the payment was recorded (UTC).</param>
public record PaymentItem(long Id, decimal Amount, PaymentMethod Method, DateOnly PaidOn, string? Note,
    string RecordedBy, DateTime CreatedAt);
