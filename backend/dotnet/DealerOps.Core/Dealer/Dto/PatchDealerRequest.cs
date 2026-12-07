using System.ComponentModel.DataAnnotations;
using DealerOps.Core.Common;

namespace DealerOps.Core.Dealer.Dto;

// The registration fields are optional here so a dealership created before DLR-01–DLR-03 can be
// edited before they are filled in; DealerAdminService refuses to clear a stored value.
public record PatchDealerRequest(
    [Required] int Version,
    [Required, NotBlank, MaxLength(200)] string LegalName,
    [Required, NotBlank, MaxLength(40)] string ContactPhone,
    [Required, NotBlank, MaxLength(120), EmailAddress(ErrorMessage = "Enter a valid email address.")] string ContactEmail,
    [Required, NotBlank, MaxLength(300)] string ContactAddress,
    [Required] bool Active,
    [MaxLength(200000, ErrorMessage = "Logo is too large")]
    [RegularExpression(@"data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}",
        ErrorMessage = "Logo must be a PNG, JPEG, or WebP image")]
    string? LogoDataUrl,
    [MaxLength(20)] string? DealerNumber,
    [MaxLength(30)] string? HstNumber,
    [MaxLength(300)] string? MailingAddress,
    [Range(0, 9999, ErrorMessage = "Enter a number from 0 to 9999.")] int? EmployeeCount,
    [MaxLength(2000)] string? AdminNotes);
