using System.Text.Json;
using DealerOps.Core.Audit;
using DealerOps.Core.Common;
using DealerOps.Core.Common.Exceptions;
using DealerOps.Core.Common.Tenant;
using DealerOps.Core.Data;
using DealerOps.Core.Vehicle.Dto;

namespace DealerOps.Core.Vehicle;

/// <summary>
/// Returns a sold vehicle to inventory (DMS-25). The sale is kept in <c>vehicle_sale_return</c> with
/// the reason, the vehicle goes back IN_STOCK with its sale fields cleared, and the CRM buyer's link
/// is removed. Only the owner or a manager may return a vehicle, and only once its payments are gone.
/// </summary>
public class VehicleSaleReturnService
{
    private readonly AppDbContext _db;
    private readonly IAuditService _audit;
    private readonly ILogger<VehicleSaleReturnService> _logger;

    /// <summary>
    /// The archived fee lines are stored camelCase, like every other JSON this service writes and
    /// like the wire shape the API documents. Web defaults also read case-insensitively, so a row
    /// written before this was set still loads.
    /// </summary>
    private static readonly JsonSerializerOptions ArchiveJson = new(JsonSerializerDefaults.Web);

    public VehicleSaleReturnService(AppDbContext db, IAuditService audit, ILogger<VehicleSaleReturnService> logger)
    {
        _db = db;
        _audit = audit;
        _logger = logger;
    }

    /// <summary>
    /// Undoes the sale of a sold vehicle. Another dealership's vehicle is 404 for every caller; a
    /// sales member then gets 403. The leads closed by the sale stay closed.
    /// </summary>
    public void Return(long id, ReturnVehicleRequest body)
    {
        var tenant = TenantGuard.RequireTenantId();
        var vehicle = LoadVehicle(id, tenant);
        TenantGuard.RequireTeamAccess();
        var actor = TenantContext.ActorUsername();

        if (body.Version != vehicle.Version)
        {
            Reject(vehicle.Id, tenant, actor, "version_conflict");
            throw new ApiException(ErrorCode.VersionConflict, "Version conflict.");
        }
        if (vehicle.Status != VehicleStatus.Sold || vehicle.SoldOn == null || vehicle.SoldPrice == null)
        {
            Reject(vehicle.Id, tenant, actor, "not_sold");
            throw new ApiException(ErrorCode.Validation, "Only a sold vehicle can be returned to inventory.");
        }
        var note = string.IsNullOrWhiteSpace(body.Note) ? null : body.Note.Trim();
        var reason = body.Reason!.Value;
        if (reason == SaleReturnReason.Other && note == null)
        {
            Reject(vehicle.Id, tenant, actor, "note_required");
            const string message = "Describe the reason when you choose Other.";
            throw new ApiException(ErrorCode.Validation, message, new Dictionary<string, string> { ["note"] = message });
        }
        // Money already received has to be refunded and removed from the ledger first, so a returned
        // vehicle never carries payments for a sale that no longer exists.
        if (_db.VehiclePayments.Any(p => p.VehicleId == vehicle.Id && p.DealerId == tenant))
        {
            Reject(vehicle.Id, tenant, actor, "payments_recorded");
            throw new ApiException(ErrorCode.PaymentsRecorded,
                "Remove the recorded payments before returning this vehicle to inventory.");
        }

        var link = _db.CustomerVehicles.FirstOrDefault(cv => cv.VehicleId == vehicle.Id && cv.DealerId == tenant);
        var buyerName = link == null
            ? vehicle.SoldToName
            : _db.Customers.Where(c => c.Id == link.CustomerId).Select(c => c.Name).FirstOrDefault();

        using var tx = _db.Database.BeginTransaction();
        // The sale's own fee lines are read before anything is cleared: the live rows go with the
        // sale, so the undone sale keeps its own copy of what the buyer was charged (DMS-33).
        var fees = _db.VehicleSaleFees
            .Where(f => f.VehicleId == vehicle.Id && f.DealerId == tenant)
            .OrderBy(f => f.LineNo).ThenBy(f => f.Id)
            .ToList();
        var row = new VehicleSaleReturnEntity
        {
            DealerId = tenant,
            VehicleId = vehicle.Id,
            Reason = reason,
            Note = note,
            SoldOn = vehicle.SoldOn.Value,
            SoldPrice = vehicle.SoldPrice.Value,
            SoldHst = vehicle.SoldHst,
            SoldHstRate = vehicle.SoldHstRate,
            SoldTaxLines = vehicle.SoldTaxLines,
            SoldFeeTotal = vehicle.SoldFeeTotal,
            SoldFees = fees.Count == 0
                ? null
                : JsonSerializer.Serialize(fees.Select(f => new SaleFeeLine(f.Name, f.Amount)), ArchiveJson),
            SoldDiscount = vehicle.SoldDiscount,
            SoldTitleStatus = vehicle.SoldTitleStatus,
            SoldConditionCode = vehicle.SoldConditionCode,
            SoldTotal = vehicle.SoldTotal,
            SoldBy = vehicle.SoldBy,
            BuyerCustomerId = link?.CustomerId,
            SoldToName = buyerName,
            ReturnedBy = actor,
            ReturnedAt = DateTime.UtcNow
        };
        _db.VehicleSaleReturns.Add(row);

        // The free-text buyer name and note stay out of the audit, as on the sale itself.
        var previous = new Dictionary<string, object?>
        {
            ["status"] = "SOLD",
            ["soldOn"] = vehicle.SoldOn.Value.ToString("yyyy-MM-dd"),
            ["soldPrice"] = vehicle.SoldPrice,
            ["soldHst"] = (object?)vehicle.SoldHst ?? "",
            ["soldFeeTotal"] = (object?)vehicle.SoldFeeTotal ?? "",
            ["soldDiscount"] = (object?)vehicle.SoldDiscount ?? "",
            ["soldTitleStatus"] = vehicle.SoldTitleStatus is { } soldTitle ? EnumWireName.Of(soldTitle) : "",
            ["soldConditionCode"] = vehicle.SoldConditionCode is { } soldCondition ? EnumWireName.Of(soldCondition) : "",
            ["soldBy"] = vehicle.SoldBy ?? ""
        };
        var changed = new Dictionary<string, object>
        {
            ["status"] = "IN_STOCK",
            ["returnReason"] = EnumWireName.Of(reason),
            ["hasNote"] = note != null
        };
        vehicle.Status = VehicleStatus.InStock;
        vehicle.SoldOn = null;
        vehicle.SoldPrice = null;
        vehicle.SoldHst = null;
        vehicle.SoldHstRate = null;
        vehicle.SoldTaxLines = null;
        vehicle.SoldFeeTotal = null;
        vehicle.SoldDiscount = null;
        vehicle.SoldTitleStatus = null;
        vehicle.SoldConditionCode = null;
        vehicle.SoldBy = null;
        vehicle.SoldToName = null;
        // The live fee lines go with the sale; the archived copy above keeps the history.
        if (fees.Count > 0) _db.VehicleSaleFees.RemoveRange(fees);
        vehicle.UpdatedAt = DateTime.UtcNow;
        _audit.Record("VEHICLE", vehicle.Id, "RETURN", tenant, actor, changed, previous);

        if (link != null)
        {
            // The vehicle is back for sale, so the former buyer no longer holds it (CRM-07).
            link.DeletedAt = DateTime.UtcNow;
            _audit.Record("CUSTOMER_VEHICLE", link.Id, "UNLINK", tenant, actor,
                new Dictionary<string, object> { ["customerId"] = link.CustomerId, ["vehicleId"] = vehicle.Id });
        }
        _db.SaveChanges();
        tx.Commit();
        _logger.LogInformation(
            "Vehicle returned to inventory vehicleId={VehicleId} returnId={ReturnId} reason={Reason} buyerCustomerId={BuyerCustomerId} dealerId={DealerId} by {Actor}",
            vehicle.Id, row.Id, EnumWireName.Of(reason), link?.CustomerId, tenant, actor);
    }

    /// <summary>The vehicle's undone sales, newest first; any member of the dealership may read them.</summary>
    public List<SaleReturnItem> List(long id)
    {
        var tenant = TenantGuard.RequireTenantId();
        var vehicle = LoadVehicle(id, tenant);
        var items = _db.VehicleSaleReturns
            .Where(r => r.VehicleId == vehicle.Id && r.DealerId == tenant)
            .OrderByDescending(r => r.ReturnedAt).ThenByDescending(r => r.Id)
            .AsEnumerable()
            .Select(r => new SaleReturnItem(r.Id, r.Reason, r.Note, r.SoldOn, r.SoldPrice, r.SoldHst,
                r.SoldHstRate, SalesTax.LinesOf(r.SoldTaxLines, r.SoldHst, r.SoldHstRate), r.SoldFeeTotal, ArchivedFees(r.SoldFees), r.SoldDiscount, r.SoldTotal,
                r.SoldTitleStatus, r.SoldConditionCode, r.SoldBy, r.BuyerCustomerId, r.SoldToName, r.ReturnedBy,
                DateTime.SpecifyKind(r.ReturnedAt, DateTimeKind.Utc)))
            .ToList();
        _logger.LogDebug("Vehicle sale returns read vehicleId={VehicleId} count={Count} dealerId={DealerId} by {Actor}",
            vehicle.Id, items.Count, tenant, TenantContext.ActorUsername());
        return items;
    }

    /// <summary>
    /// The fee lines stored with an undone sale. A sale that carried no fee, or one returned
    /// before the snapshot was kept, has none; unreadable JSON is reported as none rather than
    /// failing the whole history.
    /// </summary>
    private IReadOnlyList<SaleFeeLine> ArchivedFees(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return [];
        try
        {
            return JsonSerializer.Deserialize<List<SaleFeeLine>>(json, ArchiveJson) ?? [];
        }
        catch (JsonException ex)
        {
            _logger.LogWarning(ex, "Archived sale fees could not be read");
            return [];
        }
    }

    private VehicleEntity LoadVehicle(long id, long tenant) =>
        _db.Vehicles.FirstOrDefault(v => v.Id == id && v.DealerId == tenant)
        ?? throw new ApiException(ErrorCode.NotFound, "Not found");

    private void Reject(long vehicleId, long dealerId, string actor, string reason) =>
        _logger.LogWarning(
            "Vehicle return rejected vehicleId={VehicleId} dealerId={DealerId} reason={Reason} by {Actor}",
            vehicleId, dealerId, reason, actor);
}
