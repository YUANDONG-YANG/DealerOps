using DealerOps.Core.Common;
using DealerOps.Core.Customer.Dto;
using DealerOps.Core.Vehicle;
using DealerOps.Core.Vehicle.Dto;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Net.Http.Headers;

namespace DealerOps.Core.Customer;

/// <summary>Dealership customer CRUD; customers are listed newest first.</summary>
[ApiController]
[Route("api/v1/customers")]
[Authorize]
public class CustomerController : ControllerBase
{
    private readonly CustomerService _service;
    private readonly VehicleTestDriveService _testDrives;

    public CustomerController(CustomerService service, VehicleTestDriveService testDrives)
    {
        _service = service;
        _testDrives = testDrives;
    }

    /// <summary>Filtered page of this dealership's customers, newest first.</summary>
    [HttpGet]
    public PageResponse<CustomerListItem> List(
        [FromQuery] string? q,
        [FromQuery] bool? linked,
        [FromQuery] CustomerStatus? status = null,
        [FromQuery] int page = 0,
        [FromQuery] int size = 10)
    {
        return _service.List(q, linked, page, size, status);
    }

    /// <summary>
    /// Every active customer as <c>customers-yyyy-MM-dd.csv</c> (CRM-17); owner only. The literal
    /// segment is matched before <c>{id}</c>.
    /// </summary>
    [HttpGet("export")]
    public IActionResult Export()
    {
        var csv = _service.ExportCsv();
        Response.Headers[HeaderNames.CacheControl] = "no-store";
        // Set by hand: File(..., name) would add an unquoted filename plus filename*, not the contract's form.
        Response.Headers[HeaderNames.ContentDisposition] = $"attachment; filename=\"customers-{DateTime.UtcNow:yyyy-MM-dd}.csv\"";
        return File(csv, "text/csv; charset=utf-8");
    }

    /// <summary>Fields of a draft customer that match another customer here, for the duplicate confirm (CR R4).</summary>
    [HttpGet("duplicates")]
    public CustomerDuplicatesResponse Duplicates(
        [FromQuery] string? name,
        [FromQuery] string? email,
        [FromQuery] string? phone,
        [FromQuery] string? homeAddress,
        [FromQuery] long? excludeId)
    {
        return _service.Duplicates(name, email, phone, homeAddress, excludeId);
    }

    /// <summary>Creates a customer; returns 201 with the customer detail.</summary>
    [HttpPost]
    [ProducesResponseType(201)]
    public IActionResult Create([FromBody] CreateCustomerRequest body)
    {
        return StatusCode(201, _service.Create(body));
    }

    /// <summary>One customer with its linked vehicles, newest link first.</summary>
    [HttpGet("{id}")]
    public CustomerDetail Get(long id) => _service.Get(id);

    /// <summary>
    /// The vehicles this customer has test driven, newest first (CRM-22). A test drive is not a
    /// claim on a vehicle, so these are separate from the customer's linked vehicles above.
    /// </summary>
    [HttpGet("{id}/test-drives")]
    public List<TestDriveItem> TestDrives(long id) => _testDrives.ListForCustomer(id);

    /// <summary>Updates a customer under optimistic locking.</summary>
    [HttpPatch("{id}")]
    public CustomerDetail Patch(long id, [FromBody] PatchCustomerRequest body)
    {
        return _service.Patch(id, body);
    }

    /// <summary>Soft-deletes a customer; returns 204.</summary>
    [HttpDelete("{id}")]
    public IActionResult Delete(long id)
    {
        _service.Delete(id);
        return NoContent();
    }
}
