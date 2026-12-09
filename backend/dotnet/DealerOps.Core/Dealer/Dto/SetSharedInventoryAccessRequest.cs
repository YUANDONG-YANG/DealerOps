using System.ComponentModel.DataAnnotations;

namespace DealerOps.Core.Dealer.Dto;

/// <summary>Allows or stops a sales member seeing other dealerships' inventory (DMS-26).</summary>
public record SetSharedInventoryAccessRequest([Required] bool? Allowed);
