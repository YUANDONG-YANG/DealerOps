using DealerOps.Core.Audit;
using DealerOps.Core.BuyerSite.Dto;
using DealerOps.Core.Common;
using DealerOps.Core.Common.Exceptions;
using DealerOps.Core.Compliance;
using DealerOps.Core.Customer;
using DealerOps.Core.Data;
using DealerOps.Core.Lead;
using DealerOps.Core.Listing;
using DealerOps.Core.Notifications;
using DealerOps.Core.Photo;
using DealerOps.Core.Vehicle;
using Microsoft.EntityFrameworkCore;

namespace DealerOps.Core.BuyerSite;

/// <summary>
/// The anonymous buyer site. Requests carry no tenant, so every query ignores the tenant filters
/// and names the dealership explicitly. A vehicle is public only while it is in stock and its ad
/// is ready with a passed, current check: the same rule that allows the TXT export (AD-13).
/// </summary>
public class BuyerSiteService
{
    /// <summary>Recorded as the author of rows the buyer site writes, so staff can tell them apart.</summary>
    public const string Actor = "buyer-site";

    /// <summary>The most vehicles one cross-dealership search returns (SHOP-11).</summary>
    public const int SearchLimit = 60;

    private readonly AppDbContext _db;
    private readonly IAuditService _audit;
    private readonly NotificationService _notifications;
    private readonly ILogger<BuyerSiteService> _logger;

    public BuyerSiteService(AppDbContext db, IAuditService audit, NotificationService notifications,
        ILogger<BuyerSiteService> logger)
    {
        _db = db;
        _audit = audit;
        _notifications = notifications;
        _logger = logger;
    }

    /// <summary>
    /// The active dealership's contact card and its publicly listed vehicles, newest first. The
    /// dealership is named by its slug, or by its numeric id for links made before slugs.
    /// </summary>
    public PublicInventory Inventory(string dealerRef)
    {
        var slugs = ActiveDealerSlugs();
        var reference = dealerRef.Trim().ToLowerInvariant();
        var dealerId = slugs.Where(s => s.Value == reference).Select(s => (long?)s.Key).FirstOrDefault()
                       ?? (long.TryParse(reference, out var id) && slugs.ContainsKey(id)
                           ? id
                           : throw new ApiException(ErrorCode.NotFound, "Not found"));
        var dealer = LoadDealer(dealerId);
        var vehicles = PublicVehicles(dealerId)
            .OrderByDescending(x => x.Vehicle.AddedOn).ThenByDescending(x => x.Vehicle.Id)
            .AsEnumerable()
            .Select(ToPublicVehicle)
            .ToList();
        return new PublicInventory(dealer.Id, slugs[dealer.Id], dealer.LegalName, dealer.ContactPhone,
            dealer.ContactEmail, dealer.ContactAddress, vehicles);
    }

    /// <summary>
    /// Publicly listed vehicles of every active dealership whose "{year} {make} {model}" contains
    /// every whitespace-separated word of <paramref name="q"/>, case-insensitive (SHOP-11), newest
    /// first, at most <see cref="SearchLimit"/>. A blank search matches nothing.
    /// </summary>
    public List<PublicVehicleMatch> Search(string? q)
    {
        var words = (q ?? "").ToLowerInvariant().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        if (words.Length == 0)
        {
            _logger.LogDebug("Buyer-site vehicle search skipped: blank query");
            return [];
        }

        var slugs = ActiveDealerSlugs();
        var activeIds = slugs.Keys.ToList();
        var rows = PublicVehicles().Where(x => activeIds.Contains(x.Vehicle.DealerId!.Value));
        foreach (var word in words)
            rows = rows.Where(x => (x.Vehicle.ModelYear.ToString() + " " + x.Vehicle.Make + " " + x.Vehicle.Model)
                .ToLower().Contains(word));
        var matches = (from x in rows
                       join d in _db.Dealers on x.Vehicle.DealerId equals d.Id
                       orderby x.Vehicle.AddedOn descending, x.Vehicle.Id descending
                       select new { Row = x, DealerId = d.Id, d.LegalName })
            .Take(SearchLimit)
            .AsEnumerable()
            .Select(m => new PublicVehicleMatch(m.DealerId, slugs[m.DealerId], m.LegalName,
                ToPublicVehicle(m.Row)))
            .ToList();
        _logger.LogDebug("Buyer-site vehicle search q={Query} words={WordCount} results={ResultCount}",
            q, words.Length, matches.Count);
        return matches;
    }

    /// <summary>
    /// The buyer-site URL name of every active dealership, keyed by dealership id
    /// (<c>/shop/{slug}</c>). Inactive dealerships have none.
    /// </summary>
    public Dictionary<long, string> ActiveDealerSlugs()
    {
        var active = _db.Dealers.AsNoTracking().Where(d => d.Active)
            .Select(d => new { d.Id, d.LegalName }).ToList();
        return Dealer.DealerSlug.Assign(active.Select(d => (d.Id, d.LegalName)));
    }

    /// <summary>
    /// The active dealership's logo, decoded from the data URL the profile stores (PNG, JPEG or
    /// WebP, validated on save).
    /// </summary>
    public (byte[] Data, string ContentType) Logo(long dealerId)
    {
        var logo = LoadDealer(dealerId).LogoDataUrl;
        var comma = logo?.IndexOf(',') ?? -1;
        if (logo == null || !logo.StartsWith("data:") || comma < 0)
            throw new ApiException(ErrorCode.NotFound, "Not found");
        var contentType = logo[5..comma].Replace(";base64", "");
        return (Convert.FromBase64String(logo[(comma + 1)..]), contentType);
    }

    /// <summary>The vehicle's first photo, enhanced when an enhancement exists.</summary>
    public (byte[] Data, string ContentType) Photo(long dealerId, long vehicleId)
    {
        LoadDealer(dealerId);
        RequirePublicVehicle(dealerId, vehicleId);
        var photo = _db.VehiclePhotos.IgnoreQueryFilters().AsNoTracking()
                        .Where(p => p.VehicleId == vehicleId && p.DealerId == dealerId && p.DeletedAt == null)
                        .OrderBy(p => p.Id)
                        .FirstOrDefault()
                    ?? throw new ApiException(ErrorCode.NotFound, "Not found");
        return photo.EnhancedData != null
            ? (photo.EnhancedData, VehiclePhotoService.EnhancedContentType)
            : (photo.OriginalData, photo.ContentType);
    }

    /// <summary>
    /// Files the inquiry on the vehicle. The buyer is matched to an existing active customer of the
    /// dealership only when BOTH the phone (compared digits only) and the name (trimmed,
    /// case-insensitive) match, so people who share a household phone keep separate profiles; the
    /// most recently updated match wins. Otherwise a customer is created. When that customer already has
    /// an open lead on the vehicle the inquiry is added to it as a note (CR-051); otherwise a NEW
    /// lead due for follow-up today is created with it as the first note. Only a new lead posts a
    /// <c>BUYER_INQUIRY</c> inbox message to every member, because that message is resolved when the
    /// lead gets an owner or leaves NEW and a note on an already taken lead has nothing to resolve.
    /// </summary>
    public void Inquire(long dealerId, InquiryRequest body)
    {
        LoadDealer(dealerId);
        var vehicleId = body.VehicleId!.Value;
        var vehicle = ListedVehicle(dealerId, vehicleId);
        if (vehicle == null)
        {
            // Ids only: the buyer typed contact details that must not reach the log.
            _logger.LogWarning(
                "Buyer inquiry rejected dealerId={DealerId} vehicleId={VehicleId} reason={Reason}",
                dealerId, vehicleId, "NotListed");
            throw new ApiException(ErrorCode.NotFound, "This vehicle is no longer listed.");
        }

        var contact = body.Contact;
        var name = contact.Name.Trim();
        var email = CustomerService.NormalizeEmail(contact.Email);
        var phone = contact.Phone.Trim();
        var homeAddress = contact.HomeAddress.Trim();

        using var tx = _db.Database.BeginTransaction();
        // Phone is no longer unique (D1): people who share a household phone must be able to keep
        // separate profiles, so a returning shopper is matched on phone AND name, never on phone
        // alone. The email is never part of the match, so a newly typed address cannot split a
        // shopper into a second customer. Phones are compared digits only, the same way CRM
        // duplicate detection compares them, so "(403) 555-0123" and "4035550123" are one number.
        // The phone filter runs in SQL; the name is compared in memory to stay case-insensitive and
        // trim-insensitive regardless of the column collation. Most recently updated match wins.
        var phoneDigits = new string(phone.Where(char.IsDigit).ToArray());
        var customer = _db.Customers.IgnoreQueryFilters()
            .Where(c => c.DealerId == dealerId && c.DeletedAt == null
                        && c.Phone.Replace(" ", "").Replace("-", "").Replace("(", "")
                            .Replace(")", "").Replace("+", "") == phoneDigits)
            .OrderByDescending(c => c.UpdatedAt).ThenByDescending(c => c.Id)
            .ToList()
            .FirstOrDefault(c => string.Equals(c.Name.Trim(), name, StringComparison.OrdinalIgnoreCase));
        var newCustomer = customer == null;
        if (customer == null)
        {
            customer = new CustomerEntity
            {
                DealerId = dealerId, Name = name, Email = email, Phone = phone, HomeAddress = homeAddress
            };
            _db.Customers.Add(customer);
            _db.SaveChanges();
            _audit.Record("CUSTOMER", customer.Id, "CREATE", dealerId, Actor,
                CustomerService.ContactFieldChanges(null, null, null, null, name, email, phone, homeAddress));
        }

        // Only one OPEN lead per customer and vehicle (CR-051): a repeat inquiry becomes a note on it.
        var lead = newCustomer
            ? null
            : _db.Leads.IgnoreQueryFilters()
                .Where(l => l.DealerId == dealerId && l.CustomerId == customer.Id && l.VehicleId == vehicleId
                            && l.Stage != LeadStage.Won && l.Stage != LeadStage.Lost)
                .OrderByDescending(l => l.Id)
                .FirstOrDefault();
        var newLead = lead == null;
        if (lead == null)
        {
            lead = new LeadEntity
            {
                DealerId = dealerId,
                CustomerId = customer.Id,
                VehicleId = vehicleId,
                Stage = LeadStage.New,
                NextFollowUpOn = DateOnly.FromDateTime(DateTime.UtcNow)
            };
            _db.Leads.Add(lead);
            _db.SaveChanges();
            _audit.Record("LEAD", lead.Id, "CREATE", dealerId, Actor,
                new Dictionary<string, object>
                {
                    ["customerId"] = customer.Id,
                    ["stage"] = EnumWireName.Of(LeadStage.New),
                    ["vehicleId"] = vehicleId,
                    ["source"] = "BUYER_SITE"
                });
        }

        var note = new LeadNoteEntity
        {
            DealerId = dealerId,
            LeadId = lead.Id,
            AuthorUsername = Actor,
            Body = $"Website inquiry from {name} ({email}, {phone}): {body.Message.Trim()}"
        };
        _db.LeadNotes.Add(note);
        _db.SaveChanges();
        _audit.Record("LEAD", lead.Id, "NOTE", dealerId, Actor,
            new Dictionary<string, object> { ["noteId"] = note.Id });
        _db.SaveChanges();
        // Only a new lead is announced: a note on an existing lead either joins the inquiry message
        // already in the inbox, or lands on a lead that is taken and would never be resolved.
        // leadId is a string because the inbox resolves messages by a string payload field.
        if (newLead)
            _notifications.Create(dealerId, NotificationService.BuyerInquiry, new
            {
                leadId = lead.Id.ToString(),
                customerName = name,
                vehicle = $"{vehicle.ModelYear} {vehicle.Make} {vehicle.Model}"
            });
        tx.Commit();
        // Ids only: the buyer's contact details stay out of the log.
        _logger.LogInformation("Buyer inquiry filed leadId={LeadId} dealerId={DealerId} vehicleId={VehicleId} customerId={CustomerId} newCustomer={NewCustomer} newLead={NewLead}",
            lead.Id, dealerId, vehicleId, customer.Id, newCustomer, newLead);
    }

    private sealed class PublicRow
    {
        public VehicleEntity Vehicle { get; init; } = null!;
        public ListingEntity Listing { get; init; } = null!;
        public bool HasPhoto { get; init; }
    }

    /// <summary>
    /// Publicly listed vehicles of every dealership with their ads (the AD-13 export rule). The
    /// caller narrows it to one dealership or to the active ones.
    /// </summary>
    private IQueryable<PublicRow> PublicVehicles() =>
        from l in _db.Listings.IgnoreQueryFilters()
        join c in _db.ComplianceChecks.IgnoreQueryFilters() on l.LastCheckId equals c.Id
        join v in _db.Vehicles.IgnoreQueryFilters() on l.VehicleId equals v.Id
        where l.DealerId == v.DealerId && c.DealerId == v.DealerId
              && l.Status == ListingStatus.Ready
              && c.ListingId == l.Id
              && c.ContentVersion == l.ContentVersion
              && c.Recommendation == Recommendation.Passed
              && v.Status == VehicleStatus.InStock
              && v.DeletedAt == null
        select new PublicRow
        {
            Vehicle = v,
            Listing = l,
            HasPhoto = _db.VehiclePhotos.IgnoreQueryFilters()
                .Any(p => p.VehicleId == v.Id && p.DealerId == v.DealerId && p.DeletedAt == null)
        };

    /// <summary>The dealership's publicly listed vehicles with their ads.</summary>
    private IQueryable<PublicRow> PublicVehicles(long dealerId) =>
        PublicVehicles().Where(x => x.Vehicle.DealerId == dealerId);

    private static PublicVehicle ToPublicVehicle(PublicRow x) => new(
        x.Vehicle.Id, x.Vehicle.ModelYear, x.Vehicle.Make, x.Vehicle.Model,
        x.Vehicle.BodyType, x.Vehicle.ConditionCode, x.Vehicle.MileageKm,
        x.Vehicle.ExteriorColor, x.Vehicle.FuelType, x.Listing.Title, x.Listing.Body, x.HasPhoto);

    /// <summary>
    /// The publicly listed vehicle with the ad that passed its check, or null when the buyer site
    /// does not show it (SHOP-01 rule). An inactive dealership has no buyer site, so it lists nothing.
    /// </summary>
    public (VehicleEntity Vehicle, ListingEntity Listing)? ListedAd(long dealerId, long vehicleId)
    {
        if (!_db.Dealers.Any(d => d.Id == dealerId && d.Active)) return null;
        var row = PublicVehicles(dealerId).FirstOrDefault(x => x.Vehicle.Id == vehicleId);
        return row == null ? null : (row.Vehicle, row.Listing);
    }

    /// <summary>The publicly listed vehicle, or null when the buyer site no longer shows it.</summary>
    private VehicleEntity? ListedVehicle(long dealerId, long vehicleId) => ListedAd(dealerId, vehicleId)?.Vehicle;

    private VehicleEntity RequirePublicVehicle(long dealerId, long vehicleId) =>
        ListedVehicle(dealerId, vehicleId)
        ?? throw new ApiException(ErrorCode.NotFound, "This vehicle is no longer listed.");

    /// <summary>The active dealership; 404 when it is unknown or inactive.</summary>
    public Dealer.DealerEntity LoadDealer(long dealerId) =>
        _db.Dealers.AsNoTracking().FirstOrDefault(d => d.Id == dealerId && d.Active)
        ?? throw new ApiException(ErrorCode.NotFound, "Not found");
}
