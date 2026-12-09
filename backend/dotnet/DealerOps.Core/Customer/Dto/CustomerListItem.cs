namespace DealerOps.Core.Customer.Dto;

public record CustomerListItem(
    long Id,
    string Name,
    string? Email,
    string? Phone,
    string? HomeAddress,
    CustomerStatus? Status,
    LinkedVehicleBrief? LinkedVehicle,
    int LinkedVehicleCount,
    int LeadCount,
    int Version);
