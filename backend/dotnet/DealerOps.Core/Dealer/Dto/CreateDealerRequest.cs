using System.ComponentModel.DataAnnotations;
using DealerOps.Core.Common;

namespace DealerOps.Core.Dealer.Dto;

// Lengths match the dealer columns, so an over-long value is a 400 rather than a database error.
// The dealer number, HST number and mailing address are required on create (DLR-01–DLR-03);
// DealerAdminService checks the HST format and dealer-number uniqueness.
public record CreateDealerRequest(
    [Required, NotBlank, MaxLength(200)] string LegalName,
    [Required, NotBlank, MaxLength(40)] string ContactPhone,
    [Required, NotBlank, MaxLength(120), EmailAddress(ErrorMessage = "Enter a valid email address.")] string ContactEmail,
    [Required, NotBlank, MaxLength(300)] string ContactAddress,
    [Required, NotBlank, MaxLength(20)] string DealerNumber,
    [Required, NotBlank, MaxLength(30)] string HstNumber,
    [Required, NotBlank, MaxLength(300)] string MailingAddress,
    [Range(0, 9999, ErrorMessage = "Enter a number from 0 to 9999.")] int? EmployeeCount,
    [MaxLength(2000)] string? AdminNotes);
