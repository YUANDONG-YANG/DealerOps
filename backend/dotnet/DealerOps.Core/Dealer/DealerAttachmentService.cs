using DealerOps.Core.Audit;
using DealerOps.Core.Common.Exceptions;
using DealerOps.Core.Common.Tenant;
using DealerOps.Core.Data;
using DealerOps.Core.Dealer.Dto;
using DealerOps.Core.Photo;

namespace DealerOps.Core.Dealer;

/// <summary>
/// The platform admin's files on a dealership (DLR-06): PDF, JPEG or PNG, limited in size and count
/// by configuration. Uploads and deletes are audited as DEALER_ATTACHMENT with the file name and
/// size; the bytes never reach audit rows or logs. The rows carry no dealership id, so they stay out
/// of the dealership's own audit log; the summary names the dealership instead.
/// </summary>
public class DealerAttachmentService
{
    public const string PdfContentType = "application/pdf";
    private const string TypeMessage = "Attach a PDF, JPEG or PNG file.";

    private readonly AppDbContext _db;
    private readonly PhotoEnhancer _images;
    private readonly IAuditService _audit;
    private readonly ILogger<DealerAttachmentService> _logger;
    private readonly long _maxBytes;
    private readonly int _maxPerDealer;

    public DealerAttachmentService(AppDbContext db, PhotoEnhancer images, IAuditService audit,
        IConfiguration config, ILogger<DealerAttachmentService> logger)
    {
        _db = db;
        _images = images;
        _audit = audit;
        _logger = logger;
        _maxBytes = config.GetValue("DealerAttachments:MaxFileSizeMb", 10) * 1024L * 1024L;
        _maxPerDealer = config.GetValue("DealerAttachments:MaxPerDealer", 10);
    }

    /// <summary>The dealership's attachments, newest first.</summary>
    public List<DealerAttachmentItem> List(long dealerId)
    {
        RequireDealer(dealerId);
        _logger.LogDebug("Dealer attachments listed dealerId={DealerId}", dealerId);
        return _db.DealerAttachments
            .Where(a => a.DealerId == dealerId && a.DeletedAt == null)
            .OrderByDescending(a => a.CreatedAt).ThenByDescending(a => a.Id)
            .AsEnumerable().Select(ToItem).ToList();
    }

    /// <summary>Validates and stores one file and audits it as DEALER_ATTACHMENT CREATE.</summary>
    public DealerAttachmentItem Upload(long dealerId, IFormFile? file)
    {
        RequireDealer(dealerId);
        var actor = TenantContext.ActorUsername();
        if (file == null || file.Length == 0)
            throw Reject(dealerId, "empty", ErrorCode.Validation, "Choose a file to attach.");
        if (file.Length > _maxBytes)
            throw Reject(dealerId, "size", ErrorCode.Validation, $"A file must be {_maxBytes / (1024 * 1024)} MB or smaller.");
        if (_db.DealerAttachments.Count(a => a.DealerId == dealerId && a.DeletedAt == null) >= _maxPerDealer)
            throw Reject(dealerId, "count", ErrorCode.Validation, $"A dealership can have at most {_maxPerDealer} attachments.");

        using var ms = new MemoryStream();
        file.CopyTo(ms);
        var data = ms.ToArray();
        var contentType = DetectContentType(dealerId, data);
        var fileName = Path.GetFileName(file.FileName ?? "").Trim();
        if (fileName.Length == 0) fileName = "attachment";
        if (fileName.Length > 255) fileName = fileName[^255..];

        var attachment = new DealerAttachmentEntity
        {
            DealerId = dealerId,
            FileName = fileName,
            ContentType = contentType,
            SizeBytes = data.Length,
            Data = data,
            UploadedBy = actor,
            CreatedAt = DateTime.UtcNow
        };
        using var tx = _db.Database.BeginTransaction();
        _db.DealerAttachments.Add(attachment);
        _db.SaveChanges();
        _audit.Record("DEALER_ATTACHMENT", attachment.Id, "CREATE", null, actor,
            new Dictionary<string, object> { ["dealerId"] = dealerId, ["fileName"] = fileName, ["sizeBytes"] = data.Length });
        _db.SaveChanges();
        tx.Commit();
        _logger.LogInformation(
            "Dealer attachment uploaded attachmentId={AttachmentId} dealerId={DealerId} contentType={ContentType} bytes={Bytes} by {Actor}",
            attachment.Id, dealerId, contentType, data.Length, actor);
        return ToItem(attachment);
    }

    /// <summary>One attachment with its bytes, for download; reads are not audited.</summary>
    public DealerAttachmentEntity Content(long dealerId, long attachmentId)
    {
        RequireDealer(dealerId);
        _logger.LogDebug("Dealer attachment read attachmentId={AttachmentId} dealerId={DealerId}", attachmentId, dealerId);
        return Load(dealerId, attachmentId);
    }

    /// <summary>Soft-deletes an attachment and audits it as DEALER_ATTACHMENT DELETE.</summary>
    public void Delete(long dealerId, long attachmentId)
    {
        RequireDealer(dealerId);
        var actor = TenantContext.ActorUsername();
        var attachment = Load(dealerId, attachmentId);
        attachment.DeletedAt = DateTime.UtcNow;
        _audit.Record("DEALER_ATTACHMENT", attachment.Id, "DELETE", null, actor,
            new Dictionary<string, object> { ["dealerId"] = dealerId, ["fileName"] = attachment.FileName, ["deleted"] = true },
            new Dictionary<string, object?> { ["deleted"] = false });
        _db.SaveChanges();
        _logger.LogInformation("Dealer attachment deleted attachmentId={AttachmentId} dealerId={DealerId} by {Actor}",
            attachment.Id, dealerId, actor);
    }

    // A PDF is recognized by its header; images reuse the photo decoder, which accepts JPEG and PNG only.
    private string DetectContentType(long dealerId, byte[] data)
    {
        if (data.Length >= 5 && data[0] == '%' && data[1] == 'P' && data[2] == 'D' && data[3] == 'F' && data[4] == '-')
            return PdfContentType;
        try
        {
            return _images.DetectContentType(data);
        }
        catch (ApiException)
        {
            throw Reject(dealerId, "type", ErrorCode.UnsupportedMediaType, TypeMessage);
        }
    }

    private ApiException Reject(long dealerId, string reason, ErrorCode code, string message)
    {
        _logger.LogWarning("Dealer attachment upload rejected dealerId={DealerId} reason={Reason} by {Actor}",
            dealerId, reason, TenantContext.ActorUsername());
        return new ApiException(code, message);
    }

    private void RequireDealer(long dealerId)
    {
        TenantGuard.RequireAdmin();
        if (!_db.Dealers.Any(d => d.Id == dealerId && d.DeletedAt == null))
            throw new ApiException(ErrorCode.NotFound, "Not found");
    }

    private DealerAttachmentEntity Load(long dealerId, long attachmentId) =>
        _db.DealerAttachments.FirstOrDefault(a => a.Id == attachmentId && a.DealerId == dealerId && a.DeletedAt == null)
        ?? throw new ApiException(ErrorCode.NotFound, "Not found");

    private static DealerAttachmentItem ToItem(DealerAttachmentEntity a) =>
        new(a.Id, a.DealerId, a.FileName, a.ContentType, a.SizeBytes, a.UploadedBy, a.CreatedAt);
}
