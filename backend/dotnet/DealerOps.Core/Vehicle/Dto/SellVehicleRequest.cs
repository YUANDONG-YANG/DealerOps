using System.ComponentModel.DataAnnotations;
using DealerOps.Core.Customer.Dto;
using DealerOps.Core.Payment;

namespace DealerOps.Core.Vehicle.Dto;

// A sold price <= 0 is reported by VehicleService as SOLD_PAIR_REQUIRED (contract §4.5),
// so it is not validated here. The buyer is either a CRM customer (BuyerCustomerId), a customer
// created with the sale (NewCustomer), or "Other" with a typed BuyerName; VehicleService rejects
// a sale that carries none of them, or more than one.
// The fee lines and the discount (DMS-30) are optional; VehicleService rejects a discount above
// the sold price plus the fees, and caps the fee lines at SaleFeeRules.MaxLines.
// HstRate is the rate charged on this sale, one of GET /vehicles/sales-tax rates; omitted, the
// dealership's configured rate applies.
public record SellVehicleRequest(
    DateOnly? SoldOn,
    decimal? SoldPrice,
    [Required] int Version,
    long? BuyerCustomerId = null,
    [MaxLength(120)] string? BuyerName = null,
    IReadOnlyList<SaleFeeLine>? Fees = null,
    [Range(0, double.MaxValue)] decimal? Discount = null,
    decimal? HstRate = null,
    [Required(ErrorMessage = "Sell title is required.")] VehicleTitleStatus? TitleStatus = null,
    // The condition the vehicle is sold in (DMS-37); omitted keeps the purchase condition.
    ConditionCode? ConditionCode = null,
    CreateCustomerRequest? NewCustomer = null,
    // Money taken when the sale is recorded; the rest is the balance due. Omitted means none yet.
    [Range(0, double.MaxValue)] decimal? AmountReceived = null,
    // How that money was taken; required once AmountReceived is more than 0.
    PaymentMethod? AmountReceivedMethod = null);
