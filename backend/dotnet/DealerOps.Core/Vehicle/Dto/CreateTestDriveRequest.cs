using System.ComponentModel.DataAnnotations;

namespace DealerOps.Core.Vehicle.Dto;

/// <summary>
/// Records that a customer test drove a vehicle (CRM-22). The vehicle is not claimed by it, so the
/// same vehicle takes as many of these as the dealership gives test drives.
/// </summary>
public record CreateTestDriveRequest(
    [Required(ErrorMessage = "Customer is required.")] long? CustomerId,
    [Required(ErrorMessage = "Test drive date is required.")] DateOnly? DrivenOn,
    [MaxLength(500, ErrorMessage = "At most 500 characters.")] string? Note = null);
