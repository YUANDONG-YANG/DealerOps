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
