using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace DealerOps.Core.Compliance;

/// <summary>
/// An ad rule the platform admin adds (AD-18): the ad title and body must contain at least one of
/// the phrases (MUST_CONTAIN) or none of them (MUST_NOT_CONTAIN). A null ad kind applies to every ad.
/// Phrases are stored one per line.
/// </summary>
[Table("compliance_custom_rule")]
public class CustomRuleEntity
{
    public const string MustContain = "MUST_CONTAIN";
    public const string MustNotContain = "MUST_NOT_CONTAIN";

    [Key]
    [Column("id")]
    [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
    public long Id { get; set; }

    [Column("name")]
    [MaxLength(120)]
    public string Name { get; set; } = "";

    [Column("match_type")]
    [MaxLength(16)]
    public string MatchType { get; set; } = MustContain;

    [Column("phrases")]
    [MaxLength(2100)]
    public string Phrases { get; set; } = "";

    [Column("ad_kind")]
    [MaxLength(16)]
    public string? AdKind { get; set; }

    [Column("severity")]
    [MaxLength(16)]
    public string Severity { get; set; } = "REVIEW";

    [Column("message")]
    [MaxLength(500)]
    public string Message { get; set; } = "";

    [Column("enabled")]
    public bool Enabled { get; set; } = true;

    [Column("updated_at")]
    public DateTime UpdatedAt { get; set; }

    [Column("updated_by")]
    [MaxLength(64)]
    public string UpdatedBy { get; set; } = "";

    /// <summary>The rule id shown in findings and the rule list.</summary>
    [NotMapped]
    public string RuleId => $"CUSTOM_{Id}";

    [NotMapped]
    public IReadOnlyList<string> PhraseList => Phrases.Split('\n', StringSplitOptions.RemoveEmptyEntries);
}
