using DealerOps.Core.Common;
using DealerOps.Core.Photo;
using DealerOps.Core.Photo.Dto;
using DealerOps.Core.Vehicle.Dto;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DealerOps.Core.Vehicle;

/// <summary>
/// The shared inventory (DMS-21, DMS-22): read-only endpoints over other dealerships' vehicles for an
/// Owner or Manager. The ids are constrained to numbers so these routes never compete with
/// <c>GET /api/v1/vehicles/{id}</c>, which keeps answering 404 for another dealership's vehicle.
/// </summary>
[ApiController]
[Route("api/v1/vehicles/shared")]
[Authorize]
public class SharedInventoryController : ControllerBase
{
    private readonly SharedInventoryService _shared;

    public SharedInventoryController(SharedInventoryService shared)
    {
        _shared = shared;
    }

    /// <summary>
    /// Lists the in-stock and sold vehicles of every other active dealership, newest first unless
    /// <c>sort=field,asc|desc</c> is given; <c>dealerId</c> narrows it to one dealership.
    /// </summary>
    [HttpGet]
    public PageResponse<SharedVehicleResponse> List(
        [FromQuery] string? q,
        [FromQuery] VehicleStatus? status,
        [FromQuery] long? dealerId,
        [FromQuery] string? sort = null,
        [FromQuery] int page = 0,
        [FromQuery] int size = 10) =>
        _shared.List(q, status, dealerId, sort, page, size);

    /// <summary>Returns one vehicle of another dealership with its dealership's contact card.</summary>
    [HttpGet("{id:long}")]
    public SharedVehicleResponse Get(long id) => _shared.Get(id);

    /// <summary>Lists the vehicle's photos in gallery order (oldest first).</summary>
    [HttpGet("{id:long}/photos")]
    public List<SharedPhotoItem> Photos(long id) => _shared.Photos(id);

    /// <summary>Streams the original or enhanced image bytes without caching.</summary>
    [HttpGet("{id:long}/photos/{photoId:long}/content")]
    public IActionResult PhotoContent(long id, long photoId, [FromQuery] string variant = "original") =>
        VehiclePhotoController.PhotoFile(this, _shared.PhotoContent(id, photoId), variant);
}
