namespace DealerOps.Core.Vehicle.Dto;

/// <summary>
/// One recorded test drive of a vehicle (CRM-22), newest first in the vehicle's history.
/// </summary>
/// <param name="CustomerName">The customer's name as it stands now, for the list.</param>
public record TestDriveItem(
    long Id,
    long VehicleId,
    long CustomerId,
    string CustomerName,
    DateOnly DrivenOn,
    string? Note,
    string RecordedBy,
    DateTime CreatedAt);
