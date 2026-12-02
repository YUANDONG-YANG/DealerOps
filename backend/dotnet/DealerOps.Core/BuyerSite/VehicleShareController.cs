using DealerOps.Core.BuyerSite.Dto;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DealerOps.Core.BuyerSite;

/// <summary>
/// Social sharing of a listed vehicle by a bound dealer user of any tier (SHOP-06–SHOP-10). Scoped
/// to the caller's dealership: another dealership's vehicle is 404.
/// </summary>
[ApiController]
[Route("api/v1/vehicles/{id:long}/share")]
[Authorize]
public class VehicleShareController : ControllerBase
{
    private readonly VehicleShareService _service;

    public VehicleShareController(VehicleShareService service)
    {
        _service = service;
    }

    /// <summary>
    /// The title, caption, buyer-site page link, share link and photo link to post. 409 NOT_PASSED
    /// when the buyer site does not list the vehicle.
    /// </summary>
    [HttpGet]
    public VehicleShareResponse Get(long id) => _service.Get(id);

    /// <summary>Records a share through the given channel in the audit log. Returns 204.</summary>
    [HttpPost]
    [ProducesResponseType(204)]
    public IActionResult Record(long id, [FromBody] ShareRequest body)
    {
        _service.Record(id, body);
        return NoContent();
    }
}
