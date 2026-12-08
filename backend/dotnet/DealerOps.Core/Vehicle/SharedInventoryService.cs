using DealerOps.Core.Common;
using DealerOps.Core.Common.Exceptions;
using DealerOps.Core.Common.Tenant;
using DealerOps.Core.Data;
using DealerOps.Core.Photo;
using DealerOps.Core.Photo.Dto;
using DealerOps.Core.Vehicle.Dto;
using Microsoft.EntityFrameworkCore;

namespace DealerOps.Core.Vehicle;

/// <summary>
/// The shared inventory (DMS-21, DMS-22): an Owner or Manager reads the in-stock and sold vehicles
/// of every other active dealership, with their photos. It is the one controlled cross-dealership
/// read of vehicle data (design/15 §2.7): read only, never the caller's own dealership, never a
/// deleted vehicle, and only the fields of <see cref="SharedVehicleResponse"/>. Reads are not audited.
/// </summary>
public class SharedInventoryService
{
    private readonly AppDbContext _db;
    private readonly VehiclePhotoService _photos;
    private readonly ILogger<SharedInventoryService> _logger;

    public SharedInventoryService(AppDbContext db, VehiclePhotoService photos, ILogger<SharedInventoryService> logger)
    {
        _db = db;
        _photos = photos;
        _logger = logger;
    }

    /// <summary>
    /// Sort keys of the shared list. Only shown columns sort; <c>dealerName</c> orders by the owning
    /// dealership's legal name.
    /// </summary>
    private static readonly string[] SortFields =
    [
        "dealerName", "stockNumber", "bodyType", "conditionCode", "listPrice", "addedOn", "status", "soldOn",
    ];

    /// <summary>
    /// Lists other dealerships' vehicles matching the search text, status and dealership, newest first
    /// unless <paramref name="sort"/> names a field.
    /// </summary>
    public PageResponse<SharedVehicleResponse> List(string? q, VehicleStatus? status, long? dealerId,
        string? sort, int page, int size)
    {
        var (user, tenant) = RequireAccess();
        var p = Paging.ClampPage(page);
        var s = Paging.ClampSize(size);
        var search = string.IsNullOrWhiteSpace(q) ? null : q.Trim();

        var query = Visible(tenant);
        if (search != null)
            query = VehicleService.MatchingSearch(query, search);
        if (status.HasValue)
            query = query.Where(v => v.Status == status.Value);
        if (dealerId.HasValue)
            query = query.Where(v => v.DealerId == dealerId.Value);

        var total = query.LongCount();
        var vehicles = Sorted(query, sort).Skip(p * s).Take(s).ToList();
        var items = Describe(vehicles);
        _logger.LogDebug(
            "Shared inventory listed count={Count} total={Total} filterDealerId={FilterDealerId} status={Status} dealerId={DealerId} by {Actor}",
            items.Count, total, dealerId, status, tenant, user.Username);
        return new PageResponse<SharedVehicleResponse>(items, p, s, total);
    }

    /// <summary>One vehicle of another dealership, with its dealership's contact card; NOT_FOUND otherwise.</summary>
    public SharedVehicleResponse Get(long id)
    {
        var (vehicle, tenant) = LoadShared(id);
        _logger.LogDebug(
            "Shared vehicle read vehicleId={VehicleId} vehicleDealerId={VehicleDealerId} dealerId={DealerId} by {Actor}",
            id, vehicle.DealerId, tenant, TenantContext.ActorUsername());
        return Describe([vehicle])[0];
    }

    /// <summary>The photo gallery of another dealership's vehicle, oldest first as on the own gallery.</summary>
    public List<SharedPhotoItem> Photos(long id)
    {
        var (vehicle, tenant) = LoadShared(id);
        var photos = _photos.SharedGallery(id, vehicle.DealerId!.Value);
        _logger.LogDebug(
            "Shared vehicle photos listed vehicleId={VehicleId} count={Count} vehicleDealerId={VehicleDealerId} dealerId={DealerId} by {Actor}",
            id, photos.Count, vehicle.DealerId, tenant, TenantContext.ActorUsername());
        return photos;
    }

    /// <summary>One photo of another dealership's vehicle, with its image data for streaming.</summary>
    public VehiclePhotoEntity PhotoContent(long id, long photoId)
    {
        var (vehicle, tenant) = LoadShared(id);
        _logger.LogDebug(
            "Shared vehicle photo read vehicleId={VehicleId} photoId={PhotoId} vehicleDealerId={VehicleDealerId} dealerId={DealerId} by {Actor}",
            id, photoId, vehicle.DealerId, tenant, TenantContext.ActorUsername());
        return _photos.SharedContent(id, vehicle.DealerId!.Value, photoId);
    }

    // An Owner or Manager of an active, not deleted dealership (CR §2). The role is checked by
    // TenantGuard; an inactive own dealership is refused here with the same message.
    private (CurrentUser User, long Tenant) RequireAccess()
    {
        var user = TenantGuard.RequireSharedInventoryAccess();
        var tenant = user.TenantDealerId!.Value;
        if (_db.Dealers.AsNoTracking().Any(d => d.Id == tenant && d.Active && d.DeletedAt == null))
            return (user, tenant);
        _logger.LogWarning(
            "Shared inventory rejected dealerId={DealerId} by {Actor} reason={Reason} outcome={Outcome}",
            tenant, user.Username, "own_dealer_inactive", "forbidden");
        throw new ApiException(ErrorCode.Forbidden, TenantGuard.SharedInventoryDenied);
    }

    // Every non-deleted vehicle of another active dealership. The tenant filter is bypassed on
    // purpose, so the soft-delete rule is re-applied here.
    private IQueryable<VehicleEntity> Visible(long tenant)
    {
        var otherDealers = _db.Dealers
            .Where(d => d.Active && d.DeletedAt == null && d.Id != tenant)
            .Select(d => d.Id);
        return _db.Vehicles.IgnoreQueryFilters()
            .Where(v => v.DeletedAt == null && v.DealerId != null && otherDealers.Contains(v.DealerId.Value));
    }

    // The caller's own vehicles and those of inactive dealerships answer NOT_FOUND, as on the own endpoints.
    private (VehicleEntity Vehicle, long Tenant) LoadShared(long id)
    {
        var (user, tenant) = RequireAccess();
        var vehicle = Visible(tenant).AsNoTracking().FirstOrDefault(v => v.Id == id);
        if (vehicle != null) return (vehicle, tenant);
        _logger.LogWarning(
            "Shared vehicle rejected vehicleId={VehicleId} dealerId={DealerId} by {Actor} reason={Reason} outcome={Outcome}",
            id, tenant, user.Username, "not_shared", "not_found");
        throw new ApiException(ErrorCode.NotFound, "Not found");
    }

    // The requested order, then newest first so equal keys keep a stable page order.
    private IOrderedQueryable<VehicleEntity> Sorted(IQueryable<VehicleEntity> query, string? sort)
    {
        var parsed = Paging.ParseSort(sort, SortFields);
        if (parsed == null)
            return query.OrderByDescending(v => v.CreatedAt).ThenByDescending(v => v.Id);
        var (field, desc) = parsed.Value;
        var ordered = field switch
        {
            "dealerName" => query.OrderByDirection(
                v => _db.Dealers.Where(d => d.Id == v.DealerId).Select(d => d.LegalName).FirstOrDefault(), desc),
            "stockNumber" => query.OrderByDirectionBlanksLast(v => v.StockNumber, desc),
            "bodyType" => query.OrderByDirection(v => v.BodyType, desc),
            "conditionCode" => query.OrderByDirection(v => v.ConditionCode, desc),
            "listPrice" => query.OrderByDirectionBlanksLast(v => v.ListPrice, desc),
            "addedOn" => query.OrderByDirection(v => v.AddedOn, desc),
            "status" => query.OrderByDirection(v => v.Status, desc),
            _ => query.OrderByDirectionBlanksLast(v => v.SoldOn, desc),
        };
        return ordered.ThenByDescending(v => v.CreatedAt).ThenByDescending(v => v.Id);
    }

    // One query for the page's dealership cards and one for its cover photos (DMS-23), not one per row.
    private List<SharedVehicleResponse> Describe(List<VehicleEntity> vehicles)
    {
        var dealerIds = vehicles.Select(v => v.DealerId!.Value).Distinct().ToList();
        var dealers = _db.Dealers.AsNoTracking()
            .Where(d => dealerIds.Contains(d.Id))
            .Select(d => new { d.Id, d.LegalName, d.ContactPhone, d.ContactEmail, d.ContactAddress })
            .ToDictionary(d => d.Id);
        var covers = _photos.CoverPhotoIds(vehicles.Select(v => v.Id).ToList());
        return vehicles.Select(v =>
        {
            var dealer = dealers[v.DealerId!.Value];
            return new SharedVehicleResponse(
                v.Id, dealer.Id, dealer.LegalName, dealer.ContactPhone, dealer.ContactEmail, dealer.ContactAddress,
                v.Vin, v.Make, v.Model, v.ModelYear, v.AddedOn, v.ConditionCode, v.BodyType, v.CarfaxUrl,
                v.MileageKm, v.ExteriorColor, v.FuelType, v.StockNumber, v.ListPrice, v.SoldOn, v.Status,
                covers.TryGetValue(v.Id, out var cover) ? cover : null);
        }).ToList();
    }
}
