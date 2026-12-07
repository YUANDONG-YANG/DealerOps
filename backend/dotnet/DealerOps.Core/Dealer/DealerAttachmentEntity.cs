using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace DealerOps.Core.Dealer;

/// <summary>
/// A file the platform admin keeps on a dealership, such as its registration certificate (DLR-06).
/// Admin-only, so it carries no tenant filter. The bytes never go into audit rows or logs.
/// </summary>
[Table("dealer_attachment")]
public class DealerAttachmentEntity
{
    [Key]
    [Column("id")]
    [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
    public long Id { get; set; }

    [Column("dealer_id")]
    public long DealerId { get; set; }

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
