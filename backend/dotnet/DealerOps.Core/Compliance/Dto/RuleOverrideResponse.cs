namespace DealerOps.Core.Compliance.Dto;

/// <summary>
/// One rule in the admin catalog. Built-in rules have <c>Custom</c> false and no name, match type,
/// phrases or ad kind; admin-defined rules (AD-18) carry them.
/// </summary>
public record RuleOverrideResponse(
    string RuleId, bool Enabled, string Severity, string Message, string UpdatedBy, DateTime? UpdatedAt,
    bool Custom = false, string? Name = null, string? MatchType = null,
    IReadOnlyList<string>? Phrases = null, string? AdKind = null);

public record UpdateRuleOverrideRequest(bool Enabled, string? Severity, string? Message);

/// <summary>Creates or replaces an admin-defined rule (AD-18). <c>AdKind</c> null applies it to every ad.</summary>
public record CustomRuleRequest(
    string? Name, string? MatchType, IReadOnlyList<string>? Phrases, string? AdKind,
    string? Severity, string? Message, bool Enabled = true);
