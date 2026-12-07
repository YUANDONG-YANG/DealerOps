using DealerOps.Core.Common;
using DealerOps.Core.Dealer.Dto;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DealerOps.Core.Dealer;

/// <summary>Platform admin dealership management: list, create, read, edit or deactivate, and delete.</summary>
[ApiController]
[Route("api/v1/admin/dealers")]
[Authorize]
public class AdminDealerController : ControllerBase
{
    private readonly DealerAdminService _dealerAdminService;

    public AdminDealerController(DealerAdminService dealerAdminService)
    {
        _dealerAdminService = dealerAdminService;
    }

    /// <summary>Dealerships, newest first, optionally filtered by legal name or contact phone.</summary>
    [HttpGet]
    public PageResponse<AdminDealerResponse> List(
        [FromQuery] string? q = null,
        [FromQuery] int page = 0,
        [FromQuery] int size = 10) =>
        _dealerAdminService.List(q, page, size);

    /// <summary>Creates an active dealership.</summary>
    [HttpPost]
    [ProducesResponseType(201)]
    public IActionResult Create([FromBody] CreateDealerRequest request) =>
        StatusCode(201, _dealerAdminService.Create(request));

    /// <summary>One dealership.</summary>
    [HttpGet("{id}")]
    public AdminDealerResponse Get(long id) => _dealerAdminService.Get(id);

    /// <summary>Edits a dealership's profile, registration details and active status.</summary>
    [HttpPatch("{id}")]
    public AdminDealerResponse Patch(long id, [FromBody] PatchDealerRequest body) =>
        _dealerAdminService.Patch(id, body);

    /// <summary>Soft-deletes a dealership and unbinds its members.</summary>
    [HttpDelete("{id}")]
    public IActionResult Delete(long id)
    {
        _dealerAdminService.Delete(id);
        return NoContent();
    }
}
