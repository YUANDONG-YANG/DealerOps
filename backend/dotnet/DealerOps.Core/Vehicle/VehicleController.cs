using DealerOps.Core.Common;
using DealerOps.Core.Listing;
using DealerOps.Core.Vehicle.Dto;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DealerOps.Core.Vehicle;

/// <summary>Dealer inventory endpoints; every call is scoped to the signed-in dealer user's dealership.</summary>
[ApiController]
[Route("api/v1/vehicles")]
[Authorize]
public class VehicleController : ControllerBase
{
    private readonly VehicleService _vehicleService;
    private readonly VehicleSaleReturnService _returns;
    private readonly VehicleTestDriveService _testDrives;

    public VehicleController(VehicleService vehicleService, VehicleSaleReturnService returns,
        VehicleTestDriveService testDrives)
    {
        _vehicleService = vehicleService;
        _returns = returns;
        _testDrives = testDrives;
    }

    /// <summary>Lists vehicles matching the filters, newest first unless <c>sort=field,asc|desc</c> is given.</summary>
    [HttpGet]
    public PageResponse<VehicleResponse> List(
        [FromQuery] string? q,
        [FromQuery] VehicleStatus? status,
        [FromQuery] ConditionCode? condition,
        [FromQuery] VehicleBodyType? bodyType,
        [FromQuery] string? make,
        [FromQuery] string? model,
        [FromQuery] int? modelYear,
        [FromQuery] bool unlinkedOnly = false,
        [FromQuery] AdKind? adKind = null,
        [FromQuery] AdMedium? medium = null,
        [FromQuery] string? checkStatus = null,
        [FromQuery] BuyerSiteFilter? buyerSite = null,
        [FromQuery] string? sort = null,
        [FromQuery] bool openWorkOrdersOnly = false,
        [FromQuery] VehicleSource? source = null,
        [FromQuery] string? sourceOther = null,
        [FromQuery] VehicleTitleStatus? soldTitle = null,
        [FromQuery] ConditionCode? soldCondition = null,
        [FromQuery] int page = 0,
        [FromQuery] int size = 10)
    {
        return _vehicleService.List(
            new VehicleFilter(q, status, condition, bodyType, make, model, modelYear, unlinkedOnly,
                adKind, medium, checkStatus, buyerSite, sort, openWorkOrdersOnly, source, sourceOther,
                soldTitle, soldCondition), page, size);
    }

    /// <summary>The custom source names this dealership has entered for OTHER-source vehicles, sorted.</summary>
    [HttpGet("source-other-options")]
    public List<string> SourceOtherOptions() => _vehicleService.SourceOtherOptions();

    /// <summary>Adds a vehicle and returns 201 with the created record.</summary>
    [HttpPost]
    [ProducesResponseType(StatusCodes.Status201Created)]
    public async Task<IActionResult> Create([FromBody] CreateVehicleRequest body)
    {
        return StatusCode(201, await _vehicleService.Create(body));
    }

    /// <summary>
    /// Returns the dealership sales report, optionally with one period's totals (TODAY, WEEK, MONTH, YEAR)
    /// or a custom from..to range's totals (yyyy-MM-dd, both inclusive; DMS-27).
    /// </summary>
    [HttpGet("report/sales")]
    public SalesReport SalesReport([FromQuery] SalesPeriod? period = null,
        [FromQuery] DateOnly? from = null, [FromQuery] DateOnly? to = null)
        => _vehicleService.SalesReport(period, from, to);

    /// <summary>The sales tax a sale adds, for the sell dialog's preview (DMS-24).</summary>
    [HttpGet("sales-tax")]
    public SalesTaxResponse SalesTax() => _vehicleService.SalesTaxInfo();

    /// <summary>Returns one vehicle.</summary>
    [HttpGet("{id}")]
    public VehicleResponse Get(long id)
    {
        return _vehicleService.Get(id);
    }

    /// <summary>Updates a vehicle; the body carries the version read by the client.</summary>
    [HttpPatch("{id}")]
    public Task<VehicleResponse> Patch(long id, [FromBody] PatchVehicleRequest body)
    {
        return _vehicleService.Patch(id, body);
    }

    /// <summary>Records the sale of a vehicle.</summary>
    [HttpPost("{id}/sell")]
    public VehicleResponse Sell(long id, [FromBody] SellVehicleRequest body)
    {
        return _vehicleService.Sell(id, body);
    }

    /// <summary>Changes the title and condition a sold vehicle was sold with (DMS-31, DMS-37); owner or manager.</summary>
    [HttpPatch("{id}/sold-title")]
    public VehicleResponse PatchSoldTitle(long id, [FromBody] PatchSoldTitleRequest body)
    {
        return _vehicleService.PatchSoldTitle(id, body);
    }

    /// <summary>Returns a sold vehicle to inventory with a reason (DMS-25); owner or manager; 204.</summary>
    [HttpPost("{id}/return-to-inventory")]
    public IActionResult Return(long id, [FromBody] ReturnVehicleRequest body)
    {
        _returns.Return(id, body);
        return NoContent();
    }

    /// <summary>The vehicle's undone sales, newest first (DMS-25).</summary>
    [HttpGet("{id}/returns")]
    public List<SaleReturnItem> Returns(long id) => _returns.List(id);

    /// <summary>
    /// Records a test drive of this vehicle by a customer (CRM-22) and returns 201. A test drive
    /// claims nothing, so the same in-stock vehicle takes as many as the dealership gives.
    /// </summary>
    [HttpPost("{id}/test-drives")]
    [ProducesResponseType(StatusCodes.Status201Created)]
    public IActionResult CreateTestDrive(long id, [FromBody] CreateTestDriveRequest body)
    {
        return StatusCode(201, _testDrives.Create(id, body));
    }

    /// <summary>The vehicle's test drives, newest first (CRM-22).</summary>
    [HttpGet("{id}/test-drives")]
    public List<TestDriveItem> TestDrives(long id) => _testDrives.ListForVehicle(id);

    /// <summary>Soft-deletes a vehicle and returns 204.</summary>
    [HttpDelete("{id}")]
    public IActionResult Delete(long id)
    {
        _vehicleService.Delete(id);
        return NoContent();
    }
}
