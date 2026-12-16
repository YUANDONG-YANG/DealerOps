using DealerOps.Core.Audit;
using DealerOps.Core.Common;
using DealerOps.Core.Common.Exceptions;
using DealerOps.Core.Common.Tenant;
using DealerOps.Core.Customer;
using DealerOps.Core.Data;
using DealerOps.Core.Vehicle.Dto;
using Microsoft.EntityFrameworkCore;

namespace DealerOps.Core.Vehicle;

/// <summary>
/// Test drives of a dealership's vehicles (CRM-22). A test drive records that a customer drove a
/// vehicle; it is not a claim on it, so one in-stock vehicle takes as many test drives by as many
/// customers as the dealership gives. Ownership stays the customer-vehicle link, which the sale
/// creates, and which still allows one customer per vehicle (CRM-07).
/// </summary>
public class VehicleTestDriveService
{
    private readonly AppDbContext _db;
    private readonly IAuditService _audit;
    private readonly ILogger<VehicleTestDriveService> _logger;

    public VehicleTestDriveService(AppDbContext db, IAuditService audit, ILogger<VehicleTestDriveService> logger)
    {
        _db = db;
        _audit = audit;
        _logger = logger;
    }

    /// <summary>
    /// Records a test drive. The vehicle must be in stock at this dealership and the customer must
    /// be one of its own; the date may not be in the future or before the vehicle was added. The
    /// customer becomes TEST_DRIVE unless they have already purchased (CRM-19).
    /// </summary>
    public TestDriveItem Create(long vehicleId, CreateTestDriveRequest body)
    {
        var tenant = TenantGuard.RequireTenantId();
        var actor = TenantContext.ActorUsername();
        var vehicle = LoadVehicle(vehicleId, tenant);

        if (vehicle.Status == VehicleStatus.Sold)
        {
            _logger.LogWarning(
                "Test drive rejected because the vehicle is sold vehicleId={VehicleId} dealerId={DealerId} by {Actor}",
                vehicle.Id, tenant, actor);
            throw new ApiException(ErrorCode.SoldLocked, "Sold vehicle is locked.");
        }

        var customer = _db.Customers.FirstOrDefault(c => c.Id == body.CustomerId!.Value && c.DealerId == tenant)
            ?? throw new ApiException(ErrorCode.Validation, "Customer not found.",
                new Dictionary<string, string> { ["customerId"] = "Customer not found." });

        var drivenOn = body.DrivenOn!.Value;
        if (drivenOn > DateOnly.FromDateTime(DateTime.UtcNow))
        {
            const string message = "Test drive date must not be later than today.";
            throw new ApiException(ErrorCode.Validation, message,
                new Dictionary<string, string> { ["drivenOn"] = message });
        }
        if (drivenOn < vehicle.AddedOn)
        {
            const string message = "Test drive date must not be before the date added.";
            throw new ApiException(ErrorCode.Validation, message,
                new Dictionary<string, string> { ["drivenOn"] = message });
        }

        var row = new VehicleTestDriveEntity
        {
            DealerId = tenant,
            VehicleId = vehicle.Id,
            CustomerId = customer.Id,
            DrivenOn = drivenOn,
            Note = TrimToNull(body.Note),
            RecordedBy = actor
        };

        using var tx = _db.Database.CurrentTransaction is null ? _db.Database.BeginTransaction() : null;
        _db.VehicleTestDrives.Add(row);
        _db.SaveChanges();
        // The free-text note stays out of the audit, as it does on a sale return.
        _audit.Record("VEHICLE", vehicle.Id, "TEST_DRIVE", tenant, actor,
            new Dictionary<string, object>
            {
                ["customerId"] = customer.Id,
                ["drivenOn"] = drivenOn.ToString("yyyy-MM-dd"),
                ["hasNote"] = row.Note != null
            });

        if (customer.Status == null)
        {
            // A customer who has already purchased keeps that status; a test drive does not undo it.
            _audit.Record("CUSTOMER", customer.Id, "UPDATE", tenant, actor,
                new Dictionary<string, object> { ["status"] = EnumWireName.Of(CustomerStatus.TestDrive) },
                new Dictionary<string, object?> { ["status"] = null });
            customer.Status = CustomerStatus.TestDrive;
            customer.UpdatedAt = DateTime.UtcNow;
        }

        _db.SaveChanges();
        tx?.Commit();
        _logger.LogInformation(
            "Test drive recorded testDriveId={TestDriveId} vehicleId={VehicleId} customerId={CustomerId} drivenOn={DrivenOn} dealerId={DealerId} by {Actor}",
            row.Id, vehicle.Id, customer.Id, drivenOn, tenant, actor);

        return new TestDriveItem(row.Id, vehicle.Id, customer.Id, customer.Name, row.DrivenOn, row.Note,
            row.RecordedBy, DateTime.SpecifyKind(row.CreatedAt, DateTimeKind.Utc));
    }

    /// <summary>The vehicle's test drives, newest first; any member of the dealership may read them.</summary>
    public List<TestDriveItem> ListForVehicle(long vehicleId)
    {
        var tenant = TenantGuard.RequireTenantId();
        var vehicle = LoadVehicle(vehicleId, tenant);
        return Listed(_db.VehicleTestDrives.Where(t => t.VehicleId == vehicle.Id && t.DealerId == tenant), tenant);
    }

    /// <summary>The customer's test drives, newest first, across every vehicle they have driven.</summary>
    public List<TestDriveItem> ListForCustomer(long customerId)
    {
        var tenant = TenantGuard.RequireTenantId();
        var customer = _db.Customers.FirstOrDefault(c => c.Id == customerId && c.DealerId == tenant)
            ?? throw new ApiException(ErrorCode.NotFound, "Not found");
        return Listed(_db.VehicleTestDrives.Where(t => t.CustomerId == customer.Id && t.DealerId == tenant), tenant);
    }

    private List<TestDriveItem> Listed(IQueryable<VehicleTestDriveEntity> query, long tenant) =>
        // The customer join ignores the soft-delete filter: a test drive is history, and deleting
        // the customer afterwards must not quietly drop rows from a vehicle's record. Both sides
        // are scoped to the dealership here as well, because ignoring the filters can be
        // query-wide rather than per-operand.
        (from t in query.IgnoreQueryFilters()
         join c in _db.Customers.IgnoreQueryFilters() on t.CustomerId equals c.Id
         where t.DealerId == tenant && c.DealerId == tenant
         orderby t.DrivenOn descending, t.Id descending
         select new { t.Id, t.VehicleId, t.CustomerId, c.Name, t.DrivenOn, t.Note, t.RecordedBy, t.CreatedAt })
        .AsEnumerable()
        .Select(t => new TestDriveItem(t.Id, t.VehicleId, t.CustomerId, t.Name, t.DrivenOn, t.Note,
            t.RecordedBy, DateTime.SpecifyKind(t.CreatedAt, DateTimeKind.Utc)))
        .ToList();

    private VehicleEntity LoadVehicle(long id, long tenant) =>
        _db.Vehicles.FirstOrDefault(v => v.Id == id && v.DealerId == tenant)
        ?? throw new ApiException(ErrorCode.NotFound, "Not found");

    private static string? TrimToNull(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
