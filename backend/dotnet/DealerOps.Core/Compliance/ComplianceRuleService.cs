using DealerOps.Core.Audit;
using DealerOps.Core.Common.Exceptions;
using DealerOps.Core.Common.Tenant;
using DealerOps.Core.Data;
using DealerOps.Core.Listing;
using Microsoft.EntityFrameworkCore;

namespace DealerOps.Core.Compliance;

/// <summary>
/// Platform-admin editor for ad compliance rules: overrides of the built-in rules (AD-15) and rules
/// the admin adds (AD-18). Every saved edit is platform configuration, so it is audited
/// (RULE_OVERRIDE or CUSTOM_RULE) and invalidates every prior ad check.
/// </summary>
public class ComplianceRuleService
{
    // Severity matches what OmvicRuleEngine raises. The message is a summary for the editor: the
    // engine words some findings more specifically, and that wording stays unless an admin replaces it.
    private static readonly IReadOnlyDictionary<string, (string Severity, string Message)> Defaults =
        new Dictionary<string, (string, string)>(StringComparer.Ordinal)
        {
            ["PRICE_MISSING"] = ("BLOCK", "Advertised price not found in the ad body."),
            ["DEALER_NAME_MISSING"] = ("BLOCK", "Dealership legal name is missing from the ad."),
            ["DEALER_CONTACT_MISSING"] = ("BLOCK", "Dealership contact details are missing from the ad."),
            ["DEALER_CONTACT_INCOMPLETE"] = ("REVIEW", "Dealership contact details look incomplete."),
            ["YEAR_NOT_IN_COPY"] = ("REVIEW", "Model year is not present in the ad copy."),
            ["YEAR_NEW_USED_CONTRADICTION"] = ("REVIEW", "Copy implies new while the model year is older."),
            ["CONDITION_UNDISCLOSED"] = ("BLOCK", "Vehicle condition is not disclosed."),
            ["CONDITION_MISMATCH"] = ("BLOCK", "Vehicle condition in the ad does not match the vehicle record."),
            ["CERTIFIED_NOT_IN_COPY"] = ("REVIEW", "Certification is not supported by the vehicle record."),
            ["NEW_USED_NOT_STATED"] = ("REVIEW", "New or used status is not stated."),
            ["PRIOR_USE_UNCLEAR"] = ("REVIEW", "Prior use may need disclosure."),
            ["WARRANTY_CLAIM_NEEDS_REVIEW"] = ("REVIEW", "Warranty claim needs review."),
            ["WARRANTY_TERMS_MISSING"] = ("REVIEW", "Extended warranty terms are missing."),
            ["FINANCE_APR_MISSING"] = ("BLOCK", "Finance APR is missing."),
            ["FINANCE_APR_PROXIMITY"] = ("REVIEW", "Finance APR may not be clearly associated with the offer."),
            ["FINANCE_TERM_MISSING"] = ("REVIEW", "Finance term is missing."),
            ["FINANCE_CASH_PRICE_MISSING"] = ("BLOCK", "Cash price is missing from the finance ad."),
            ["LEASE_STATEMENT_MISSING"] = ("BLOCK", "Required lease statement is missing."),
            ["LEASE_RENT_MISSING"] = ("REVIEW", "Lease rent is missing."),
            ["LEASE_TERM_MISSING"] = ("REVIEW", "Lease term is missing."),
            ["LEASE_DOWN_MISSING"] = ("REVIEW", "Lease down payment disclosure is missing."),
            ["LEASE_APR_MISSING"] = ("BLOCK", "Lease APR is missing."),
            ["LEASE_ALLOWANCE_UNSTATED"] = ("REVIEW", "Annual kilometre allowance is not stated."),
            ["LEASE_ALLOWANCE_NOT_IN_COPY"] = ("REVIEW", "Annual kilometre allowance is not present in the ad."),
            ["LEASE_ALLOWANCE_MISMATCH"] = ("REVIEW", "Annual kilometre allowance in the ad differs from the salesperson checklist."),
            ["LEASE_EXCESS_KM_MISSING"] = ("BLOCK", "Excess kilometre fees are missing.")
        };

    private readonly AppDbContext _db;
    private readonly IAuditService _audit;
    private readonly ILogger<ComplianceRuleService> _logger;

    public ComplianceRuleService(AppDbContext db, IAuditService audit, ILogger<ComplianceRuleService> logger)
    {
        _db = db;
        _audit = audit;
        _logger = logger;
    }

    /// <summary>Lists every known rule with its effective enabled flag, severity and message.</summary>
    public IReadOnlyList<Dto.RuleOverrideResponse> List()
    {
        RequireAdmin();
        var saved = _db.RuleOverrides.AsNoTracking().ToDictionary(x => x.RuleId, StringComparer.Ordinal);
        var custom = _db.CustomRules.AsNoTracking().OrderBy(r => r.Id).AsEnumerable().Select(ToResponse);
        return Defaults.Select(pair => ToResponse(pair.Key, saved.GetValueOrDefault(pair.Key))).Concat(custom).ToList();
    }

    /// <summary>
    /// Saves an admin's override for one rule and bumps every listing's content version. The audit row
    /// (CREATE for the first override of a rule, UPDATE afterwards, including a reset to defaults) is
    /// written in the same transaction and carries the changed effective values, new and previous.
    /// </summary>
    public Dto.RuleOverrideResponse Update(string ruleId, Dto.UpdateRuleOverrideRequest request)
    {
        RequireAdmin();
        if (!Defaults.ContainsKey(ruleId)) throw new ApiException(ErrorCode.NotFound, "Unknown compliance rule.");
        var severity = string.IsNullOrWhiteSpace(request.Severity) ? null : request.Severity.Trim().ToUpperInvariant();
        if (severity is not null and not ("BLOCK" or "REVIEW"))
            throw new ApiException(ErrorCode.Validation, "Severity must be BLOCK or REVIEW.");
        var message = string.IsNullOrWhiteSpace(request.Message) ? null : request.Message.Trim();
        if (message?.Length > 500) throw new ApiException(ErrorCode.Validation, "Message must be 500 characters or fewer.");

        var row = _db.RuleOverrides.FirstOrDefault(x => x.RuleId == ruleId);
        var action = row == null ? "CREATE" : "UPDATE";
        var before = ToResponse(ruleId, row);
        if (row == null)
        {
            row = new RuleOverrideEntity { RuleId = ruleId };
            _db.RuleOverrides.Add(row);
        }
        // A value equal to the default is not stored, so the engine's own severity and its
        // finding-specific wording keep applying when an admin only toggles or re-saves a rule.
        var baseline = Defaults[ruleId];
        var admin = TenantContext.ActorUsername();
        row.Enabled = request.Enabled;
        row.Severity = severity == baseline.Severity ? null : severity;
        row.Message = message == baseline.Message ? null : message;
        row.UpdatedAt = DateTime.UtcNow;
        row.UpdatedBy = admin;

        // The key is a string rule id, so the audit entity id is 0 and the rule id goes in the summary.
        var after = ToResponse(ruleId, row);
        var changed = new Dictionary<string, object> { ["ruleId"] = ruleId };
        var previous = new Dictionary<string, object?>();
        if (after.Enabled != before.Enabled) { changed["enabled"] = after.Enabled; previous["enabled"] = before.Enabled; }
        if (after.Severity != before.Severity) { changed["severity"] = after.Severity; previous["severity"] = before.Severity; }
        if (after.Message != before.Message) { changed["message"] = after.Message; previous["message"] = before.Message; }
        _audit.Record("RULE_OVERRIDE", 0, action, null, admin, changed, previous);

        using var tx = _db.Database.BeginTransaction();
        SaveAndInvalidateChecks();
        tx.Commit();
        _logger.LogInformation("Compliance rule override {Action} ruleId={RuleId} by {Actor}", action, ruleId, admin);
        return after;
    }

    /// <summary>
    /// Adds an admin-defined rule (AD-18), audited as CUSTOM_RULE CREATE, and invalidates every prior check.
    /// </summary>
    public Dto.RuleOverrideResponse CreateCustom(Dto.CustomRuleRequest request)
    {
        RequireAdmin();
        var row = new CustomRuleEntity();
        ApplyCustom(row, request);
        _db.CustomRules.Add(row);
        // The rule id comes from the identity column, so the row is saved before the audit names it.
        using var tx = _db.Database.BeginTransaction();
        _db.SaveChanges();
        _audit.Record("CUSTOM_RULE", row.Id, "CREATE", null, row.UpdatedBy, CustomAudit(row));
        SaveAndInvalidateChecks();
        tx.Commit();
        _logger.LogInformation("Custom compliance rule created ruleId={RuleId} by {Actor}", row.RuleId, row.UpdatedBy);
        return ToResponse(row);
    }

    /// <summary>Replaces an admin-defined rule; audited as CUSTOM_RULE UPDATE with the previous values.</summary>
    public Dto.RuleOverrideResponse UpdateCustom(long id, Dto.CustomRuleRequest request)
    {
        RequireAdmin();
        var row = LoadCustom(id);
        var before = CustomAudit(row);
        ApplyCustom(row, request);
        var after = CustomAudit(row);
        var changed = after.Where(pair => !Equals(before[pair.Key], pair.Value))
            .ToDictionary(pair => pair.Key, pair => pair.Value);
        var previous = changed.Keys.ToDictionary(key => key, key => (object?)before[key]);
        changed["ruleId"] = row.RuleId;
        _audit.Record("CUSTOM_RULE", row.Id, "UPDATE", null, row.UpdatedBy, changed, previous);
        using var tx = _db.Database.BeginTransaction();
        SaveAndInvalidateChecks();
        tx.Commit();
        _logger.LogInformation("Custom compliance rule updated ruleId={RuleId} fields={Fields} by {Actor}",
            row.RuleId, string.Join(",", previous.Keys), row.UpdatedBy);
        return ToResponse(row);
    }

    /// <summary>Removes an admin-defined rule; built-in rules can only be disabled. Audited as CUSTOM_RULE DELETE.</summary>
    public void DeleteCustom(long id)
    {
        RequireAdmin();
        var row = LoadCustom(id);
        var admin = TenantContext.ActorUsername();
        _db.CustomRules.Remove(row);
        _audit.Record("CUSTOM_RULE", row.Id, "DELETE", null, admin,
            new Dictionary<string, object> { ["ruleId"] = row.RuleId, ["name"] = row.Name, ["deleted"] = true },
            new Dictionary<string, object?> { ["deleted"] = false });
        using var tx = _db.Database.BeginTransaction();
        SaveAndInvalidateChecks();
        tx.Commit();
        _logger.LogInformation("Custom compliance rule deleted ruleId={RuleId} by {Actor}", row.RuleId, admin);
    }

    /// <summary>
    /// Findings of the enabled admin-defined rules for an ad of <paramref name="adKind"/> (wire value).
    /// Matching is case-insensitive on the title and body. MUST_CONTAIN fails when no phrase appears;
    /// MUST_NOT_CONTAIN fails when any phrase appears.
    /// </summary>
    public List<Dto.RuleFinding> CustomFindings(string adKind, string? title, string? body)
    {
        var text = $"{title}\n{body}";
        return _db.CustomRules.AsNoTracking()
            .Where(r => r.Enabled && (r.AdKind == null || r.AdKind == adKind))
            .OrderBy(r => r.Id).AsEnumerable()
            .Where(r =>
            {
                var found = r.PhraseList.Any(phrase => text.Contains(phrase, StringComparison.OrdinalIgnoreCase));
                return r.MatchType == CustomRuleEntity.MustContain ? !found : found;
            })
            .Select(r => new Dto.RuleFinding(r.RuleId, r.Severity, false, r.Message))
            .ToList();
    }

    /// <summary>Returns the stored overrides keyed by rule id, for the compliance engine.</summary>
    public IReadOnlyDictionary<string, RuleOverrideEntity> Overrides() =>
        _db.RuleOverrides.AsNoTracking().ToDictionary(x => x.RuleId, StringComparer.Ordinal);

    private static Dto.RuleOverrideResponse ToResponse(string id, RuleOverrideEntity? row)
    {
        var baseline = Defaults[id];
        return new Dto.RuleOverrideResponse(id, row?.Enabled ?? true,
            row?.Severity ?? baseline.Severity, row?.Message ?? baseline.Message,
            row?.UpdatedBy ?? "", row?.UpdatedAt);
    }

    // A changed rule set invalidates every prior check, so ads must be rechecked before Ready/export.
    // Only the content version moves: a bulk update leaves each listing's edit version alone, so
    // an ad page that is already open can still run its check instead of hitting VERSION_CONFLICT.
    // Callers wrap this in their transaction together with the audit row.
    private void SaveAndInvalidateChecks()
    {
        _db.SaveChanges();
        _db.Listings.IgnoreQueryFilters()
            .ExecuteUpdate(s => s.SetProperty(l => l.ContentVersion, l => l.ContentVersion + 1));
    }

    private CustomRuleEntity LoadCustom(long id) =>
        _db.CustomRules.FirstOrDefault(r => r.Id == id)
        ?? throw new ApiException(ErrorCode.NotFound, "Unknown compliance rule.");

    /// <summary>Validates and copies a custom rule request onto the row; every problem is a field error.</summary>
    private void ApplyCustom(CustomRuleEntity row, Dto.CustomRuleRequest request)
    {
        var errors = new Dictionary<string, string>();
        var name = request.Name?.Trim() ?? "";
        if (name.Length == 0) errors["name"] = "Must not be blank.";
        else if (name.Length > 120) errors["name"] = "At most 120 characters.";
        var matchType = request.MatchType?.Trim().ToUpperInvariant();
        if (matchType is not (CustomRuleEntity.MustContain or CustomRuleEntity.MustNotContain))
            errors["matchType"] = "Match type must be MUST_CONTAIN or MUST_NOT_CONTAIN.";
        var phrases = (request.Phrases ?? [])
            .Select(p => p?.Trim() ?? "").Where(p => p.Length > 0)
            .Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if (phrases.Count == 0) errors["phrases"] = "Enter at least one phrase.";
        else if (phrases.Count > 20) errors["phrases"] = "At most 20 phrases.";
        else if (phrases.Any(p => p.Length > 100)) errors["phrases"] = "Each phrase can have at most 100 characters.";
        var adKind = string.IsNullOrWhiteSpace(request.AdKind) ? null : request.AdKind.Trim().ToUpperInvariant();
        if (adKind is not (null or "CASH" or "FINANCE" or "LEASE"))
            errors["adKind"] = "Ad type must be CASH, FINANCE or LEASE, or empty for every ad.";
        var severity = request.Severity?.Trim().ToUpperInvariant();
        if (severity is not ("BLOCK" or "REVIEW")) errors["severity"] = "Severity must be BLOCK or REVIEW.";
        var message = request.Message?.Trim() ?? "";
        if (message.Length == 0) errors["message"] = "Must not be blank.";
        else if (message.Length > 500) errors["message"] = "Message must be 500 characters or fewer.";
        if (errors.Count > 0)
        {
            _logger.LogWarning("Custom compliance rule rejected ruleId={RuleId} fields={Fields} by {Actor}",
                row.Id == 0 ? "new" : row.RuleId, string.Join(",", errors.Keys), TenantContext.ActorUsername());
            throw new ApiException(ErrorCode.Validation, "Validation failed.", errors);
        }

        row.Name = name;
        row.MatchType = matchType!;
        row.Phrases = string.Join('\n', phrases);
        row.AdKind = adKind;
        row.Severity = severity!;
        row.Message = message;
        row.Enabled = request.Enabled;
        row.UpdatedAt = DateTime.UtcNow;
        row.UpdatedBy = TenantContext.ActorUsername();
    }

    private static Dictionary<string, object> CustomAudit(CustomRuleEntity row) => new()
    {
        ["name"] = row.Name, ["matchType"] = row.MatchType, ["phrases"] = row.Phrases.Replace('\n', '|'),
        ["adKind"] = row.AdKind ?? "ALL", ["severity"] = row.Severity, ["message"] = row.Message,
        ["enabled"] = row.Enabled
    };

    private static Dto.RuleOverrideResponse ToResponse(CustomRuleEntity row) => new(
        row.RuleId, row.Enabled, row.Severity, row.Message, row.UpdatedBy, row.UpdatedAt,
        true, row.Name, row.MatchType, row.PhraseList, row.AdKind);

    private static void RequireAdmin()
    {
        if (TenantContext.Get()?.Role?.Value != "Platform.Admin")
            throw new ApiException(ErrorCode.Forbidden, "Platform admin access is required.");
    }
}
