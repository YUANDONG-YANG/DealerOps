using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using DealerOps.Core.Common.Tenant;

namespace DealerOps.Core.Vehicle;

/// <summary>
/// One sale that was undone (DMS-25): the sale as it stood when the vehicle went back into
/// inventory, with the reason and who returned it. Rows are never changed or deleted.
/// </summary>
[Table("vehicle_sale_return")]
public class VehicleSaleReturnEntity : ITenantOwned
{
    [Key]
    [Column("id")]
    [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
    public long Id { get; set; }

    [Column("dealer_id")]
    public long? DealerId { get; set; }

    [Column("vehicle_id")]
    public long VehicleId { get; set; }

    [Column("reason")]
    public SaleReturnReason Reason { get; set; }

    [Column("note")]
    [MaxLength(500)]
    public string? Note { get; set; }

    [Column("sold_on")]
    public DateOnly SoldOn { get; set; }

    [Column("sold_price", TypeName = "decimal(12,2)")]
    public decimal SoldPrice { get; set; }

    [Column("sold_hst", TypeName = "decimal(12,2)")]
    public decimal? SoldHst { get; set; }

    /// <summary>The rate the sale charged (DMS-32); null for a sale taxed at the configured rate.</summary>
    [Column("sold_hst_rate", TypeName = "decimal(6,5)")]
    public decimal? SoldHstRate { get; set; }

    /// <summary>The sale's tax lines as they stood, in the same JSON as the vehicle's own.</summary>
    [Column("sold_tax_lines", TypeName = "json")]
    public string? SoldTaxLines { get; set; }

    /// <summary>The sale's fee lines added up (DMS-33); null when it carried no fee.</summary>
    [Column("sold_fee_total", TypeName = "decimal(12,2)")]
    public decimal? SoldFeeTotal { get; set; }

    /// <summary>
    /// The fee lines as they stood, as a JSON array of <c>{"name","amount"}</c> in the dealer's
    /// order (DMS-33). The live rows go with the sale, so the undone sale keeps its own copy and
    /// the dealer can still see what the buyer was charged.
    /// </summary>
    [Column("sold_fees", TypeName = "json")]
    public string? SoldFees { get; set; }

    /// <summary>The discount the sale gave (DMS-30); null when it gave none.</summary>
    [Column("sold_discount", TypeName = "decimal(12,2)")]
    public decimal? SoldDiscount { get; set; }

    /// <summary>The title the vehicle was sold with (DMS-31); null on a sale recorded before it.</summary>
    [Column("sold_title_status")]
    public VehicleTitleStatus? SoldTitleStatus { get; set; }

    /// <summary>The condition it was sold in (DMS-37); null on a sale recorded before it.</summary>
    [Column("sold_condition_code")]
    public ConditionCode? SoldConditionCode { get; set; }

    /// <summary>What the buyer owed in all: price + fees − discount + HST.</summary>
    [Column("sold_total", TypeName = "decimal(12,2)")]
    public decimal? SoldTotal { get; set; }

    [Column("sold_by")]
    [MaxLength(64)]
    public string? SoldBy { get; set; }

    /// <summary>The CRM buyer whose link the return removed, or null for an "Other" buyer.</summary>
    [Column("buyer_customer_id")]
    public long? BuyerCustomerId { get; set; }

    [Column("sold_to_name")]
    [MaxLength(120)]
    public string? SoldToName { get; set; }

    [Column("returned_by")]
    [MaxLength(64)]
    public string ReturnedBy { get; set; } = "";

    [Column("returned_at")]
    public DateTime ReturnedAt { get; set; }
}
