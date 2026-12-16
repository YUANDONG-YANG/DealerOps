using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using DealerOps.Core.Common.Tenant;

namespace DealerOps.Core.Vehicle;

/// <summary>
/// One test drive of a vehicle by a customer (CRM-22). A test drive is a thing that happened, not
/// a claim on the vehicle: several customers may drive the same in-stock vehicle, one after
/// another, and none of them holds it. Ownership is the separate customer-vehicle link, which the
/// sale creates. Rows are only ever added, so the history stays.
/// </summary>
[Table("vehicle_test_drive")]
public class VehicleTestDriveEntity : ITenantOwned
{
    [Key]
    [Column("id")]
    [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
    public long Id { get; set; }

    [Column("dealer_id")]
    public long? DealerId { get; set; }

    [Column("vehicle_id")]
    public long VehicleId { get; set; }

    [Column("customer_id")]
    public long CustomerId { get; set; }

    [Column("driven_on")]
    public DateOnly DrivenOn { get; set; }

    [Column("note")]
    [MaxLength(500)]
    public string? Note { get; set; }

    /// <summary>Username of the member who recorded the test drive.</summary>
    [Column("recorded_by")]
    [MaxLength(64)]
    public string RecordedBy { get; set; } = "";

    [Column("created_at")]
    public DateTime CreatedAt { get; set; }
}
