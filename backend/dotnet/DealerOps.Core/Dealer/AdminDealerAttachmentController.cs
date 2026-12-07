using DealerOps.Core.Dealer.Dto;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Net.Http.Headers;

namespace DealerOps.Core.Dealer;

/// <summary>Platform admin files on a dealership (DLR-06): list, upload, download and delete.</summary>
[ApiController]
[Route("api/v1/admin/dealers/{dealerId}/attachments")]
[Authorize]
public class AdminDealerAttachmentController : ControllerBase
{
    private readonly DealerAttachmentService _attachments;

    public AdminDealerAttachmentController(DealerAttachmentService attachments) => _attachments = attachments;

    /// <summary>The dealership's attachments, newest first.</summary>
    [HttpGet]
    public List<DealerAttachmentItem> List(long dealerId) => _attachments.List(dealerId);

    /// <summary>Uploads one PDF, JPEG or PNG file; returns 201 with the new attachment.</summary>
    // Above the 10 MB default file limit plus multipart overhead; the service enforces the configured limit.
    [HttpPost]
    [RequestSizeLimit(11_534_336)]
    [ProducesResponseType(201)]
    public IActionResult Upload(long dealerId, IFormFile? file) =>
        StatusCode(201, _attachments.Upload(dealerId, file));

    /// <summary>Downloads the file under its original name, without caching.</summary>
    [HttpGet("{attachmentId}/content")]
    public IActionResult Content(long dealerId, long attachmentId)
    {
        var attachment = _attachments.Content(dealerId, attachmentId);
        Response.Headers[HeaderNames.CacheControl] = "no-store";
        return File(attachment.Data, attachment.ContentType, attachment.FileName);
    }

    /// <summary>Deletes the attachment; returns 204.</summary>
    [HttpDelete("{attachmentId}")]
    public IActionResult Delete(long dealerId, long attachmentId)
    {
        _attachments.Delete(dealerId, attachmentId);
        return NoContent();
    }
}
