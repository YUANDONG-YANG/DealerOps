using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using DealerOps.Core.Common.Tenant;

namespace DealerOps.Core.Vehicle;

/// <summary>
/// One fee line charged on a vehicle sale. The dealer names the line (extended warranty, winter
/// tires, and so on), so the set is open; the lines of a sale add up to
/// <see cref="VehicleEntity.SoldFeeTotal"/> and appear on the invoice.
/// </summary>
[Table("vehicle_sale_fee")]
public class VehicleSaleFeeEntity : ITenantOwned
{
    [Key]
    [Column("id")]
    [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
    public long Id { get; set; }

    [Column("dealer_id")]
    public long? DealerId { get; set; }

    [Column("vehicle_id")]
    public long VehicleId { get; set; }

    [Column("name")]
    [MaxLength(SaleFeeRules.MaxNameLength)]
    [Required]
    public string Name { get; set; } = "";

    [Column("amount", TypeName = "decimal(12,2)")]
    public decimal Amount { get; set; }

    /// <summary>Order the dealer entered the lines in, so the invoice reads the same way every time.</summary>
    [Column("line_no")]
    public int LineNo { get; set; }

    [Column("created_at")]
    public DateTime CreatedAt { get; set; }
}
