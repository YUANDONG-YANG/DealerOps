using DealerOps.Core.Customer.Dto;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Net.Http.Headers;

namespace DealerOps.Core.Customer;

/// <summary>A customer's ID documents (CRM-18): any member uploads; the owner lists, downloads and deletes.</summary>
[ApiController]
[Route("api/v1/customers/{customerId}/attachments")]
[Authorize]
public class CustomerAttachmentController : ControllerBase
{
    private readonly CustomerAttachmentService _attachments;

    public CustomerAttachmentController(CustomerAttachmentService attachments) => _attachments = attachments;

    /// <summary>The customer's ID documents, newest first; owner only.</summary>
    [HttpGet]
    public List<CustomerAttachmentItem> List(long customerId) => _attachments.List(customerId);

    /// <summary>Uploads one JPEG, PNG or PDF file; returns 201 with the new attachment.</summary>
    // 11 MiB, like the dealership attachments: well above the 5 MB file limit plus multipart overhead,
    // so a file somewhat over the limit still reaches the service and gets its 400 field error.
    [HttpPost]
    [RequestSizeLimit(11_534_336)]
    [ProducesResponseType(201)]
    public IActionResult Upload(long customerId, IFormFile? file) =>
        StatusCode(201, _attachments.Upload(customerId, file));

    /// <summary>Downloads the file under its original name, without caching; owner only.</summary>
    [HttpGet("{attachmentId}/content")]
    public IActionResult Content(long customerId, long attachmentId)
    {
        var attachment = _attachments.Content(customerId, attachmentId);
        Response.Headers[HeaderNames.CacheControl] = "no-store";
        return File(attachment.Data, attachment.ContentType, attachment.FileName);
    }

    /// <summary>Deletes the attachment; returns 204. Owner only.</summary>
    [HttpDelete("{attachmentId}")]
    public IActionResult Delete(long customerId, long attachmentId)
    {
        _attachments.Delete(customerId, attachmentId);
        return NoContent();
    }
}
