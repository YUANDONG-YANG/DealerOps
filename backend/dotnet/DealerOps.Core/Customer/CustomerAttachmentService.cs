using DealerOps.Core.Audit;
using DealerOps.Core.Common.Exceptions;
using DealerOps.Core.Common.Tenant;
using DealerOps.Core.Customer.Dto;
using DealerOps.Core.Data;
using DealerOps.Core.Photo;
using Microsoft.EntityFrameworkCore;

namespace DealerOps.Core.Customer;

/// <summary>
/// A customer's ID documents (CRM-18): JPEG, PNG or PDF by content, at most 5 MB each and 3 per
/// customer. Any member of the dealership may upload; only the owner lists, downloads and deletes.
/// Uploads and deletes are audited as CUSTOMER_ATTACHMENT with ids, type and size; the file name
/// and bytes never reach audit rows or logs.
/// </summary>
public class CustomerAttachmentService
{
    public const int MaxFileSizeMb = 5;
    public const int MaxPerCustomer = 3;
    private const long MaxBytes = MaxFileSizeMb * 1024L * 1024L;

    private readonly AppDbContext _db;
    private readonly PhotoEnhancer _images;
    private readonly IAuditService _audit;
    private readonly ILogger<CustomerAttachmentService> _logger;

    public CustomerAttachmentService(AppDbContext db, PhotoEnhancer images, IAuditService audit,
        ILogger<CustomerAttachmentService> logger)
    {
        _db = db;
        _images = images;
        _audit = audit;
        _logger = logger;
    }

    /// <summary>The customer's ID documents, newest first; owner only.</summary>
    public List<CustomerAttachmentItem> List(long customerId)
    {
        var tenant = TenantGuard.RequireOwner().TenantDealerId!.Value;
        RequireCustomer(tenant, customerId);
        _logger.LogDebug("Customer attachments listed customerId={CustomerId} dealerId={DealerId} by {Actor}",
            customerId, tenant, TenantContext.ActorUsername());
        return _db.CustomerAttachments
            .Where(a => a.DealerId == tenant && a.CustomerId == customerId)
            .OrderByDescending(a => a.CreatedAt).ThenByDescending(a => a.Id)
            // Metadata only: the file bytes stay in the database.
            .Select(a => new CustomerAttachmentItem(a.Id, a.CustomerId, a.FileName, a.ContentType, a.SizeBytes,
                a.UploadedBy, DateTime.SpecifyKind(a.CreatedAt, DateTimeKind.Utc)))
            .ToList();
    }

    /// <summary>Validates and stores one file and audits it as CUSTOMER_ATTACHMENT CREATE; any member may upload.</summary>
    public CustomerAttachmentItem Upload(long customerId, IFormFile? file)
    {
        var tenant = TenantGuard.RequireTenantId();
        var actor = TenantContext.ActorUsername();
        RequireCustomer(tenant, customerId);
        if (file == null || file.Length == 0)
            throw Reject(tenant, customerId, "empty", "Choose a file to upload.");
        if (file.Length > MaxBytes)
            throw Reject(tenant, customerId, "size", $"A file must be {MaxFileSizeMb} MB or smaller.");
        using var ms = new MemoryStream();
        file.CopyTo(ms);
        var data = ms.ToArray();
        var contentType = AttachmentContentType.Detect(_images, data)
            ?? throw Reject(tenant, customerId, "type", "Upload a JPEG, PNG or PDF file.");
        var fileName = Path.GetFileName(file.FileName ?? "").Trim();
        if (fileName.Length == 0) fileName = "id-document";
        if (fileName.Length > 255) fileName = fileName[^255..];

        var attachment = new CustomerAttachmentEntity
        {
            DealerId = tenant,
            CustomerId = customerId,
            FileName = fileName,
            ContentType = contentType,
            SizeBytes = data.Length,
            Data = data,
            UploadedBy = actor,
            CreatedAt = DateTime.UtcNow
        };
        using var tx = _db.Database.BeginTransaction();
        // Lock the customer row first, so two uploads at the same time cannot both pass the count
        // check. It must be the transaction's first read: MySQL takes the snapshot for the count
        // below only after the lock is granted.
        _db.Database.ExecuteSqlInterpolated(
            $"SELECT id FROM customer WHERE id = {customerId} AND dealer_id = {tenant} FOR UPDATE");
        if (_db.CustomerAttachments.Count(a => a.DealerId == tenant && a.CustomerId == customerId) >= MaxPerCustomer)
            throw Reject(tenant, customerId, "count", $"A customer can have at most {MaxPerCustomer} ID documents.");
        _db.CustomerAttachments.Add(attachment);
        _db.SaveChanges();
        _audit.Record("CUSTOMER_ATTACHMENT", attachment.Id, "CREATE", tenant, actor, AuditFields(attachment));
        _db.SaveChanges();
        tx.Commit();
        _logger.LogInformation(
            "Customer attachment uploaded attachmentId={AttachmentId} customerId={CustomerId} dealerId={DealerId} contentType={ContentType} bytes={Bytes} by {Actor}",
            attachment.Id, customerId, tenant, contentType, data.Length, actor);
        return ToItem(attachment);
    }

    /// <summary>One ID document with its bytes, for download; owner only. Reads are not audited.</summary>
    public CustomerAttachmentEntity Content(long customerId, long attachmentId)
    {
        var tenant = TenantGuard.RequireOwner().TenantDealerId!.Value;
        RequireCustomer(tenant, customerId);
        _logger.LogDebug(
            "Customer attachment read attachmentId={AttachmentId} customerId={CustomerId} dealerId={DealerId} by {Actor}",
            attachmentId, customerId, tenant, TenantContext.ActorUsername());
        return Load(tenant, customerId, attachmentId);
    }

    /// <summary>Soft-deletes an ID document and audits it as CUSTOMER_ATTACHMENT DELETE; owner only.</summary>
    public void Delete(long customerId, long attachmentId)
    {
        var tenant = TenantGuard.RequireOwner().TenantDealerId!.Value;
        var actor = TenantContext.ActorUsername();
        RequireCustomer(tenant, customerId);
        var attachment = Load(tenant, customerId, attachmentId);
        attachment.DeletedAt = DateTime.UtcNow;
        _audit.Record("CUSTOMER_ATTACHMENT", attachment.Id, "DELETE", tenant, actor, AuditFields(attachment));
        _db.SaveChanges();
        _logger.LogInformation(
            "Customer attachment deleted attachmentId={AttachmentId} customerId={CustomerId} dealerId={DealerId} by {Actor}",
            attachment.Id, customerId, tenant, actor);
    }

    private static Dictionary<string, object> AuditFields(CustomerAttachmentEntity a) => new()
    {
        ["customerId"] = a.CustomerId, ["attachmentId"] = a.Id,
        ["contentType"] = a.ContentType, ["sizeBytes"] = a.SizeBytes
    };

    // The file field carries the message too, so the form shows it beside the picker.
    private ApiException Reject(long dealerId, long customerId, string reason, string message)
    {
        _logger.LogWarning(
            "Customer attachment upload rejected customerId={CustomerId} dealerId={DealerId} reason={Reason} by {Actor}",
            customerId, dealerId, reason, TenantContext.ActorUsername());
        return new ApiException(ErrorCode.Validation, message, new Dictionary<string, string> { ["file"] = message });
    }

    // Another dealership's or a deleted customer is reported as not found.
    private void RequireCustomer(long tenant, long customerId)
    {
        if (!_db.Customers.Any(c => c.Id == customerId && c.DealerId == tenant))
            throw new ApiException(ErrorCode.NotFound, "Not found");
    }

    private CustomerAttachmentEntity Load(long tenant, long customerId, long attachmentId) =>
        _db.CustomerAttachments.FirstOrDefault(a => a.Id == attachmentId && a.DealerId == tenant && a.CustomerId == customerId)
        ?? throw new ApiException(ErrorCode.NotFound, "Not found");

    private static CustomerAttachmentItem ToItem(CustomerAttachmentEntity a) =>
        new(a.Id, a.CustomerId, a.FileName, a.ContentType, a.SizeBytes, a.UploadedBy,
            DateTime.SpecifyKind(a.CreatedAt, DateTimeKind.Utc));
}
