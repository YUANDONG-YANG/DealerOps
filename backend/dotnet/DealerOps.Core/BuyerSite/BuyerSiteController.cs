using DealerOps.Core.BuyerSite.Dto;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Net.Http.Headers;

namespace DealerOps.Core.BuyerSite;

/// <summary>Anonymous buyer site: listed vehicles (per dealership and searched across dealerships), their share pages, and the inquiry form.</summary>
[ApiController]
[Route("api/v1/public/dealers")]
[AllowAnonymous]
public class BuyerSiteController : ControllerBase
{
    private readonly BuyerSiteService _service;
    private readonly VehicleShareService _share;

    public BuyerSiteController(BuyerSiteService service, VehicleShareService share)
    {
        _service = service;
        _share = share;
    }

    /// <summary>
    /// The dealership's contact card and its publicly listed vehicles, newest first. <paramref name="dealer"/>
    /// is the slug from the buyer-site URL, or the numeric id of an older link. 404 for an unknown or
    /// inactive dealership.
    /// </summary>
    [HttpGet("{dealer}/inventory")]
    public PublicInventory Inventory(string dealer) => _service.Inventory(dealer);

    /// <summary>
    /// Publicly listed vehicles of every active dealership whose year, make and model contain every
    /// word of <paramref name="q"/> (SHOP-11), each with its dealership; newest first, at most 60.
    /// A blank <paramref name="q"/> returns an empty list.
    /// </summary>
    [HttpGet("~/api/v1/public/vehicles")]
    public List<PublicVehicleMatch> Search([FromQuery] string? q) => _service.Search(q);

    /// <summary>The dealership's logo image, cacheable for five minutes. 404 when it has none.</summary>
    [HttpGet("{dealerId:long}/logo")]
    public IActionResult Logo(long dealerId)
    {
        var (data, contentType) = _service.Logo(dealerId);
        Response.Headers[HeaderNames.CacheControl] = "public, max-age=300";
        return File(data, contentType);
    }

    /// <summary>
    /// The first photo of a publicly listed vehicle (enhanced when available), cacheable for five
    /// minutes. 404 when the vehicle is not listed or has no photo.
    /// </summary>
    [HttpGet("{dealerId:long}/vehicles/{vehicleId}/photo")]
    public IActionResult Photo(long dealerId, long vehicleId)
    {
        var (data, contentType) = _service.Photo(dealerId, vehicleId);
        Response.Headers[HeaderNames.CacheControl] = "public, max-age=300";
        return File(data, contentType);
    }

    /// <summary>
    /// The share page of a publicly listed vehicle (SHOP-08): an HTML document whose Open Graph tags
    /// social crawlers read and whose script sends browsers on to the buyer-site vehicle page.
    /// Cacheable for five minutes. 404 when the dealership is inactive or the vehicle is not listed.
    /// </summary>
    [HttpGet("{dealerId:long}/vehicles/{vehicleId:long}/share")]
    public IActionResult Share(long dealerId, long vehicleId)
    {
        var html = _share.Page(dealerId, vehicleId);
        Response.Headers[HeaderNames.CacheControl] = "public, max-age=300";
        return Content(html, "text/html; charset=utf-8");
    }

    /// <summary>
    /// Files a buyer inquiry on a publicly listed vehicle as a new lead (and a new customer when the
    /// phone is not known). Returns 204; 404 when the vehicle is no longer listed.
    /// </summary>
    [HttpPost("{dealerId:long}/inquiries")]
    [ProducesResponseType(204)]
    public IActionResult Inquire(long dealerId, [FromBody] InquiryRequest body)
    {
        _service.Inquire(dealerId, body);
        return NoContent();
    }
}
