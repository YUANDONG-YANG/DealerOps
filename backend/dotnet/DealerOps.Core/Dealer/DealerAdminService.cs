using System.Text.RegularExpressions;
using DealerOps.Core.Audit;
using DealerOps.Core.Common;
using DealerOps.Core.Common.Exceptions;
using DealerOps.Core.Common.Tenant;
using DealerOps.Core.Data;
using DealerOps.Core.Dealer.Dto;

namespace DealerOps.Core.Dealer;

/// <summary>
/// Dealership records: the platform admin creates, edits, deactivates and soft-deletes any dealership, and the
/// dealership owner edits their own dealership's profile (AUTH-27). Every change writes a DEALER audit row.
/// </summary>
public class DealerAdminService
{
    // CRA business number with the RT (GST/HST) program account, spaces and hyphens removed: 123456789RT0001.
    private static readonly Regex HstPattern = new(@"^\d{9}RT\d{4}$", RegexOptions.Compiled);

    /// <summary>The admin-only registration details of a create or an admin edit (DLR-01–DLR-05).</summary>
    private sealed record AdminDetails(
        string? DealerNumber, string? HstNumber, string? MailingAddress, int? EmployeeCount, string? AdminNotes);

    private readonly AppDbContext _db;
    private readonly IAuditService _audit;
    private readonly ILogger<DealerAdminService> _logger;

    public DealerAdminService(AppDbContext db, IAuditService audit, ILogger<DealerAdminService> logger)
    {
        _db = db;
        _audit = audit;
        _logger = logger;
    }

    /// <summary>
    /// Admin dealership list, newest first. <paramref name="q"/> matches the legal name or, when it
    /// holds at least three digits, the contact phone compared digits only (DLR-07), so
    /// "(416) 555-0100" and "4165550100" find the same dealership.
    /// </summary>
    public PageResponse<AdminDealerResponse> List(string? q, int page, int size)
    {
        TenantGuard.RequireAdmin();
        var p = Paging.ClampPage(page);
        var s = Paging.ClampSize(size);
        var query = _db.Dealers.Where(d => d.DeletedAt == null);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim();
            var digits = new string(term.Where(char.IsDigit).ToArray());
            // Phones are compared digits only: the common separators (spaces, hyphens, brackets, plus
            // and dots) are removed in SQL before the match.
            query = digits.Length >= 3
                ? query.Where(d => d.LegalName.Contains(term)
                                   || d.ContactPhone.Replace(" ", "").Replace("-", "").Replace("(", "")
                                       .Replace(")", "").Replace("+", "").Replace(".", "").Contains(digits))
                : query.Where(d => d.LegalName.Contains(term));
        }

        var total = query.LongCount();
        var items = query.OrderByDescending(d => d.CreatedAt).ThenByDescending(d => d.Id)
            .Skip(p * s).Take(s).ToList().Select(ToAdminResponse).ToList();
        _logger.LogDebug("Dealer list q={HasQuery} page={Page} total={Total}", q != null, p, total);
        return new PageResponse<AdminDealerResponse>(items, p, s, total);
    }

    /// <summary>
    /// The admin creates an active dealership with its registration details and records them in the
    /// audit row. The HST number is stored without spaces; a dealer number already used by another
    /// dealership that is not deleted is 409 DUP_DEALER_NUMBER.
    /// </summary>
    public AdminDealerResponse Create(CreateDealerRequest body)
    {
        TenantGuard.RequireAdmin();
        var details = NormalizeDetails(new AdminDetails(body.DealerNumber, body.HstNumber, body.MailingAddress,
            body.EmployeeCount, body.AdminNotes), null);
        var dealer = new DealerEntity
        {
            LegalName = body.LegalName.Trim(),
            ContactPhone = body.ContactPhone.Trim(),
            ContactEmail = body.ContactEmail.Trim(),
            ContactAddress = body.ContactAddress.Trim(),
            DealerNumber = details.DealerNumber,
            HstNumber = details.HstNumber,
            MailingAddress = details.MailingAddress,
            EmployeeCount = details.EmployeeCount,
            AdminNotes = details.AdminNotes,
            Active = true
        };
        using var tx = _db.Database.BeginTransaction();
        _db.Dealers.Add(dealer);
        _db.SaveChanges();
        _audit.Record("DEALER", dealer.Id, "CREATE", dealer.Id, TenantContext.ActorUsername(),
            new Dictionary<string, object>
            {
                ["legalName"] = dealer.LegalName,
                ["contactPhone"] = dealer.ContactPhone,
                ["contactEmail"] = dealer.ContactEmail,
                ["contactAddress"] = dealer.ContactAddress,
                ["dealerNumber"] = dealer.DealerNumber!,
                ["hstNumber"] = dealer.HstNumber!,
                ["mailingAddress"] = dealer.MailingAddress!,
                ["employeeCount"] = (object?)dealer.EmployeeCount ?? "",
                ["adminNotes"] = dealer.AdminNotes != null
            });
        _db.SaveChanges();
        tx.Commit();
        _logger.LogInformation("Dealer created dealerId={DealerId} by {Actor}", dealer.Id, TenantContext.ActorUsername());
        return ToAdminResponse(dealer);
    }

    /// <summary>One dealership for the admin.</summary>
    public AdminDealerResponse Get(long id)
    {
        TenantGuard.RequireAdmin();
        return ToAdminResponse(Load(id));
    }

    /// <summary>
    /// The admin edits a dealership's profile, registration details and active status; inactive
    /// deactivates it. A registration field that is already stored cannot be cleared, but a
    /// dealership created before those fields existed may be saved with them still blank.
    /// </summary>
    public AdminDealerResponse Patch(long id, PatchDealerRequest body)
    {
        TenantGuard.RequireAdmin();
        var dealer = Load(id);
        var details = NormalizeDetails(new AdminDetails(body.DealerNumber, body.HstNumber, body.MailingAddress,
            body.EmployeeCount, body.AdminNotes), dealer);
        ApplyProfile(dealer, body.Version, body.LegalName, body.ContactPhone, body.ContactEmail,
            body.ContactAddress, body.LogoDataUrl, body.Active, details);
        return ToAdminResponse(dealer);
    }

    /// <summary>The caller's own dealership, for its owner's profile form (AUTH-27).</summary>
    public DealerResponse GetOwn() => ToResponse(Load(TenantGuard.RequireOwner().TenantDealerId!.Value));

    /// <summary>
    /// The owner edits their own dealership's profile (AUTH-27). Active status stays with the admin.
    /// The profile feeds the ad compliance check, the bill of sale and the buyer site.
    /// </summary>
    public DealerResponse PatchOwn(PatchDealerProfileRequest body)
    {
        var dealer = Load(TenantGuard.RequireOwner().TenantDealerId!.Value);
        ApplyProfile(dealer, body.Version, body.LegalName, body.ContactPhone, body.ContactEmail,
            body.ContactAddress, body.LogoDataUrl, null, null);
        return ToResponse(dealer);
    }

    /// <summary>
    /// Applies a profile edit, records the DEALER UPDATE audit row and saves both together (AUD-07).
    /// Every changed field carries its old value in previous. The logo is recorded only as a flag (whether
    /// one is set); the image itself is never copied. Admin notes are recorded the same way. A null active or details leaves them unchanged.
    /// </summary>
    private void ApplyProfile(DealerEntity dealer, int version, string legalName, string contactPhone,
        string contactEmail, string contactAddress, string? logoDataUrl, bool? active, AdminDetails? details)
    {
        if (version != dealer.Version)
            throw new ApiException(ErrorCode.VersionConflict, "Version conflict.");

        var changed = new Dictionary<string, object>();
        var previous = new Dictionary<string, object?>();
        if (dealer.LegalName != legalName)
        {
            changed["legalName"] = legalName;
            previous["legalName"] = dealer.LegalName;
        }
        if (dealer.ContactPhone != contactPhone)
        {
            changed["contactPhone"] = contactPhone;
            previous["contactPhone"] = dealer.ContactPhone;
        }
        if (dealer.ContactEmail != contactEmail)
        {
            changed["contactEmail"] = contactEmail;
            previous["contactEmail"] = dealer.ContactEmail;
        }
        if (dealer.ContactAddress != contactAddress)
        {
            changed["contactAddress"] = contactAddress;
            previous["contactAddress"] = dealer.ContactAddress;
        }
        if (dealer.LogoDataUrl != logoDataUrl)
        {
            changed["logo"] = logoDataUrl != null;
            previous["logo"] = dealer.LogoDataUrl != null;
        }
        if (active != null && dealer.Active != active.Value)
        {
            changed["active"] = active.Value;
            previous["active"] = dealer.Active;
        }
        if (details != null)
        {
            Track(changed, previous, "dealerNumber", dealer.DealerNumber, details.DealerNumber);
            Track(changed, previous, "hstNumber", dealer.HstNumber, details.HstNumber);
            Track(changed, previous, "mailingAddress", dealer.MailingAddress, details.MailingAddress);
            Track(changed, previous, "employeeCount", dealer.EmployeeCount, details.EmployeeCount);
            // The dealership's own audit log shows DEALER rows, so admin notes are recorded only as a
            // flag (whether any are set), like the logo.
            if (dealer.AdminNotes != details.AdminNotes)
            {
                changed["adminNotes"] = details.AdminNotes != null;
                previous["adminNotes"] = dealer.AdminNotes != null;
            }
            dealer.DealerNumber = details.DealerNumber;
            dealer.HstNumber = details.HstNumber;
            dealer.MailingAddress = details.MailingAddress;
            dealer.EmployeeCount = details.EmployeeCount;
            dealer.AdminNotes = details.AdminNotes;
        }

        dealer.LegalName = legalName;
        dealer.ContactPhone = contactPhone;
        dealer.ContactEmail = contactEmail;
        dealer.ContactAddress = contactAddress;
        dealer.LogoDataUrl = logoDataUrl;
        if (active != null) dealer.Active = active.Value;

        _audit.Record("DEALER", dealer.Id, "UPDATE", dealer.Id, TenantContext.ActorUsername(), changed, previous);
        _db.SaveChanges();
        _logger.LogInformation("Dealer updated dealerId={DealerId} fields={Fields} by {Actor}",
            dealer.Id, string.Join(",", changed.Keys), TenantContext.ActorUsername());
    }

    /// <summary>
    /// The admin soft-deletes a dealership (A5): it gets <c>deleted_at</c>, becomes inactive and
    /// leaves the admin list, the public shop and sign-in tenancy. Every active member is unbound
    /// with the same soft unbind as Members > Unbind, and pending join requests to it are cleared.
    /// Vehicles, sales, customers and audit rows stay for history. The UI confirms by typed name.
    /// </summary>
    public void Delete(long id)
    {
        TenantGuard.RequireAdmin();
        var dealer = Load(id);
        var actor = TenantContext.ActorUsername();
        using var tx = _db.Database.BeginTransaction();

        var memberships = _db.Memberships.Where(m => m.DealerId == id && m.Active).ToList();
        var usernames = memberships.Select(m => m.Username).ToList();
        var users = _db.AppUsers.Where(u => usernames.Contains(u.Username) || u.RequestedDealerId == id).ToList();
        foreach (var membership in memberships)
        {
            membership.Active = false;
            _audit.Record("MEMBERSHIP", membership.Id, "UPDATE", id, actor,
                new Dictionary<string, object> { ["username"] = membership.Username, ["unbound"] = true },
                new Dictionary<string, object?> { ["unbound"] = false });
        }
        foreach (var user in users)
        {
            if (user.DealerId == id) user.DealerId = null;
            if (user.RequestedDealerId == id) user.RequestedDealerId = null;
        }

        var wasActive = dealer.Active;
        dealer.Active = false;
        dealer.DeletedAt = DateTime.UtcNow;
        _audit.Record("DEALER", dealer.Id, "DELETE", dealer.Id, actor,
            new Dictionary<string, object>
            {
                ["legalName"] = dealer.LegalName, ["deleted"] = true, ["unboundMembers"] = memberships.Count
            },
            new Dictionary<string, object?> { ["active"] = wasActive, ["deleted"] = false });
        _db.SaveChanges();
        tx.Commit();
        _logger.LogInformation("Dealer deleted dealerId={DealerId} unboundMembers={Count} by {Actor}",
            dealer.Id, memberships.Count, actor);
    }

    private static void Track<T>(Dictionary<string, object> changed, Dictionary<string, object?> previous,
        string field, T stored, T next)
    {
        if (Equals(stored, next)) return;
        changed[field] = (object?)next ?? "";
        previous[field] = stored;
    }

    /// <summary>
    /// Trims the registration details (blank becomes null), normalizes the HST number and checks it,
    /// refuses to clear a stored dealer number, HST number or mailing address (<paramref name="stored"/>
    /// is null on create, where the DTO already requires them) and enforces dealer-number uniqueness.
    /// </summary>
    private AdminDetails NormalizeDetails(AdminDetails input, DealerEntity? stored)
    {
        static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
        var hst = Clean(input.HstNumber) is { } raw ? Regex.Replace(raw, @"[\s-]", "").ToUpperInvariant() : null;
        var details = new AdminDetails(Clean(input.DealerNumber), hst, Clean(input.MailingAddress),
            input.EmployeeCount, Clean(input.AdminNotes));

        var fieldErrors = new Dictionary<string, string>();
        if (hst != null && !HstPattern.IsMatch(hst))
            fieldErrors["hstNumber"] = "Enter a valid HST number (123456789 RT 0001).";
        if (stored != null)
        {
            if (stored.DealerNumber != null && details.DealerNumber == null) fieldErrors["dealerNumber"] = "Must not be blank.";
            if (stored.HstNumber != null && details.HstNumber == null) fieldErrors["hstNumber"] = "Must not be blank.";
            if (stored.MailingAddress != null && details.MailingAddress == null) fieldErrors["mailingAddress"] = "Must not be blank.";
        }
        if (fieldErrors.Count > 0)
        {
            _logger.LogWarning("Dealer registration details rejected dealerId={DealerId} fields={Fields} by {Actor}",
                stored?.Id, string.Join(",", fieldErrors.Keys), TenantContext.ActorUsername());
            throw new ApiException(ErrorCode.Validation, "Validation failed.", fieldErrors);
        }

        var selfId = stored?.Id ?? 0;
        if (details.DealerNumber != null && details.DealerNumber != stored?.DealerNumber
            && _db.Dealers.Any(d => d.DeletedAt == null && d.DealerNumber == details.DealerNumber && d.Id != selfId))
        {
            _logger.LogWarning("Dealer number already in use dealerId={DealerId} by {Actor}",
                stored?.Id, TenantContext.ActorUsername());
            throw new ApiException(ErrorCode.DupDealerNumber, "Another dealership already uses this dealer number.",
                new Dictionary<string, string> { ["dealerNumber"] = "Another dealership already uses this dealer number." });
        }
        return details;
    }

    private DealerEntity Load(long id) =>
        _db.Dealers.FirstOrDefault(d => d.Id == id && d.DeletedAt == null)
        ?? throw new ApiException(ErrorCode.NotFound, "Not found");

    private long StaffCount(long dealerId) => _db.Memberships.LongCount(m => m.DealerId == dealerId && m.Active);

    private DealerResponse ToResponse(DealerEntity dealer) => new(
        dealer.Id, dealer.LegalName, dealer.ContactPhone, dealer.ContactEmail,
        dealer.ContactAddress, dealer.LogoDataUrl, dealer.Active, StaffCount(dealer.Id), dealer.Version);

    private AdminDealerResponse ToAdminResponse(DealerEntity dealer)
    {
        var staffCount = StaffCount(dealer.Id);
        var attachmentCount = _db.DealerAttachments.Count(a => a.DealerId == dealer.Id && a.DeletedAt == null);
        return new AdminDealerResponse(
            dealer.Id, dealer.LegalName, dealer.ContactPhone, dealer.ContactEmail,
            dealer.ContactAddress, dealer.LogoDataUrl, dealer.Active, staffCount, dealer.Version,
            dealer.DealerNumber, dealer.HstNumber, dealer.MailingAddress, dealer.EmployeeCount,
            dealer.AdminNotes, attachmentCount);
    }

}
