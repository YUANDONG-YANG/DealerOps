using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using DealerOps.Core.Common.Tenant;

namespace DealerOps.Core.Customer;

/// <summary>
/// An ID document kept on a customer (CRM-18): a JPEG, PNG or PDF that only the dealership owner
/// may list, download or delete. Deleting soft-deletes through <see cref="DeletedAt"/>. The file
/// name and bytes never go into audit rows or logs.
/// </summary>
[Table("customer_attachment")]
public class CustomerAttachmentEntity : ITenantOwned
{
    [Key]
    [Column("id")]
    [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
    public long Id { get; set; }

    [Column("dealer_id")]
    public long? DealerId { get; set; }

    [Column("customer_id")]
    public long CustomerId { get; set; }

    [Column("file_name")]
    [MaxLength(255)]
    public string FileName { get; set; } = "";

    [Column("content_type")]
    [MaxLength(32)]
    public string ContentType { get; set; } = "";

    [Column("size_bytes")]
    public long SizeBytes { get; set; }

    [Column("data", TypeName = "MEDIUMBLOB")]
    public byte[] Data { get; set; } = [];

    [Column("uploaded_by")]
    [MaxLength(64)]
    public string UploadedBy { get; set; } = "";

    [Column("created_at")]
    public DateTime CreatedAt { get; set; }

    [Column("deleted_at")]
    public DateTime? DeletedAt { get; set; }
}
