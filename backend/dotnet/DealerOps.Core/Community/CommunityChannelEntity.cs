using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace DealerOps.Core.Community;

/// <summary>
/// A topic channel of the platform-wide dealer community (COMM-02). Channels belong to no
/// dealership; only the platform admin creates them.
/// </summary>
[Table("community_channel")]
public class CommunityChannelEntity
{
    [Key]
    [Column("id")]
    [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
    public long Id { get; set; }

    [Column("name")]
    [MaxLength(60)]
    [Required]
    public string Name { get; set; } = "";

    [Column("description")]
    [MaxLength(200)]
    public string? Description { get; set; }

    /// <summary>
    /// The channel's fixed topics separated by '|', or null for a free-text channel (COMM-10).
    /// Every post in a channel with topics names one of them.
    /// </summary>
    [Column("topics")]
    [MaxLength(255)]
    public string? Topics { get; set; }

    /// <summary>The topics as a list, empty for a free-text channel.</summary>
    public List<string> TopicList() =>
        Topics == null ? [] : Topics.Split('|', StringSplitOptions.RemoveEmptyEntries).ToList();

    [Column("created_by")]
    [MaxLength(64)]
    [Required]
    public string CreatedBy { get; set; } = "";

    [Column("created_at")]
    public DateTime CreatedAt { get; set; }
}
