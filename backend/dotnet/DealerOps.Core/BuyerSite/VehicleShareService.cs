using System.Net;
using System.Text.Encodings.Web;
using DealerOps.Core.Audit;
using DealerOps.Core.BuyerSite.Dto;
using DealerOps.Core.Common.Exceptions;
using DealerOps.Core.Common.Tenant;
using DealerOps.Core.Data;
using DealerOps.Core.Listing;
using DealerOps.Core.Vehicle;
using Microsoft.EntityFrameworkCore;

namespace DealerOps.Core.BuyerSite;

/// <summary>
/// Social sharing of a vehicle listed on the buyer site (SHOP-06–SHOP-10). A dealer user gets the
/// caption, links and photo to post, each share is recorded in the audit log, and an anonymous
/// share page carries the Open Graph tags that social crawlers read. Only a listed vehicle (the
/// SHOP-01 rule) can be shared, and only its public ad content leaves the system (SHOP-02).
/// </summary>
public class VehicleShareService
{
    /// <summary>The share channels the DMS offers, in their upper-case wire form.</summary>
    private static readonly HashSet<string> Channels = ["FACEBOOK", "INSTAGRAM", "COPY_LINK", "DOWNLOAD_PHOTO"];

    private const string NotListedMessage =
        "Only a vehicle listed on the buyer site can be shared. Mark its ad Ready with a passed check first.";

    private readonly AppDbContext _db;
    private readonly BuyerSiteService _buyerSite;
    private readonly IAuditService _audit;
    private readonly ILogger<VehicleShareService> _logger;
    private readonly string _webOrigin;
    private readonly string _gatewayOrigin;

    public VehicleShareService(AppDbContext db, BuyerSiteService buyerSite, IAuditService audit,
        IConfiguration config, ILogger<VehicleShareService> logger)
    {
        _db = db;
        _buyerSite = buyerSite;
        _audit = audit;
        _logger = logger;
        _webOrigin = RequiredOrigin(config, "Share:WebOrigin");
        _gatewayOrigin = RequiredOrigin(config, "Share:GatewayOrigin");
    }

    /// <summary>
    /// The share details of a vehicle of the caller's dealership. 404 for an unknown, deleted or
    /// another dealership's vehicle; 409 NOT_PASSED when the buyer site does not list it.
    /// </summary>
    public VehicleShareResponse Get(long vehicleId)
    {
        var dealerId = RequireOwnVehicle(vehicleId);
        var listed = RequireListed(dealerId, vehicleId, null);
        var share = Describe(_buyerSite.LoadDealer(dealerId), vehicleId, listed);
        _logger.LogDebug("Vehicle share details read vehicleId={VehicleId} dealerId={DealerId} by {Actor}",
            vehicleId, dealerId, TenantContext.ActorUsername());
        return share;
    }

    /// <summary>
    /// Records that the caller shared the vehicle through <paramref name="body"/>'s channel as a
    /// VEHICLE SHARE audit row. The vehicle is checked first (404), then the channel (400), then
    /// the listing (409).
    /// </summary>
    public void Record(long vehicleId, ShareRequest body)
    {
        var dealerId = RequireOwnVehicle(vehicleId);
        var actor = TenantContext.ActorUsername();
        var channel = body.Channel;
        if (channel == null || !Channels.Contains(channel))
        {
            _logger.LogWarning(
                "Vehicle share rejected vehicleId={VehicleId} dealerId={DealerId} by {Actor} reason={Reason}",
                vehicleId, dealerId, actor, "UnknownChannel");
            throw new ApiException(ErrorCode.Validation, "Choose a share channel.",
                new Dictionary<string, string> { ["channel"] = "Choose a share channel." });
        }

        RequireListed(dealerId, vehicleId, channel);
        _audit.Record("VEHICLE", vehicleId, "SHARE", dealerId, actor,
            new Dictionary<string, object> { ["channel"] = channel });
        _db.SaveChanges();
        _logger.LogInformation(
            "Vehicle shared vehicleId={VehicleId} dealerId={DealerId} channel={Channel} by {Actor}",
            vehicleId, dealerId, channel, actor);
    }

    /// <summary>
    /// The anonymous share page of a listed vehicle: Open Graph and Twitter tags for crawlers, a
    /// canonical link, and a script that sends browsers on to the buyer-site vehicle page. Every
    /// value is HTML-encoded, and JavaScript-encoded inside the script. 404 for an unknown or
    /// inactive dealership or a vehicle the buyer site does not list.
    /// </summary>
    public string Page(long dealerId, long vehicleId)
    {
        var dealer = _buyerSite.LoadDealer(dealerId);
        var listed = _buyerSite.ListedAd(dealerId, vehicleId)
                     ?? throw new ApiException(ErrorCode.NotFound, "This vehicle is no longer listed.");
        var share = Describe(dealer, vehicleId, listed);
        _logger.LogDebug("Vehicle share page served vehicleId={VehicleId} dealerId={DealerId}", vehicleId, dealerId);

        static string H(string value) => WebUtility.HtmlEncode(value);
        var image = share.PhotoUrl == null
            ? ""
            : $"\n<meta property=\"og:image\" content=\"{H(share.PhotoUrl)}\">";
        return $"""
            <!doctype html>
            <html lang="en">
            <head>
            <meta charset="utf-8">
            <title>{H($"{share.Title} – {dealer.LegalName}")}</title>
            <meta property="og:title" content="{H($"{share.Title} – {dealer.LegalName}")}">
            <meta property="og:description" content="{H(listed.Listing.Title)}">
            <meta property="og:type" content="website">
            <meta property="og:url" content="{H(share.ShareUrl)}">{image}
            <meta name="twitter:card" content="summary_large_image">
            <link rel="canonical" href="{H(share.PageUrl)}">
            </head>
            <body>
            <p><a href="{H(share.PageUrl)}">View this vehicle</a></p>
            <script>location.replace("{JavaScriptEncoder.Default.Encode(share.PageUrl)}");</script>
            </body>
            </html>
            """;
    }

    /// <summary>The caller's dealership id once the vehicle is found in it; 404 otherwise (deleted vehicles are filtered out).</summary>
    private long RequireOwnVehicle(long vehicleId)
    {
        var dealerId = TenantGuard.RequireTenantId();
        if (!_db.Vehicles.Any(v => v.Id == vehicleId && v.DealerId == dealerId))
            throw new ApiException(ErrorCode.NotFound, "Not found");
        return dealerId;
    }

    /// <summary>The listed vehicle and its ad; 409 NOT_PASSED when the buyer site does not list it.</summary>
    private (VehicleEntity Vehicle, ListingEntity Listing) RequireListed(long dealerId, long vehicleId, string? channel)
    {
        var listed = _buyerSite.ListedAd(dealerId, vehicleId);
        if (listed != null) return listed.Value;
        _logger.LogWarning(
            "Vehicle share rejected vehicleId={VehicleId} dealerId={DealerId} channel={Channel} by {Actor} reason={Reason}",
            vehicleId, dealerId, channel, TenantContext.ActorUsername(), "NotListed");
        throw new ApiException(ErrorCode.NotPassed, NotListedMessage);
    }

    private VehicleShareResponse Describe(Dealer.DealerEntity dealer, long vehicleId,
        (VehicleEntity Vehicle, ListingEntity Listing) listed)
    {
        var dealerId = dealer.Id;
        var slug = _buyerSite.ActiveDealerSlugs()[dealerId];
        var vehicle = listed.Vehicle;
        var title = $"{vehicle.ModelYear} {vehicle.Make} {vehicle.Model}";
        var pageUrl = $"{_webOrigin}/shop/{slug}/vehicles/{vehicleId}";
        var publicBase = $"{_gatewayOrigin}/api/v1/public/dealers/{dealerId}/vehicles/{vehicleId}";
        var hasPhoto = _db.VehiclePhotos.IgnoreQueryFilters()
            .Any(p => p.VehicleId == vehicleId && p.DealerId == dealerId && p.DeletedAt == null);
        return new VehicleShareResponse(vehicleId, dealerId, title,
            $"{listed.Listing.Title}\n{title} at {dealer.LegalName}\n{pageUrl}",
            pageUrl, $"{publicBase}/share", hasPhoto ? $"{publicBase}/photo" : null);
    }

    private static string RequiredOrigin(IConfiguration config, string key)
    {
        var value = config[key]?.Trim().TrimEnd('/');
        return string.IsNullOrEmpty(value)
            ? throw new InvalidOperationException($"Configuration value {key} is required for vehicle sharing.")
            : value;
    }
}
