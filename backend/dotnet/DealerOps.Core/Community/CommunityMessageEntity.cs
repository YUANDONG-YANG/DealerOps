using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace DealerOps.Core.Community;

/// <summary>
/// A message in a community channel (COMM-03). The author's display name, dealership name and
/// dealership role are stored as they were when the message was posted, so a later rename, role
/// change or move to another dealership never rewrites what others read. A deleted message keeps
/// its row with <see cref="DeletedAt"/> set and is no longer listed.
/// </summary>
[Table("community_message")]
public class CommunityMessageEntity
{
    [Key]
    [Column("id")]
    [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
    public long Id { get; set; }

    [Column("channel_id")]
    public long ChannelId { get; set; }

    /// <summary>The top-level message this one replies to, or null for a top-level message (COMM-11).</summary>
    [Column("parent_id")]
    public long? ParentId { get; set; }

    /// <summary>The reply this one answers inside its thread, or null when it answers the top-level message (COMM-11).</summary>
    [Column("reply_to_id")]
    public long? ReplyToId { get; set; }

    /// <summary>The answered reply's author display name, stored when this reply is posted.</summary>
    [Column("reply_to_name")]
    [MaxLength(120)]
    public string? ReplyToName { get; set; }

    [Column("author_username")]
    [MaxLength(64)]
    [Required]
    public string AuthorUsername { get; set; } = "";

    [Column("author_display_name")]
    [MaxLength(120)]
    [Required]
    public string AuthorDisplayName { get; set; } = "";

    [Column("dealer_id")]
    public long DealerId { get; set; }

    [Column("dealer_name")]
    [MaxLength(255)]
    [Required]
    public string DealerName { get; set; } = "";

    [Column("dealer_role")]
    [MaxLength(16)]
    [Required]
    public string DealerRole { get; set; } = "";

    /// <summary>One of the channel's topics, or null in a free-text channel (COMM-10).</summary>
    [Column("topic")]
    [MaxLength(40)]
    public string? Topic { get; set; }

    [Column("body")]
    [MaxLength(2000)]
    [Required]
    public string Body { get; set; } = "";

    [Column("created_at")]
    public DateTime CreatedAt { get; set; }

    [Column("deleted_at")]
    public DateTime? DeletedAt { get; set; }

    [Column("deleted_by")]
    [MaxLength(64)]
    public string? DeletedBy { get; set; }
}
